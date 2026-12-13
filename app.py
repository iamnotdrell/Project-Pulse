"""Project Pulse local HTTP server."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import mimetypes
import os
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from threading import Lock
from urllib.parse import parse_qs, urlsplit
from urllib.error import HTTPError
import wave

from account_research import CACHE_NAME, ResearchSession, save_brief, saved_brief
from audio_packs import available_instruments, catalog, instrument_library
from engine import EVENTS, RELATIONSHIP_MODEL, simulate
from samples import ROOT, playback_bank
from zoominfo import (
    ENRICHMENT_CACHE, ENRICHMENT_SOURCE, LEDGER, PRIVATE, ROSTER_CACHE, SNAPSHOT_NAME,
    ZoomInfo, credit_report, iso_timestamp, normalize_snapshot, oauth_sign_in, read_json, sign_in_interactively,
)

FIXTURE = json.loads((ROOT / "data" / "fixture.json").read_text())
RELATIONSHIPS = ROOT / "data" / "relationships.json"
FIXTURE["edges"] = json.loads(RELATIONSHIPS.read_text())
WEB = ROOT / "web"
RESEARCH_CONNECT_LOCK = Lock()
ASSETS = {"/": "index.html", "/style.css": "style.css", "/app.js": "app.js", "/audio.js": "audio.js",
          "/network.js": "network.js"}
ASSETS.update({f"/guide/{name}.jpg": f"guide/{name}.jpg" for name in ("pulse", "mixer", "butterfly", "data-lab")})
ASSETS.update({f"/sample/rendered/{name}": f"recordings/{name}.wav"
               for name in ("nvidia", "microsoft-before", "microsoft-after")})
ASSETS["/recordings/manifest.json"] = "recordings/manifest.json"


def peak_buyer_intent(account):
    refreshed = iso_timestamp(account.get("signalRefresh", {}).get("retrievedAt"))
    if not refreshed:
        return None
    latest = datetime.fromisoformat(refreshed).date()
    earliest = (latest - timedelta(days=29)).isoformat()
    scores = [
        signal["score"] for signal in account.get("intent", [])
        if type(signal.get("score")) in (int, float) and 0 <= signal["score"] <= 100
        and earliest <= str(signal.get("date"))[:10] <= latest.isoformat()
    ]
    return max(scores) / 100 if scores else None


def current_data(fixture_only=False):
    companies = [company.copy() for company in FIXTURE["companies"]]
    edges = json.loads(RELATIONSHIPS.read_text())
    if fixture_only:
        return {"companies": companies, "edges": edges, "mode": "fixture"}
    intelligence = read_json(PRIVATE / "zoominfo-intelligence.json")
    intelligence_records = intelligence.get("companies")
    snapshots = {
        company["id"]: snapshot for company in companies
        if (snapshot := normalize_snapshot(
            read_json(PRIVATE / ROSTER_CACHE / (company["id"] + ".json")), expected_id=None
        ))
    }
    mode = "live" if snapshots else "fixture"
    nvidia = normalize_snapshot(read_json(PRIVATE / SNAPSHOT_NAME))
    if nvidia and ("nvda" not in snapshots or nvidia["retrievedAt"] > snapshots["nvda"]["retrievedAt"]):
        snapshots["nvda"] = nvidia
        if mode == "fixture":
            mode = "mixed"
    for company in companies:
        snapshot = snapshots.get(company["id"])
        enrichment = read_json(PRIVATE / ENRICHMENT_CACHE / (company["id"] + ".json"))
        retrieved_at = iso_timestamp(enrichment.get("retrievedAt"))
        profile = enrichment.get("profile")
        if (snapshot and retrieved_at and isinstance(profile, dict)
                and str(profile.get("id")) == snapshot["providerId"]):
            company["enrichment"] = dict(provider=ENRICHMENT_SOURCE, retrievedAt=retrieved_at, profile=profile)
            if retrieved_at >= snapshot["retrievedAt"]:
                enriched = normalize_snapshot(
                    dict(providerId=profile["id"], retrievedAt=retrieved_at, revenue=profile.get("revenue"),
                         employees=profile.get("employeeCount")), expected_id=snapshot["providerId"],
                )
                if enriched:
                    fields = ("revenue", "employees")
                    if all(enriched[field] is not None for field in fields):
                        snapshot = {**enriched, "provider": ENRICHMENT_SOURCE}
        if snapshot:
            revenue = snapshot["revenue"]
            company.update(revenue=revenue / 1e9 if revenue is not None else None, employees=snapshot["employees"],
                           growth=None, intent=None, provenance=snapshot)
            account = intelligence_records.get(company["id"]) if isinstance(intelligence_records, dict) else None
            if isinstance(account, dict) and account.get("providerId") == snapshot["providerId"]:
                company["intent"] = peak_buyer_intent(account)
                company["intelligence"] = {
                    **account, "source": intelligence.get("source"), "retrievedAt": intelligence.get("retrievedAt"),
                    "windowStart": intelligence.get("windowStart"), "windowEnd": intelligence.get("windowEnd"),
                    "topics": intelligence.get("topics", []),
                }
        elif mode == "live":
            company.update(revenue=None, employees=None, growth=None, intent=None)
    return {"companies": companies, "edges": edges, "mode": mode}


def diagnostics(audio_cache=None):
    data = current_data()
    companies = data["companies"]
    fields = ("revenue", "employees", "growth", "intent")
    discovery = read_json(PRIVATE / "company-ids.json").get("companyIds")
    inventory = read_json(PRIVATE / "inventory.json")
    intelligence = read_json(PRIVATE / "zoominfo-intelligence.json")
    packs = audio_cache[0]["packs"] if audio_cache else catalog().values()
    return {
        "mode": data["mode"],
        "companyCount": len(companies),
        "enrichedProfiles": sum("enrichment" in company for company in companies),
        "accountIntelligenceProfiles": sum("intelligence" in company for company in companies),
        "contactEnrichment": intelligence.get("contactEnrichment", {}),
        "rosterRefresh": intelligence.get("rosterRefresh", {}),
        "discoveries": len(discovery) if isinstance(discovery, dict) else 0,
        "cachedProfiles": [
            {"name": company["name"], "source": company["provenance"]["provider"],
             "retrievedAt": company["provenance"]["retrievedAt"],
             "fields": [field for field in fields if company[field] is not None]}
            for company in companies if "provenance" in company
        ],
        "coverage": {field: sum(company.get(field) is not None for company in companies) for field in fields},
        "credits": credit_report(LEDGER),
        "enrichmentUsage": read_json(PRIVATE / ENRICHMENT_CACHE / "usage.json"),
        "samples": {
            **{field: inventory[field] for field in ("files", "bytes", "indexed")
               if type(inventory.get(field)) is int and inventory[field] >= 0},
            "palettes": sum(pack["kit"] for pack in packs),
            "fullLoops": sum(pack["full"] for pack in packs),
        },
        "documentedRelationships": len(data["edges"]),
        "connectedCompanies": len({edge[key] for edge in data["edges"] for key in ("from", "to")}),
    }


def research_target(arguments):
    company_id = arguments.get("company")
    companies = {company["id"]: company["name"] for company in FIXTURE["companies"]}
    known = read_json(PRIVATE / "company-ids.json").get("companyIds", {})
    if not isinstance(company_id, str) or company_id not in companies or not isinstance(known, dict):
        raise ValueError("Choose a verified company.")
    provider_id = str(known.get(company_id, ""))
    if not provider_id.lstrip("-").isdigit():
        raise ValueError("This company has no verified ZoomInfo ID.")
    event = arguments.get("event")
    context = None
    if event is not None:
        origin = arguments.get("origin")
        direction = arguments.get("direction")
        if (not isinstance(event, str) or event not in EVENTS
                or not isinstance(origin, str) or origin not in companies or direction not in ("upside", "downside", "neutral")):
            raise ValueError("Choose a valid research scenario.")
        context = {"event": event, "origin": origin, "originName": companies[origin], "direction": direction}
    return company_id, companies[company_id], provider_id, context


def open_pcm(path):
    try:
        return wave.open(str(path), "rb")
    except wave.Error as error:
        # Python 3.11 needs the legacy tag for WAV extensible files with PCM data.
        data = bytearray(path.read_bytes())
        if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
            raise error
        offset = 12
        while offset + 8 <= len(data):
            kind, length = struct.unpack_from("<4sI", data, offset)
            start = offset + 8
            if kind == b"fmt ":
                pcm_subtype = bytes.fromhex("0100000000001000800000aa00389b71")
                if (length >= 40 and data[start:start + 2] == b"\xfe\xff"
                        and data[start + 24:start + 40] == pcm_subtype):
                    data[start:start + 2] = b"\x01\x00"
                    return wave.open(BytesIO(data), "rb")
                break
            offset = start + length + (length % 2)
        raise error


def audio_payload(path, bpm=None, limit_bars=16, limit_seconds=None):
    # Copy PCM frames into a fresh WAV so vendor metadata stays local.
    output = BytesIO()
    with open_pcm(path) as source, wave.open(output, "wb") as target:
        target.setparams(source.getparams())
        frames = source.getnframes()
        if bpm:
            bar_frames = source.getframerate() * 240 / bpm
            frames = min(frames, round(limit_bars * bar_frames))
        if limit_seconds:
            frames = min(frames, source.getframerate() * limit_seconds)
        target.writeframes(source.readframes(frames))
    return output.getvalue()


def local_audio_state():
    return {
        "localAudio": bool(playback_bank()),
        "packs": [{key: value for key, value in pack.items() if key != "assets"} for pack in catalog().values()],
        "instruments": available_instruments(),
    }


def sample_source(slot):
    group, separator, role = slot.partition("/")
    if group == "instrument" and separator:
        asset = instrument_library().get(role, {})
        bpm = asset.get("bpm")
        return asset.get("path"), bpm, 4, None if bpm else 4
    if separator:
        pack = catalog().get(group, {})
        bpm = pack.get("bpm") if role in {"full", "drums", "bass", "synth", "atmosphere"} else None
        return pack.get("assets", {}).get(role), bpm, 16, None
    legacy = playback_bank().get(group)
    return (legacy[0] if legacy else None), None, 16, None


def cache_filename(slot, extension=".wav"):
    return sha256(slot.encode()).hexdigest() + extension


def export_audio_cache(destination):
    state = local_audio_state()
    slots = [*playback_bank(),
             *(f"instrument/{asset['id']}" for asset in state["instruments"]),
             *(f"{pack['id']}/{role}" for pack in state["packs"] for role in pack["roles"])]
    if not slots:
        raise ValueError("Set PULSE_SAMPLE_ROOT to a library with playable audio.")
    if destination.exists():
        raise ValueError("Choose a new audio cache directory.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".pulse-audio-", dir=destination.parent) as temporary:
        staging = Path(temporary) / "cache"
        staging.mkdir()

        def write_clip(slot):
            try:
                payload = audio_payload(*sample_source(slot))
            except (EOFError, wave.Error):
                # The original playback route cannot serve these WAV encodings either.
                return None
            except OSError as error:
                raise ValueError(f"Could not export playback slot {slot}.") from error
            (staging / cache_filename(slot)).write_bytes(payload)
            return len(payload)

        with ThreadPoolExecutor(max_workers=24) as workers:
            sizes = dict(zip(slots, workers.map(write_clip, slots)))
        playable = [slot for slot, size in sizes.items() if size is not None]
        unavailable = [slot for slot, size in sizes.items() if size is None]
        total_bytes = sum(sizes[slot] for slot in playable)
        if not playable:
            raise ValueError("No clips from the library can be played.")
        (staging / "manifest.json").write_text(json.dumps(
            {"version": 1, "state": state, "slots": playable, "unavailable": unavailable,
             "bytes": total_bytes}, allow_nan=False))
        staging.rename(destination)
    return len(playable), total_bytes, len(unavailable)


def load_audio_cache(directory):
    manifest = json.loads((directory / "manifest.json").read_text())
    if manifest.get("version") != 1:
        raise ValueError("Unsupported audio cache version.")
    extension = manifest.get("extension", ".wav")
    if extension not in {".wav", ".m4a"}:
        raise ValueError("Unsupported audio cache format.")
    slots = {slot: directory / cache_filename(slot, extension) for slot in manifest["slots"]}
    if not slots or any(not asset.is_file() for asset in slots.values()):
        raise ValueError("Audio cache is incomplete. Restore or rebuild the cache.")
    return manifest["state"], slots


class Handler(BaseHTTPRequestHandler):
    @property
    def fixture_only(self):
        return getattr(self.server, "fixture_only", False)

    def respond(self, payload, kind="application/json", status=200):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(payload)

    def json(self, data, status=200):
        self.respond(json.dumps(data, allow_nan=False).encode(), status=status)

    def do_POST(self):
        port = self.server.server_port
        host = self.headers.get("Host", "")
        path = urlsplit(self.path).path
        if path not in {"/api/account-research", "/api/account-research/connect"}:
            self.json({"error": "Not found"}, 404)
            return
        if host not in {f"localhost:{port}", f"127.0.0.1:{port}"} or self.headers.get("Origin") != f"http://{host}":
            self.json({"error": "Open Project Pulse on its local address."}, 403)
            return
        if self.fixture_only:
            self.json({"error": "ZoomInfo Account Research is disabled in review mode."}, 403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 1 <= length <= 4096:
                raise ValueError
            arguments = json.loads(self.rfile.read(length))
            if not isinstance(arguments, dict):
                raise ValueError
        except (UnicodeError, ValueError):
            self.json({"error": "Invalid research request."}, 400)
            return
        if path.endswith("/connect"):
            self.connect_account_research(arguments)
            return
        session = getattr(self.server, "account_research", None)
        if session is None:
            self.json({"error": "Connect to ZoomInfo before running a new brief.", "needsConnection": True}, 503)
            return
        try:
            question = arguments.get("question", "")
            if arguments.get("confirmCreditUse") is not True or not isinstance(question, str) or len(question) > 600:
                raise ValueError
            target = research_target(arguments)
        except ValueError:
            self.json({"error": "Choose a verified account, confirm AI credit use, and keep the question under 601 characters."}, 400)
            return
        if not session.lock.acquire(blocking=False):
            self.json({"error": "An account brief is already running."}, 409)
            return
        try:
            record = session.run(*target, question=question.strip())
            save_brief(PRIVATE / CACHE_NAME, record)
        except HTTPError as error:
            if error.code == 401:
                self.server.account_research = None
            self.json({"error": f"ZoomInfo rejected Account Research (HTTP {error.code}).",
                       "needsConnection": error.code == 401}, 502)
            return
        except (OSError, ValueError, TypeError, KeyError, RuntimeError):
            self.json({"error": "The research brief could not be saved. Check ZoomInfo credit activity before retrying."}, 502)
            return
        finally:
            session.lock.release()
        self.json({"brief": record, "enabled": True})

    def connect_account_research(self, arguments):
        client_id = arguments.get("clientId")
        secret = arguments.get("clientSecret")
        if (not isinstance(client_id, str) or not client_id.strip() or len(client_id) > 200
                or not isinstance(secret, str) or not secret.strip() or len(secret) > 1024):
            self.json({"error": "Enter your registered ZoomInfo client ID and client secret."}, 400)
            return
        if not RESEARCH_CONNECT_LOCK.acquire(blocking=False):
            self.json({"error": "A ZoomInfo sign-in is already open. Complete it in the browser."}, 409)
            return
        try:
            token = oauth_sign_in(client_id.strip(), secret.strip(), browser_return=True)
            self.server.account_research = ResearchSession(ZoomInfo(token))
        except HTTPError as error:
            self.json({"error": f"ZoomInfo rejected the research connection (HTTP {error.code})."}, 502)
            return
        except (RuntimeError, ValueError) as error:
            self.json({"error": str(error)}, 502)
            return
        except (OSError, KeyError, TypeError):
            self.json({"error": "ZoomInfo sign-in could not be completed."}, 502)
            return
        finally:
            RESEARCH_CONNECT_LOCK.release()
        self.json({"enabled": True})

    def do_GET(self):
        port = self.server.server_port
        if self.headers.get("Host") not in {f"localhost:{port}", f"127.0.0.1:{port}"}:
            self.json({"error": "Use the local Project Pulse address."}, 403)
            return
        url = urlsplit(self.path)
        path = url.path
        if path in ASSETS:
            if self.fixture_only and path.startswith("/guide/"):
                self.json({"error": "Not found"}, 404)
                return
            asset = WEB / ASSETS[path]
            if not asset.is_file():
                self.json({"error": "Not found"}, 404)
                return
            self.respond(asset.read_bytes(), mimetypes.guess_type(asset)[0])
        elif path == "/api/state":
            cache = getattr(self.server, "audio_cache", None)
            audio = cache[0] if cache else (
                {"localAudio": False, "packs": [], "instruments": []} if self.fixture_only else local_audio_state()
            )
            self.json({**current_data(self.fixture_only), "events": list(EVENTS),
                       "relationshipTypes": list(RELATIONSHIP_MODEL), "reviewMode": self.fixture_only,
                       "guideImages": not self.fixture_only and all(
                           (WEB / name).is_file() for route, name in ASSETS.items() if route.startswith("/guide/")),
                       "cachedAudio": cache is not None, **audio})
        elif path == "/api/diagnostics":
            if self.fixture_only:
                data = current_data(fixture_only=True)
                self.json({"reviewMode": True, "companyCount": len(data["companies"]),
                           **({"cachedAudio": True} if getattr(self.server, "audio_cache", None) else {}),
                           "documentedRelationships": len(data["edges"]),
                           "connectedCompanies": len({edge[key] for edge in data["edges"] for key in ("from", "to")})})
            else:
                self.json(diagnostics(getattr(self.server, "audio_cache", None)))
        elif path == "/api/account-research":
            if self.fixture_only:
                self.json({"error": "ZoomInfo Account Research is disabled in review mode."}, 403)
                return
            args = {key: values[0] for key, values in parse_qs(url.query).items()}
            try:
                company_id, _, provider_id, context = research_target(args)
            except ValueError as error:
                self.json({"error": str(error)}, 400)
                return
            self.json({"brief": saved_brief(PRIVATE / CACHE_NAME, company_id, context, provider_id),
                       "enabled": bool(getattr(self.server, "account_research", None))})
        elif path == "/api/scenario":
            query = parse_qs(url.query)
            try:
                title = query.get("title", [""])[0].strip()
                result = simulate(current_data(self.fixture_only), query["origin"][0], query["event"][0],
                                  float(query["magnitude"][0]), int(query["depth"][0]),
                                  float(query["uncertainty"][0]), title=title or None,
                                  direction=query.get("direction", ["default"])[0],
                                  relationship=query.get("relationship", [None])[0])
            except (KeyError, ValueError):
                self.json({"error": "Invalid scenario parameters."}, 400)
                return
            self.json({"results": result, "title": title or query["event"][0],
                       "model": "signed-exposure",
                       "provenance": "Public company disclosures; modeled scenario impact"})
        elif path.startswith("/sample/"):
            slot = path.removeprefix("/sample/")
            cache = getattr(self.server, "audio_cache", None)
            content_type = "audio/wav"
            try:
                if cache:
                    sample = cache[1].get(slot)
                    audio = sample.read_bytes() if sample else None
                    if sample and sample.suffix == ".m4a":
                        content_type = "audio/mp4"
                elif self.fixture_only:
                    audio = None
                else:
                    source = sample_source(slot)
                    audio = audio_payload(*source) if source[0] else None
            except (OSError, EOFError, wave.Error):
                audio = None
            if audio is None:
                self.json({"error": "Audio unavailable"}, 404)
                return
            self.respond(audio, content_type)
        else:
            self.json({"error": "Not found"}, 404)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Start the local Project Pulse server.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--research", action="store_true", help="Sign in to enable on-demand ZoomInfo Account Research.")
    mode.add_argument("--review", action="store_true", help="Use illustrative profiles, public sources and built-in audio.")
    mode.add_argument("--export-audio", type=Path, metavar="DIRECTORY", help="Cache all local playback clips and audio metadata.")
    parser.add_argument("--audio-cache", type=Path, metavar="DIRECTORY", help="Serve cached clips instead of reading the sample library.")
    args = parser.parse_args()
    if args.audio_cache and args.export_audio:
        parser.error("--audio-cache cannot be used with --export-audio")
    try:
        if args.export_audio:
            count, size, unavailable = export_audio_cache(args.export_audio)
            print(f"Exported {count} playback routes ({size:,} bytes) to {args.export_audio}")
            if unavailable:
                print(f"{unavailable} WAVs also unavailable through the original local playback routes.")
            raise SystemExit(0)
        audio_cache = load_audio_cache(args.audio_cache) if args.audio_cache else None
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"Audio cache error: {error}\n")
    port = int(os.environ.get("PULSE_PORT", "8765"))
    try:
        with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
            server.fixture_only = args.review
            server.audio_cache = audio_cache
            server.account_research = None
            if args.research:
                try:
                    server.account_research = ResearchSession(ZoomInfo(sign_in_interactively()))
                except (EOFError, OSError, RuntimeError, ValueError) as error:
                    raise SystemExit(f"Account Research could not connect: {error}") from None
                print("Account Research ready. Each new brief requires confirmation in Project Pulse.", flush=True)
            label = "Project Pulse review mode" if args.review else "Project Pulse"
            print(f"{label} at http://127.0.0.1:{server.server_port}", flush=True)
            server.serve_forever()
    except PermissionError:
        raise SystemExit("This environment blocks local HTTP sockets. Start Project Pulse in macOS Terminal.") from None
    except KeyboardInterrupt:
        pass
