"""Read cached research and run an explicitly requested ZoomInfo account brief."""

from hashlib import sha256
import json
from pathlib import Path
import re
from threading import Lock

from zoominfo import read_json, save_snapshot, timestamp

TOOL = "account_research"
CACHE_NAME = "zoominfo-research"


def cache_path(directory: Path, company_id, context):
    key = json.dumps([company_id, context], sort_keys=True, ensure_ascii=True).encode()
    return directory / f"{company_id}-{sha256(key).hexdigest()[:20]}.json"


def saved_brief(directory, company_id, context, provider_id):
    if context is not None:
        record = read_json(cache_path(directory, company_id, context))
        return record if record.get("providerId") == provider_id else None
    records = (read_json(path) for path in directory.glob(f"{company_id}-*.json"))
    return max((row for row in records if row.get("providerId") == provider_id),
               key=lambda row: row.get("retrievedAt", ""), default=None)


def research_query(company, context, question=""):
    purpose = (
        f"Assess {company}'s exposure in a hypothetical {context['event'].lower()} starting at "
        f"{context['originName']}. The Project Butterfly model suggests {context['direction']} for this account. "
        "Treat that as a scenario, not a reported event or result."
        if context else f"Assess why {company} is worth researching now for a go-to-market account plan."
    )
    ask = f" The analyst's research question is: {question}" if question else ""
    return (
        f"{purpose} As of {timestamp()[:10]}, use public evidence only. Return a concise decision brief "
        "with up to three dated sources and URLs, evidence for and against the hypothesis, two relevant stakeholder roles, "
        "and one discovery action. Label inferences and missing evidence. Exclude private CRM or engagement details and "
        "personal contact information." + ask
    )


class ResearchSession:
    def __init__(self, client):
        self.client = client
        self.lock = Lock()
        tool = next((item for item in client.discover_tools() if item.get("name") == TOOL), None)
        if tool is None:
            raise ValueError("ZoomInfo did not expose Account Research for this sign-in.")
        schema = tool.get("inputSchema", {})
        properties = schema.get("properties", {})
        id_keys = {"zoominfocompanyid", "zicompanyid", "companyid"}
        id_key = next((name for name in properties if name.replace("_", "").lower() in id_keys), None)
        if not id_key or "query" not in properties or not set(schema.get("required", ())) <= {id_key, "query"}:
            raise ValueError("ZoomInfo returned an unsupported Account Research schema.")
        self.id_key = id_key
        self.string_id = properties[id_key].get("type") == "string"

    def run(self, company_id, company, provider_id, context, *, question=""):
        result = self.client.send("tools/call", {"name": TOOL, "arguments": {
            self.id_key: provider_id if self.string_id else int(provider_id),
            "query": research_query(company, context, question),
        }}, timeout=120)
        if result.get("isError"):
            raise ValueError("ZoomInfo did not return a usable research brief.")
        content = result.get("content")
        if not isinstance(content, list):
            content = []
        body = "\n\n".join(item["text"].strip() for item in content if isinstance(item, dict)
                           and item.get("type") == "text" and isinstance(item.get("text"), str)).strip()
        if not body:
            structured = result.get("structuredContent")
            if isinstance(structured, dict):
                body = next((structured[key].strip() for key in ("brief", "answer", "report")
                             if isinstance(structured.get(key), str) and structured[key].strip()), "")
        if not body:
            raise ValueError("ZoomInfo did not return a usable research brief.")
        urls = dict.fromkeys(url.rstrip(".,;!?") for url in re.findall(r'https://[^\s<>"\])]+', body))
        sources = [{"title": url, "url": url} for url in list(urls)[:8]]
        return {
            "companyId": company_id, "providerId": provider_id, "context": context, "retrievedAt": timestamp(),
            "source": "ZoomInfo Account Research", "validation": "Provider-generated. Check dates and source links before use.",
            "body": body, "sources": sources, "question": question,
        }


def save_brief(directory, record):
    save_snapshot(record, cache_path(directory, record["companyId"], record.get("context")))
