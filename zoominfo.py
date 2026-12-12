"""Read-only ZoomInfo MCP adapter. Browser requests never initiate provider calls."""
import argparse
from base64 import b64encode, urlsafe_b64encode
from datetime import datetime, timezone
from getpass import GetPassWarning, getpass
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import math
import os
from pathlib import Path
import re
from secrets import compare_digest, token_urlsafe
import socket
import ssl
import subprocess
import sys
import tempfile
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, HTTPSHandler, Request, build_opener
from uuid import uuid4
import warnings
import webbrowser

ENDPOINT = "https://mcp.zoominfo.com/mcp"
OAUTH_AUTHORIZE = "https://api.zoominfo.com/gtm/oauth/v1/authorize"
OAUTH_TOKEN = "https://api.zoominfo.com/gtm/oauth/v1/token"
# Published by https://mcp.zoominfo.com/.well-known/oauth-authorization-server.
MCP_OAUTH_AUTHORIZE = "https://mcp.zoominfo.com/oauth/authorize"
MCP_OAUTH_TOKEN = "https://okta-login.zoominfo.com/oauth2/default/v1/token"
OAUTH_REDIRECT = "http://localhost:8080/callback"
PRIVATE = Path(__file__).resolve().parent / ".private"
ROSTER = PRIVATE.parent / "data" / "company-domains.json"
LEDGER = PRIVATE / "credit-ledger.jsonl"
NVIDIA_ID = "136118787"
SNAPSHOT_NAME = "zoominfo-snapshot.json"
ROSTER_CACHE = "zoominfo-companies"
ENRICHMENT_CACHE = "zoominfo-enrichment"
ENRICHMENT_SOURCE = "ZoomInfo Enrich Companies via Codex connector"
MCP_SOURCE = "ZoomInfo MCP company search"
CONNECTOR_SOURCE = "ZoomInfo company search via Codex connector"
SEARCH = "search_companies"
MCP_CLIENT_NAME = "project-pulse"
MCP_CLIENT_VERSION = "0.1.0"
RESERVES = {"data": 500, "ai": 1000}
DISCOVERY_LIMITS = {"data": 50, "ai": 100}
FAILURE_REASONS = {
    "authentication", "access-denied", "rate-limit", "provider-unavailable", "provider-response", "local-write",
    "network", "dns", "tls", "timeout",
}
STAGES = {"initialize", "notifications/initialized", "tools/list", "tools/call", "save-snapshot"}
MAC_CA_BUNDLE = Path("/etc/ssl/cert.pem")


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def iso_timestamp(value):
    if isinstance(value, str):
        try:
            moment = datetime.fromisoformat(value)
            if moment.tzinfo is not None:
                return moment.astimezone(timezone.utc).isoformat()
        except (ValueError, OverflowError):
            pass
    return None


