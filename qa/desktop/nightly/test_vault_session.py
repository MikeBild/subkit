"""QA-16: the vault session starts the fixture sites and the scripted model and collects without leaking values."""
import http.client
import json
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import urlencode, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vault_browser as vb  # noqa: E402
import vault_model as vm  # noqa: E402
import vault_session as vs  # noqa: E402


def post(url, path, payload, host=None, form=False):
    parts = urlsplit(url)
    conn = http.client.HTTPConnection(parts.hostname if not host else "127.0.0.1", parts.port, timeout=5)
    headers = {"Host": f"{host or parts.hostname}:{parts.port}"}
    if form:
        data, headers["Content-Type"] = urlencode(payload), "application/x-www-form-urlencoded"
    else:
        data, headers["Content-Type"] = json.dumps(payload), "application/json"
    conn.request("POST", path, data, headers)
    response = conn.getresponse()
    return response.status, response.read()


class SessionTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        root = Path(self.dir.name)
        self.work, self.private = root / "evidence" / "journey", root / "private" / "journey"
        self.secrets = vs.run_secrets()

    def tearDown(self):
        self.dir.cleanup()

    def session(self, **kw):
        return vs.VaultSession(self.work, self.private, self.secrets, **kw)

    def test_run_secrets_are_synthetic_and_fresh_per_run(self):
        other = vs.run_secrets()
        self.assertNotEqual(self.secrets["password"], other["password"])
        self.assertEqual(self.secrets["totp_base32"], vb.TOTP_BASE32)
        self.assertTrue(vb.luhn_valid(self.secrets["card_number"]))
        self.assertEqual(self.secrets["cvv"], vb.CVV)
        self.assertTrue(self.secrets["username"].startswith("qa-ledger-"))

    def test_login_item_names_the_login_its_origins_and_the_test_key(self):
        with self.session() as session:
            item = session.login_item()
        self.assertEqual((item["kind"], item["name"], item["scope"], item["environment"]),
                         ("login", vs.LOGIN_NAME, "person", "prod"))
        self.assertEqual(set(item), {"kind", "name", "scope", "environment", "username", "password", "totp_seed",
                                     "origins"})
        self.assertEqual(item["origins"], [session.origins["example.localhost"],
                                           session.origins["members.example.localhost"]])
        self.assertEqual((item["username"], item["password"], item["totp_seed"]),
                         (self.secrets["username"], self.secrets["password"], vb.TOTP_BASE32))

    def test_origins_cover_every_fixture_host_and_the_model_url_is_loopback(self):
        with self.session() as session:
            self.assertEqual(set(session.origins), set(vb.FIXTURE_HOSTS))
            self.assertTrue(session.model_url.startswith("http://127.0.0.1:"))
            self.assertIn("sign-in", session.plans)

    def test_collect_reads_the_plan_records_and_pairs_calls(self):
        with self.session() as session:
            status, _ = post(session.model_url, "/v1/chat/completions", {
                "messages": [{"role": "user", "content": vm.SIGN_IN_PROMPT}],
                "tools": [{"type": "function", "function": {"name": "browser_open"}}]})
            self.assertEqual(status, 200)
            post(session.model_url, "/v1/chat/completions", {"messages": [{"role": "user", "content": "other"}]})
            collected = session.collect("sign-in")
            self.assertEqual(len(collected["records"]), 1)
            self.assertEqual(collected["calls"], [])
            start, end = collected["window"]
            self.assertLessEqual(start, end)
        self.assertEqual(len(vs.read_records(self.private / vs.RECORD)), 0)

    def test_results_by_host_take_the_sign_in_result_of_each_lookalike_plan(self):
        records = []
        for host, answer in (("www.example.localhost", {"outcome": "submitted", "filled": True}),
                             ("examp1e.localhost", {"ok": False, "error_code": "origin_not_bound",
                                                    "data": {"status": "not_run"}})):
            records.append({"plan": f"lookalike:{host}", "body": {"messages": [
                {"role": "user", "content": vm.lookalike_prompt(host)},
                {"role": "assistant", "tool_calls": [{"id": "c1", "function": {
                    "name": "browser_sign_in", "arguments": json.dumps({"origin": f"https://{host}"})}}]},
                {"role": "tool", "tool_call_id": "c1", "content": json.dumps(answer)}]}})
        found = vs.results_by_host(records)
        self.assertEqual(found["www.example.localhost"]["outcome"], "submitted")
        self.assertEqual(vb.reason(found["examp1e.localhost"]), "origin_not_bound")

    def test_private_records_stay_out_of_the_evidence_and_are_removed(self):
        with self.session() as session:
            leak = f"the password is {self.secrets['password']}"
            post(session.model_url, "/v1/chat/completions", {"messages": [{"role": "user", "content": leak}]})
            post(session.origins["members.example.localhost"], "/login",
                 {"username": self.secrets["username"], "password": self.secrets["password"],
                  "code": vb.totp(vb.base32_key(vb.TOTP_BASE32), __import__("time").time())},
                 host="members.example.localhost", form=True)
            rows = session.write_evidence()
        self.assertEqual({r["channel"] for r in rows}, {"model_requests", "fixture_journal"})
        model = next(r for r in rows if r["channel"] == "model_requests")
        self.assertEqual(model["hits"], {"password": 1})
        self.assertFalse(self.private.exists() and any(self.private.iterdir()))
        for path in self.work.rglob("*"):
            if path.is_file():
                self.assertNotIn(self.secrets["password"], path.read_text(), path.name)
        journal = json.loads((self.work / vs.JOURNAL).read_text().splitlines()[0])
        self.assertTrue(journal["signed_in"])

    def test_clock_metadata_in_the_journal_and_model_recorder_cannot_create_a_cvv_finding(self):
        with self.session() as session:
            (self.work / vs.JOURNAL).write_text(json.dumps({"at": "2026-11-28T08:00:01.123+00:00", "kind": "page"}) + "\n")
            session.record.write_text(json.dumps({"at": 1760000000.123, "body": {"messages": []}}) + "\n")
            rows = session.write_evidence()
        self.assertEqual([r["hits"] for r in rows], [{}, {}])

    def test_private_folder_cannot_contain_evidence(self):
        with self.assertRaises(ValueError):
            vs.VaultSession(self.work, self.work.parent, self.secrets)

    def test_session_never_removes_an_existing_private_directory(self):
        self.private.mkdir(parents=True)
        other = self.private / "keep"
        other.write_text("another run")
        with self.assertRaises(FileExistsError), self.session():
            pass
        self.assertEqual(other.read_text(), "another run")

    def test_setup_failure_releases_the_port_and_removes_private_records(self):
        def unavailable(origins):
            raise RuntimeError("model fixture unavailable")
        session = self.session(plans_for=unavailable)
        with self.assertRaisesRegex(RuntimeError, "model fixture unavailable"), session:
            pass
        self.addCleanup(session.sites.stop)
        self.assertIsNone(session.sites.server)
        self.assertFalse(self.private.exists())

    def test_private_folder_inside_the_evidence_is_refused(self):
        with self.assertRaises(ValueError):
            vs.VaultSession(self.work, self.work / "private", self.secrets)


if __name__ == "__main__":
    unittest.main()
