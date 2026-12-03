"""Read the chat, vault activity and audit trail of the nightly's bundled Engine."""
from __future__ import annotations

import http.client
import json
from pathlib import Path
import sys
from urllib.parse import urlencode, urlsplit
from uuid import UUID

from vault_grammar import message_text_runs

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from fixture_libpq import query_libpq  # noqa: E402


class FixtureEngine:
    """Requests go directly to the fixture's loopback socket, including when a proxy is configured."""
    def __init__(self, origin, key):
        address = urlsplit(origin)
        if (address.scheme != "http" or address.hostname not in ("localhost", "127.0.0.1")
                or not address.port or address.username is not None or address.password is not None
                or address.path or address.query or address.fragment or not key):
            raise ValueError("a bundled Engine origin and a fixture API key are required")
        self.last_trace_id = None
        self.host, self.port, self.key = address.hostname, address.port, key

    def get(self, path):
        return self.request("GET", path)

    def probe(self, method, path):
        """The status and JSON body of a request whose status is the observation itself."""
        conn = http.client.HTTPConnection(self.host, self.port, timeout=10)
        try:
            conn.request(method, path, headers={"Authorization": "Bearer " + self.key})
            response = conn.getresponse()
            self.last_trace_id = response.getheader("x-trace-id")
            try:
                data = json.load(response)
            except ValueError:
                data = None
            return response.status, data if isinstance(data, dict) else {}
        finally:
            conn.close()

    def request(self, method, path, body=None, status=200):
        conn = http.client.HTTPConnection(self.host, self.port, timeout=10)
        try:
            conn.request(method, path, body=json.dumps(body).encode() if body is not None else None,
                         headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"})
            response = conn.getresponse()
            self.last_trace_id = response.getheader("x-trace-id")
            if response.status != status:
                raise RuntimeError(f"fixture Engine readback returned HTTP {response.status}")
            if status == 204:
                return None
            data = json.load(response)
            if not isinstance(data, dict):
                raise ValueError("fixture Engine readback requires a JSON object")
            return data
        finally:
            conn.close()


def sign_in_uses(reader, item_id, conversation_id):
    item, chat = str(UUID(item_id)), str(UUID(conversation_id))
    activity = reader.get(f"/v1/vault/{item}/activity")["items"]
    filters = urlencode({"action": "vault.item.used", "resource_type": "vault_item",
                         "resource_id": item, "conversation_id": chat})
    audit = reader.get("/v1/audit-log?" + filters)["items"]
    # The audit API projects safe fields. The item activity exposes the use details on
    # the same event id (vault/service.ts vaultItemActivity, audit/projection.ts).
    ids = {e["id"] for e in audit if e["action"] == "vault.item.used" and e["result"] == "success"
           and e["resource_type"] == "vault_item" and e["resource_id"] == item and e["conversation_id"] == chat}
    activity_by_id = {e["id"]: e["metadata"] for e in activity if e["action"] == "vault.item.used"
                      and e["result"] == "success" and e["metadata"].get("conversation_id") == chat}
    uses = [activity_by_id[key] for key in sorted(ids & activity_by_id.keys())]
    if ids != activity_by_id.keys():
        uses.append({"unmatched_audit": len(ids - activity_by_id.keys()),
                     "unmatched_activity": len(activity_by_id.keys() - ids)})
    return uses


def conversation_events(reader, conversation_id):
    chat = str(UUID(conversation_id))
    detail = reader.get(f"/v1/conversations/{chat}")
    if detail["conversation"]["id"] != chat:
        raise ValueError("readback returned a different conversation")
    events = [{"role": message["role"], "text": text}
              for message in detail["messages"] if message["role"] in ("user", "assistant")
              for text in message_text_runs(message["parts"]) if text is not None]
    pending = (detail.get("resume_summary") or {}).get("pending_approval")
    if pending and pending["tool_name"] == "ask_user_confirm":
        question = (pending.get("prompt") or {}).get("question") or pending["summary"]
        events.append({"role": "question", "text": question})
    return events


def readonly_query(runtime, sql):
    """One SELECT in a read-only transaction against the bundled Engine's database; returns the first column."""
    text = sql.strip()
    if not text.upper().startswith("SELECT ") or ";" in text:
        raise ValueError("fixture database readback allows exactly one SELECT")
    config = json.loads((Path(runtime) / "bundled-server-oidc/fixture-readback-context.json").read_text())["postgres"]
    password = Path(config["password_file"]).read_text().strip()
    row = query_libpq(config["libpq"], {"host": "127.0.0.1", "port": str(config["port"]),
                      "dbname": config["database"], "user": config["user"], "password": password,
                      "connect_timeout": "3", "options": "-c default_transaction_read_only=on -c statement_timeout=5000"},
                      text, columns=1)
    if row is None:
        raise RuntimeError("bundled Engine database readback unavailable")
    return row[0][0]