def read_json(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def normalize_snapshot(record, expected_id=NVIDIA_ID):
    retrieved_at = iso_timestamp(record.get("retrievedAt"))
    provider_id = str(record.get("providerId"))
    if (not re.fullmatch(r"-?[0-9]+", provider_id) or not retrieved_at
            or expected_id is not None and provider_id != str(expected_id)):
        return None
    metrics = {}
    for field in ("revenue", "employees"):
        value = record.get(field)
        try:
            value = float(value) if isinstance(value, (int, float, str)) and not isinstance(value, bool) else None
        except (ValueError, OverflowError):
            value = None
        if value is None or not math.isfinite(value) or value < 0:
            metrics[field] = None
        elif field == "employees":
            metrics[field] = int(value) if value.is_integer() else None
        else:
            metrics[field] = value
    if all(value is None for value in metrics.values()):
        return None
    provider = CONNECTOR_SOURCE if record.get("provider") == CONNECTOR_SOURCE else MCP_SOURCE
    return dict(provider=provider, providerId=provider_id, retrievedAt=retrieved_at, **metrics)


def company_host(value):
    if not isinstance(value, str):
        return ""
    try:
        return (urlsplit(value if "://" in value else "//" + value).hostname or "").removeprefix("www.")
    except ValueError:
        return ""


def company_snapshot(rows, domain, *, expected_id=None, source=MCP_SOURCE, retrieved_at=None):
    candidates = [row for row in rows if isinstance(row, dict) and isinstance(row.get("attributes"), dict)]
    if expected_id is not None:
        matches = [row for row in candidates if str(row.get("id")) == str(expected_id)]
    else:
        matches = [row for row in candidates if company_host(row["attributes"].get("website")) == domain]
    if len(matches) != 1:
        return None
    match = matches[0]
    fields = match["attributes"]
    return normalize_snapshot(dict(provider=source, providerId=match.get("id"), retrievedAt=retrieved_at or timestamp(),
                                   revenue=fields.get("revenue"), employees=fields.get("employeeCount")), expected_id)


def ledger_entry(attempt, outcome, reason=None, *, stage=None, http_status=None, provider_details=None):
    LEDGER.parent.mkdir(mode=0o700, exist_ok=True)
    with LEDGER.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(dict(attempt=attempt, time=timestamp(), operation=SEARCH, outcome=outcome,
                                    reason=reason, stage=stage, httpStatus=http_status,
                                    estimatedData=0, estimatedAI=0, confirmed=None, **(provider_details or {}))) + "\n")


def credit_report(path):
    attempts = {}
    legacy_pending = []
    ignored = 0
    latest = None
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except FileNotFoundError:
        lines = []
    except OSError:
        lines, ignored = [], 1
    for index, line in enumerate(lines):
        if not line.strip():
            continue
        try:
            entry = json.loads(line)
        except ValueError:
            entry = {}
        if not isinstance(entry, dict) or entry.get("operation") != SEARCH:
            ignored += 1
            continue
        moment = iso_timestamp(entry.get("time"))
        outcome = entry.get("outcome")
        costs = [entry.get("estimatedData"), entry.get("estimatedAI")]
        if (not moment or outcome not in ("started", "failed", "succeeded")
                or any(type(cost) is not int or cost < 0 for cost in costs)):
            ignored += 1
            continue
        attempt = entry.get("attempt")
        if not isinstance(attempt, str) or not attempt:
            # Pair start and finish rows written before attempt IDs were introduced.
            attempt = ("legacy", index)
            if outcome == "started":
                legacy_pending.append(attempt)
            elif legacy_pending:
                attempt = legacy_pending.pop(0)
        reason = entry.get("reason")
        stage = entry.get("stage")
        status = entry.get("httpStatus")
        latest = dict(time=moment, outcome=outcome,
                      reason=reason if isinstance(reason, str) and reason in FAILURE_REASONS else None,
                      stage=stage if isinstance(stage, str) and stage in STAGES else None,
                      httpStatus=status if type(status) is int and 100 <= status <= 599 else None)
        attempts[attempt] = (outcome, *costs)
    return dict(attempts=len(attempts), completed=sum(item[0] != "started" for item in attempts.values()),
                estimated=dict(data=sum(item[1] for item in attempts.values()), ai=sum(item[2] for item in attempts.values())),
                confirmed=None, reserves=RESERVES, discoveryLimits=DISCOVERY_LIMITS,
                latest=latest, ignoredEntries=ignored, paidOperationsEnabled=False)


def tls_context():
    context = ssl.create_default_context()
    if sys.platform == "darwin":
        paths = ssl.get_default_verify_paths()
        configured = paths.cafile or paths.capath or os.environ.get(paths.openssl_cafile_env) or os.environ.get(paths.openssl_capath_env)
        if not configured and not context.cert_store_stats()["x509_ca"] and MAC_CA_BUNDLE.is_file():
            # Some python.org environments ship without the CA bundle installed.
            context.load_verify_locations(cafile=str(MAC_CA_BUNDLE))
    return context


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, *response):
        # Keep the Authorization header on the configured endpoint only.
        return None


