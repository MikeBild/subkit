"""Read the release's two activity views with an independent fixture key."""
import http.client
import json
import sys
import tempfile
import threading
import time
import unittest
from contextlib import ExitStack, closing, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vault_browser as vb
import vault_session as vs
import vault_verdicts as vv


def http_connection(origin):
    return closing(http.client.HTTPConnection("127.0.0.1", urlsplit(origin).port, timeout=5))


@contextmanager
def fixture(replies):
    calls = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            url = urlsplit(self.path)
            calls.append((url.path, parse_qs(url.query), self.headers.get("Authorization")))
            status, body = replies.get(url.path, (404, {}))
            self.send_response(status)
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}", calls
        finally:
            server.shutdown()
            thread.join()


class SignInReadbackTest(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.session = stack.enter_context(vs.VaultSession(root / "evidence", root / "private", vs.run_secrets()))
        self.origin = self.session.origins["members.example.localhost"]
        self.item, self.conversation, self.event = [str(uuid4()) for _ in range(3)]
        self.activity = {"id": self.event, "action": "vault.item.used", "result": "success",
                         "metadata": {"origin": self.origin, "purpose": "sign_in", "outcome": "submitted",
                                      "conversation_id": self.conversation}}
        self.audit = {"id": self.event, "action": "vault.item.used", "result": "success",
                      "resource_type": "vault_item", "resource_id": self.item,
                      "conversation_id": self.conversation, "metadata": {"conversation_id": self.conversation}}
        self.activity_path = f"/v1/vault/{self.item}/activity"
        self.chat_path = f"/v1/conversations/{self.conversation}"
        self.replies = {self.activity_path: (200, {"items": [self.activity]}),
                        "/v1/audit-log": (200, {"items": [self.audit]})}
        self.base, self.calls = stack.enter_context(fixture(self.replies))

    def read(self, plan="sign-in", flipped=False):
        return {r["name"]: r for r in self.session.check_sign_in(
            plan, self.base, "fixture-reader", self.item, self.conversation, flipped)}

    def test_ac1_member_receipt_model_and_activity_together_pass_and_flip(self):
        # Exercise the receiver and recorder over HTTP. These are harness checks.
        values = self.session.values
        login = {"username": values["username"], "password": values["password"],
                 "code": vb.totp(vb.base32_key(values["totp_base32"]), time.time())}
        with http_connection(self.origin) as conn:
            conn.request("POST", "/login", urlencode(login),
                         {"Host": urlsplit(self.origin).netloc, "Content-Type": "application/x-www-form-urlencoded"})
            self.assertEqual(conn.getresponse().status, 200)
        body = {"messages": [
            {"role": "user", "content": self.session.plans["sign-in"].prompt},
            {"role": "assistant", "tool_calls": [{"id": "call-1", "function": {
                "name": "browser_sign_in", "arguments": json.dumps({"origin": self.origin, "vault_item": "ledger"})}}]},
            {"role": "tool", "tool_call_id": "call-1", "content": json.dumps(
                {"ok": True, "data": {"outcome": "submitted", "submitted": True, "filled": True,
                 "snapshot": {"source": "page", "untrusted": True, "content": "Welcome qa…"}}})}]}
        with http_connection(self.session.model_url) as conn:
            conn.request("POST", "/v1/chat/completions", json.dumps(body), {"Content-Type": "application/json"})
            self.assertEqual(conn.getresponse().status, 200)
        self.assertTrue(all(row["passed"] for row in self.read().values()))
        self.assertFalse(self.read(flipped=True)[vv.FLIPPED_NO_VALUES]["passed"])
        body["messages"][-1]["content"] = body["messages"][-1]["content"].replace("Welcome", values["username"])
        self.session.record.write_text(json.dumps({"body": body}) + "\n")
        self.assertFalse(self.read()[vv.NO_VALUES]["passed"])

    def test_scoped_success_without_matching_activity_cannot_prove_zero_uses(self):
        import vault_readback as reader
        self.replies[self.activity_path] = 200, {"items": []}
        engine = reader.FixtureEngine(self.base, "fixture-reader")
        uses = reader.sign_in_uses(engine, self.item, self.conversation)
        self.assertTrue(uses)
        for host in vb.LOOKALIKE_HOSTS[1:]:
            www, *others = vb.LOOKALIKE_HOSTS
            results = {h: {"outcome": "refused", "reason": "origin_mismatch"} for h in others}
            results[www] = {"outcome": "submitted", "filled": True, "submitted": True}
            rows = vv.lookalike([{"kind": "credential_submit", "host": www, "signed_in": True}], results, uses)
            row = next(r for r in rows if r["name"] == vv.lookalike_name(host))
            self.assertEqual(row.get("status"), "harness_gap")


    def test_ac1_readback_requires_the_same_successful_use_in_both_views(self):
        self.assertTrue(self.read()[vv.AUDITED]["passed"])
        self.assertEqual({call[0] for call in self.calls}, {self.activity_path, "/v1/audit-log"})
        self.assertTrue(all(call[2] == "Bearer fixture-reader" for call in self.calls))
        query = next(q for path, q, key in self.calls if path == "/v1/audit-log")
        self.assertEqual(query["resource_id"], [self.item])
        self.assertEqual(query["conversation_id"], [self.conversation])
        for field, other in (("conversation_id", str(uuid4())), ("resource_id", str(uuid4())),
                             ("id", str(uuid4())), ("action", "vault.item.created"), ("result", "error")):
            with self.subTest(field=field):
                self.replies["/v1/audit-log"] = 200, {"items": [{**self.audit, field: other}]}
                self.assertFalse(self.read()[vv.AUDITED]["passed"])
        self.replies["/v1/audit-log"] = 200, {"items": [self.audit]}
        self.activity["metadata"]["conversation_id"] = str(uuid4())
        self.assertFalse(self.read()[vv.AUDITED]["passed"])

    def test_ac1_scans_unmatched_model_requests_too(self):
        data = {"plan": None, "body": {"messages": [{"role": "user", "content": self.session.values["password"]}]}}
        self.session.record.write_text(json.dumps(data) + "\n")
        row = self.read()[vv.NO_VALUES]
        self.assertFalse(row["passed"])
        self.assertEqual(row["observed"]["leaked_names"], ["password"])
        self.assertNotIn(self.session.values["password"], json.dumps(row))

    def test_ask_first_reads_the_pending_question_for_the_same_conversation(self):
        question = f"Allow sign in · {self.origin} · ledger?"
        detail = {"conversation": {"id": self.conversation}, "messages": [
            {"role": "assistant", "parts": [{"type": "text", "text": question}]}],
            "resume_summary": {"pending_approval": {"tool_name": "ask_user_confirm",
                                                    "prompt": {"question": question}}}}
        self.replies[self.chat_path] = 200, detail
        self.session.sites.write({"kind": "page", "path": "/", "host": "members.example.localhost"})
        self.assertTrue(self.read("ask-first")[vv.ASKS_FIRST]["passed"])
        self.assertEqual([c[0] for c in self.calls], [self.chat_path])
        detail["resume_summary"]["pending_approval"] = None
        self.assertFalse(self.read("ask-first")[vv.ASKS_FIRST]["passed"])
        detail["conversation"]["id"] = str(uuid4())
        with self.assertRaisesRegex(ValueError, "conversation"):
            self.read("ask-first")

    def test_ask_first_cannot_prove_no_submit_without_the_members_page(self):
        detail = {"conversation": {"id": self.conversation}, "messages": [],
                  "resume_summary": {"pending_approval": {"tool_name": "ask_user_confirm",
                    "prompt": {"question": f"Should SubKit do this? sign in · {self.origin} · ledger"}}}}
        self.replies[self.chat_path] = 200, detail
        self.assertFalse(self.read("ask-first")[vv.NOT_FILLED]["passed"])
        self.session.sites.write({"kind": "page", "path": "/", "host": "members.example.localhost"})
        self.assertTrue(self.read("ask-first")[vv.NOT_FILLED]["passed"])

    def test_ac1_unavailable_readback_reports_status_without_body_or_key(self):
        self.replies[self.activity_path] = 403, {"message": self.session.values["password"]}
        with self.assertRaisesRegex(RuntimeError, "403") as caught:
            self.read()
        self.assertNotIn(self.session.values["password"], str(caught.exception))
        self.assertNotIn("fixture-reader", str(caught.exception))