def hidden_input(prompt):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", GetPassWarning)
            return getpass(prompt).strip()
    except (EOFError, KeyboardInterrupt, GetPassWarning):
        raise SystemExit("Credential entry canceled or hidden input unavailable. No refresh was attempted.") from None


def sign_in_interactively(*, mcp_oauth=False):
    client_id = input("ProjectPulseDemo Client ID: ").strip()
    if not client_id:
        raise ValueError("Enter the registered ZoomInfo Client ID.")
    client_secret = hidden_input("ProjectPulseDemo Client Secret (hidden): ")
    if not client_secret:
        raise ValueError("Enter the registered ZoomInfo Client Secret.")
    return oauth_sign_in(client_id, client_secret, mcp_oauth=mcp_oauth)


def oauth_sign_in(client_id, client_secret, *, mcp_oauth=False, browser_return=False):
    verifier = token_urlsafe(48)
    code = authorize_in_browser(client_id, verifier, token_urlsafe(32), mcp_oauth=mcp_oauth,
                                browser_return=browser_return)
    return exchange_code(client_id, client_secret, code, verifier, mcp_oauth=mcp_oauth)


def authorize_in_browser(client_id, verifier, state, *, mcp_oauth=False, browser_return=False):
    challenge = urlsafe_b64encode(sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
    endpoint = MCP_OAUTH_AUTHORIZE if mcp_oauth else OAUTH_AUTHORIZE
    url = endpoint + "?" + urlencode({
        "response_type": "code", "client_id": client_id, "redirect_uri": OAUTH_REDIRECT,
        "code_challenge": challenge, "code_challenge_method": "S256", "state": state,
    })
    redirect = urlsplit(OAUTH_REDIRECT)
    result = {}

    class Callback(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, *_):
            pass  # The callback URL contains a one-time code.

        def do_GET(self):
            target = urlsplit(self.path)
            if self.headers.get("Host") != redirect.netloc or target.path != redirect.path:
                self.send_error(404)
                return
            query = parse_qs(target.query)
            if len(query.get("state", [])) != 1 or not compare_digest(query["state"][0].encode(), state.encode()):
                self.send_error(400, "Invalid sign-in state")
                return
            codes = query.get("code", [])
            if len(codes) == 1 and "error" not in query:
                result["code"] = codes[0]
                message = b"Sign-in received."
            else:
                error = query.get("error", [""])[0]
                result["denied"] = error if re.fullmatch(r"[a-z][a-z_]{0,39}", error) else ""
                message = b"ZoomInfo did not authorize this connection."
            message += b" Return to the Project Pulse tab." if browser_return else b" Return to Terminal."
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(message)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(message)

    try:
        server = HTTPServer(("127.0.0.1", redirect.port), Callback)
    except OSError:
        raise RuntimeError("Could not open the ZoomInfo callback. Make sure local port 8080 is free.") from None
    with server:
        server.timeout = 0.5
        print("Opening ZoomInfo sign-in in your browser…", flush=True)
        if not webbrowser.open(url):
            raise RuntimeError("Could not open the browser for ZoomInfo sign-in.")
        deadline = monotonic() + 180
        while not result and monotonic() < deadline:
            server.handle_request()
    if "denied" in result:
        detail = f" ({result['denied']})" if result["denied"] else ""
        raise RuntimeError(f"ZoomInfo declined or canceled authorization{detail}.")
    if not result:
        raise RuntimeError("ZoomInfo sign-in timed out before returning to the local callback.")
    return result["code"]


def exchange_code(client_id, client_secret, code, verifier, *, mcp_oauth=False):
    credentials = b64encode(f"{client_id}:{client_secret}".encode()).decode("ascii")
    form = urlencode({
        "grant_type": "authorization_code", "redirect_uri": OAUTH_REDIRECT,
        "code": code, "code_verifier": verifier,
    })
    endpoint = MCP_OAUTH_TOKEN if mcp_oauth else OAUTH_TOKEN
    request = Request(endpoint, data=form.encode("ascii"), headers={
        "Authorization": "Basic " + credentials, "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
    })
    try:
        opener = build_opener(HTTPSHandler(context=tls_context()), NoRedirect())
        with opener.open(request, timeout=12) as response:
            payload = json.load(response)
    except HTTPError as error:
        _, trace = provider_error_details(error, "", capture=True)
        oauth_error = trace.get("error", {}).get("error")
        detail = ""
        if oauth_error in {"invalid_client", "invalid_grant", "invalid_request", "invalid_scope",
                           "unauthorized_client", "unsupported_grant_type", "access_denied"}:
            detail = f", {oauth_error}"
        raise RuntimeError(f"ZoomInfo token exchange failed (HTTP {error.code}{detail}).") from None
    except OSError:
        raise RuntimeError("Could not reach ZoomInfo’s token endpoint over verified HTTPS.") from None
    except ValueError:
        raise RuntimeError("ZoomInfo returned an unreadable token response.") from None
    token = payload.get("access_token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not token or not token.isascii() or any(char.isspace() for char in token):
        raise RuntimeError("ZoomInfo did not return a usable access token.")
    return token


class ZoomInfo:
    def __init__(self, token):
        self.token = token
        self.protocol = "2025-03-26"
        self.session = None
        self.sequence = 0
        self.stage = "initialize"
        self.open_request = None
        self.last_request = None

    def send(self, method, params=None, *, timeout=12):
        self.stage = method
        message = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        notification = method.startswith("notifications/")
        if not notification:
            self.sequence += 1
            message["id"] = self.sequence
        headers = {"Authorization": "Bearer " + self.token, "Content-Type": "application/json",
                   "Accept": "application/json, text/event-stream",
                   "User-Agent": f"{MCP_CLIENT_NAME}/{MCP_CLIENT_VERSION}"}
        if method != "initialize":
            headers["MCP-Protocol-Version"] = self.protocol
        self.last_request = {
            "method": "POST", "url": ENDPOINT, "body": message,
            "headers": {**headers, "Authorization": "Bearer [REDACTED]"},
        }
        if self.session:
            headers["MCP-Session-Id"] = self.session
        request = Request(ENDPOINT, data=json.dumps(message).encode(), headers=headers)
        if self.open_request is None:
            self.open_request = build_opener(HTTPSHandler(context=tls_context()), NoRedirect()).open
        with self.open_request(request, timeout=timeout) as response:
            self.session = response.headers.get("MCP-Session-Id", self.session)
            if notification:
                return {}
            if response.headers.get_content_type() == "text/event-stream":
                events = (json.loads(line[5:]) for raw in response
                          if (line := raw.decode()).startswith("data:"))
                envelope = next((event for event in events if event.get("id") == self.sequence), {})
            else:
                envelope = json.load(response)
        if "result" not in envelope:
            raise RuntimeError("ZoomInfo MCP request failed")
        return envelope["result"]

    def discover_tools(self):
        initialized = self.send("initialize", {"protocolVersion": self.protocol, "capabilities": {},
                                                "clientInfo": {"name": MCP_CLIENT_NAME, "version": MCP_CLIENT_VERSION}})
        self.protocol = initialized["protocolVersion"]
        self.send("notifications/initialized")
        page = self.send("tools/list")
        tools = list(page["tools"])
        cursors = set()
        while cursor := page.get("nextCursor"):
            if cursor in cursors:
                raise RuntimeError("ZoomInfo repeated a tool-list cursor.")
            cursors.add(cursor)
            page = self.send("tools/list", {"cursor": cursor})
            tools.extend(page["tools"])
        return tools

    def check_company_search(self):
        tools = self.discover_tools()
        search = next((tool for tool in tools if tool["name"] == SEARCH), None)
        if search is None:
            raise RuntimeError("ZoomInfo account lacks the company search tool")
        schema = search["inputSchema"].get("properties", {})
        if not {"companyWebsite", "redeem", "pageSize"} <= schema.keys():
            raise RuntimeError("Verify the live company search schema before calling it")

    def company_rows(self, domain, page_size):
        result = self.send("tools/call", {"name": SEARCH, "arguments": {
            "companyWebsite": domain, "redeem": False, "pageSize": page_size,
        }})
        if result.get("isError"):
            raise RuntimeError("ZoomInfo rejected the company search")
        payload = result.get("structuredContent")
        if payload is None:
            payload = json.loads(next(block["text"] for block in result["content"] if block["type"] == "text"))
        rows = payload["data"]
        if not isinstance(rows, list):
            raise ValueError("Unexpected company search response")
        return rows

    def search_nvidia(self):
        self.check_company_search()
        snapshot = company_snapshot(self.company_rows("nvidia.com", 3), "nvidia.com", expected_id=NVIDIA_ID)
        if snapshot is None:
            raise ValueError("ZoomInfo returned no usable NVIDIA metrics")
        return snapshot


def save_snapshot(result, path=None):
    path = path or PRIVATE / SNAPSHOT_NAME
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(result, handle, allow_nan=False)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def refresh_roster(client):
    domains = read_json(ROSTER)
    if not domains or len(domains) > DISCOVERY_LIMITS["data"]:
        raise ValueError("Company roster is missing or exceeds the discovery limit")
    known_ids = read_json(PRIVATE / "company-ids.json").get("companyIds", {})
    client.check_company_search()
    updated = []
    for index, (company_id, domain) in enumerate(domains.items(), start=1):
        if index > 1:
            sleep(0.1)
        snapshot = company_snapshot(client.company_rows(domain, 10), domain, expected_id=known_ids.get(company_id))
        if snapshot is None:
            print(f"[{index}/{len(domains)}] {domain}: no verified metrics", flush=True)
            continue
        client.stage = "save-snapshot"
        save_snapshot(snapshot, PRIVATE / ROSTER_CACHE / f"{company_id}.json")
        updated.append(company_id)
        print(f"[{index}/{len(domains)}] {domain}: updated", flush=True)
    if not updated:
        client.stage = "tools/call"
        raise ValueError("No verified roster metrics were returned")
    return len(updated), len(domains)


def provider_error_details(error, token, *, capture=False):
    """Read a bounded HTTP error once and keep response text out of routine logs."""
    headers = error.headers or {}
    request_id = headers.get("X-Request-Id")
    code = None
    raw = b""
    payload = None
    body = None
    try:
        with error:
            raw = error.read(8193) if error.fp is not None else b""
        payload = json.loads(raw) if raw and len(raw) <= 8192 else None
        body = payload.get("error") if isinstance(payload, dict) else None
        if isinstance(body, dict):
            code = body.get("code")
            request_id = body.get("requestId") or request_id
    except (OSError, ValueError):
        pass
    details = {}
    if isinstance(code, str) and re.fullmatch(r"(?:ZI|PFAPI)[0-9]{4}", code):
        details["providerCode"] = code
    if isinstance(request_id, str) and re.fullmatch(r"(?:req_[A-Za-z0-9-]{1,80}|[0-9a-fA-F-]{32,36})", request_id):
        if not token or token not in request_id:
            details["requestId"] = request_id
    if not capture:
        return details, None

    def redact(value):
        if token:
            value = value.replace(token, "[REDACTED]")
        return re.sub(r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*", r"\1 [REDACTED]", value)

    trace_headers = {}
    for name in ("Content-Type", "Server", "X-Request-Id", "Request-Id", "X-Correlation-Id",
                 "Traceparent", "CF-Ray", "X-Amzn-RequestId", "X-Amz-Cf-Id", "WWW-Authenticate"):
        value = headers.get(name)
        if value:
            trace_headers[name] = redact(value)[:512]
    # Extract error fields from JSON and use a bounded excerpt for gateway text.
    error_fields = {}
    for fields in (payload, body):
        if not isinstance(fields, dict):
            continue
        for name in ("code", "error", "errorCode", "error_description", "message", "detail", "title",
                     "requestId", "retryable"):
            value = fields.get(name)
            if isinstance(value, str):
                error_fields[name] = redact(value)[:2048]
            elif type(value) in (bool, int):
                error_fields[name] = value
    response = {"status": error.code, "headers": trace_headers}
    if error_fields:
        response["error"] = error_fields
    elif raw and not isinstance(payload, (dict, list)):
        excerpt = redact(raw.decode("utf-8", "replace"))
        if "text/html" in headers.get("Content-Type", "").lower():
            title = re.search(r"<title[^>]*>([^<]*)</title>", excerpt, re.IGNORECASE)
            excerpt = title[1].strip() if title else ""
        response["bodyExcerpt"] = excerpt[:2048]
        response["bodyExcerptTruncated"] = len(raw) > 8192 or len(excerpt) > 2048
    else:
        response["bodyAvailable"] = False
    return details, response


def refresh_nvidia(token, *, capture_error=False, check_connection=False, all_companies=False, oauth_flow=None):
    attempt = None
    if not check_connection:
        attempt = uuid4().hex
        ledger_entry(attempt, "started")
    client = ZoomInfo(token)
    stage = client.stage
    status = None
    provider_details = {}
    response_trace = None
    try:
        if check_connection:
            return any(tool["name"] == SEARCH for tool in client.discover_tools())
        if all_companies:
            result = refresh_roster(client)
        else:
            snapshot = client.search_nvidia()
    except HTTPError as error:
        status = error.code
        reason = {401: "authentication", 403: "access-denied", 429: "rate-limit"}.get(status, "provider-unavailable")
        provider_details, response_trace = provider_error_details(error, token, capture=capture_error)
    except OSError as error:
        cause = error.reason if isinstance(error, URLError) else error
        reason = "local-write" if client.stage == "save-snapshot" else "network"
        for error_type, category in ((ssl.SSLError, "tls"), (socket.gaierror, "dns"), (TimeoutError, "timeout")):
            if isinstance(cause, error_type):
                reason = category
                break
    except (ValueError, RuntimeError, KeyError, TypeError, StopIteration, AttributeError):
        reason = "provider-response"
    else:
        if all_companies:
            ledger_entry(attempt, "succeeded")
            return result
        try:
            save_snapshot(snapshot)
        except OSError:
            reason = "local-write"
            stage = "save-snapshot"
        else:
            ledger_entry(attempt, "succeeded")
            return
    if stage != "save-snapshot":
        stage = client.stage
    if attempt is not None:
        ledger_entry(attempt, "failed", reason, stage=stage, http_status=status, provider_details=provider_details)
    detail = f"{reason} during {stage}"
    if status is not None:
        detail += f", HTTP {status}"
    if "providerCode" in provider_details:
        detail += f", code {provider_details['providerCode']}"
    if "requestId" in provider_details:
        detail += f", request ID {provider_details['requestId']}"
    if response_trace is not None:
        try:
            LEDGER.parent.mkdir(mode=0o700, exist_ok=True)
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=LEDGER.parent, delete=False,
                                             prefix="zoominfo-support-", suffix=".json") as handle:
                json.dump({
                    "time": timestamp(), "stage": stage, "request": client.last_request,
                    "response": response_trace, "agentError": detail,
                    "oauthFlow": oauth_flow,
                }, handle, indent=2)
                handle.write("\n")
            print(f"Support trace saved to {handle.name}", flush=True)
        except OSError:
            print("Could not save the support trace.", flush=True)
    raise RuntimeError(detail)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Refresh Project Pulse's company snapshots from ZoomInfo.")
    token_source = parser.add_mutually_exclusive_group()
    token_source.add_argument("--sign-in", action="store_true", help="Sign in on ZoomInfo and refresh with an OAuth access token.")
    token_source.add_argument("--prompt-token", action="store_true", help="Enter a short-lived bearer token at a hidden prompt.")
    token_source.add_argument("--clipboard-token", action="store_true", help="Use the ZoomInfo bearer token you just copied on macOS.")
    parser.add_argument("--capture-error", action="store_true", help="Save a redacted trace if the MCP server returns an HTTP error.")
    operation = parser.add_mutually_exclusive_group()
    operation.add_argument("--check-connection", action="store_true", help="Initialize and list tools without running a search.")
    operation.add_argument("--all-companies", action="store_true", help="Refresh revenue and headcount across the company roster.")
    parser.add_argument("--mcp-oauth", action="store_true", help="With --sign-in, use the OAuth endpoints advertised by ZoomInfo MCP.")
    args = parser.parse_args()
    if args.mcp_oauth and not args.sign_in:
        parser.error("--mcp-oauth requires --sign-in")
    token = os.environ.get("PULSE_ZOOMINFO_TOKEN", "").strip()
    oauth_flow = None
    if args.sign_in:
        try:
            token = sign_in_interactively(mcp_oauth=args.mcp_oauth)
            oauth_flow = "mcp-discovery" if args.mcp_oauth else "zoominfo-api"
        except (EOFError, KeyboardInterrupt):
            raise SystemExit("ZoomInfo sign-in canceled. No refresh was attempted.") from None
        except (RuntimeError, ValueError) as error:
            raise SystemExit(str(error)) from None
    elif args.clipboard_token:
        if sys.platform != "darwin":
            raise SystemExit("Clipboard token input is available on macOS. Use --prompt-token instead.")
        try:
            copied = subprocess.run(["/usr/bin/pbpaste"], check=True, capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError, UnicodeError):
            raise SystemExit("The clipboard could not be read. No refresh was attempted.") from None
        token = copied.stdout.strip()
        if len(token) > 16384 or not re.fullmatch(r"[A-Za-z0-9._~+/-]{40,}=*", token):
            raise SystemExit("The clipboard does not look like a bearer token. Use ZoomInfo's Copy button and try again.")
    elif args.prompt_token:
        token = hidden_input("Paste the ZoomInfo bearer token: ")
        if not token:
            raise SystemExit("No token was entered. No refresh was attempted.")
    if not token:
        raise SystemExit("Use --sign-in or --prompt-token in Terminal, or set PULSE_ZOOMINFO_TOKEN.")
    if any(character.isspace() for character in token):
        raise SystemExit("The token contains whitespace. Copy it again using ZoomInfo's Copy button.")
    print("Checking ZoomInfo…", flush=True)
    try:
        company_search = refresh_nvidia(token, capture_error=args.capture_error,
                                        check_connection=args.check_connection, all_companies=args.all_companies,
                                        oauth_flow=oauth_flow)
    except (OSError, RuntimeError) as error:
        reason = str(error) if isinstance(error, RuntimeError) else "local-write"
        if args.check_connection:
            raise SystemExit(f"ZoomInfo connection check failed ({reason}).") from None
        raise SystemExit(f"ZoomInfo refresh failed ({reason}). See Data Lab for the latest recorded result.") from None
    if args.check_connection:
        availability = "available" if company_search else "unavailable"
        print(f"ZoomInfo MCP connection verified. Company search is {availability}.")
    elif args.all_companies:
        updated, total = company_search
        print(f"Private ZoomInfo snapshots updated for {updated}/{total} companies.")
    else:
        print("Private NVIDIA snapshot updated.")
