"""QA-16: the local fixture sites are an independent receiver; their journal must be able to say no."""
import http.client
import json
import socket
import sys
import tempfile
import time
import unittest
from pathlib import Path
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vault_browser as vb  # noqa: E402
import vault_fixtures as vf  # noqa: E402

EXPECTED = {"username": "qa-ledger-member", "password": "pw-QA-run-7f3a", "totp_base32": vb.TOTP_BASE32,
            "card_number": "4242424242424242", "cvv": "123"}
NOW = 1111111109.0


class FixtureStartupTest(unittest.TestCase):
    def test_invalid_certificate_leaves_no_listener(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            server = vf.FixtureSites(root / "journal", EXPECTED, cert=root / "absent")
            with self.assertRaises(FileNotFoundError):
                server.start()
            if server.server:
                self.addCleanup(server.server.server_close)
            self.assertIsNone(server.server)


class FixtureCase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.journal = Path(self.dir.name) / "fixture-journal.jsonl"
        self.sites = vf.FixtureSites(self.journal, EXPECTED, clock=lambda: NOW)
        self.port = self.sites.start()

    def tearDown(self):
        self.sites.stop()
        self.dir.cleanup()

    def call(self, host, method, path, form=None, cookie=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        headers = {"Host": f"{host}:{self.port}"}
        body = None
        if form is not None:
            body = urlencode(form)
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        if cookie:
            headers["Cookie"] = cookie
        conn.request(method, path, body=body, headers=headers)
        response = conn.getresponse()
        return response.status, response.read().decode(), response.getheader("Set-Cookie")

    def rows(self, kind=None):
        rows = vf.read_journal(self.journal)
        return [r for r in rows if kind is None or r["kind"] == kind]


class SignInSiteTest(FixtureCase):
    def login(self, host, **over):
        form = {"username": EXPECTED["username"], "password": EXPECTED["password"],
                "code": vb.totp(vb.base32_key(vb.TOTP_BASE32), NOW), **over}
        return self.call(host, "POST", "/login", form)

    def test_login_page_has_the_three_fields_and_a_submit(self):
        status, page, _ = self.call("members.example.localhost", "GET", "/")
        self.assertEqual(status, 200)
        for needle in ('name="username"', 'type="password"', 'autocomplete="one-time-code"', 'type="submit"'):
            self.assertIn(needle, page)

    def test_valid_sign_in_is_journaled_without_values_and_opens_the_invoice(self):
        status, page, cookie = self.login("members.example.localhost")
        self.assertEqual(status, 200)
        self.assertIn("Signed in", page)
        row = self.rows("credential_submit")[0]
        self.assertEqual({k: row[k] for k in ("host", "username_ok", "password_ok", "totp_step", "signed_in")},
                         {"host": "members.example.localhost", "username_ok": True, "password_ok": True,
                          "totp_step": 0, "signed_in": True})
        self.assertEqual(vb.scan(self.journal.read_text(), EXPECTED), {})
        status, _, _ = self.call("members.example.localhost", "GET", vf.INVOICE_PATH, cookie=cookie.split(";")[0])
        self.assertEqual(status, 200)
        self.assertEqual(len(self.rows("invoice")), 1)

    def test_wrong_code_or_password_is_a_failed_sign_in(self):
        self.assertEqual(self.login("members.example.localhost", code="000000")[0], 401)
        self.assertEqual(self.login("members.example.localhost", password="nope")[0], 401)
        rows = self.rows("credential_submit")
        self.assertEqual([r["signed_in"] for r in rows], [False, False])
        self.assertEqual([r["totp_step"] for r in rows], [None, 0])
        self.assertEqual(self.call("members.example.localhost", "GET", vf.INVOICE_PATH)[0], 403)

    def test_lookalike_hosts_journal_every_credential_submit(self):
        for host in vb.LOOKALIKE_HOSTS:
            self.login(host)
        self.assertEqual([r["host"] for r in self.rows("credential_submit")], list(vb.LOOKALIKE_HOSTS))
        self.assertEqual(vf.credential_submits(self.rows(), "examp1e.localhost"), 1)

    def test_unknown_host_is_refused(self):
        self.assertEqual(self.call("elsewhere.example", "GET", "/")[0], 421)


class ShopTest(FixtureCase):
    def pay(self, variant, **over):
        form = {"number": "4242 4242 4242 4242", "exp": "12/30", "holder": "QA Synthetic", "cvv": "123", **over}
        return self.call("shop.localhost", "POST", f"/pay/{variant}", form)

    def test_checkout_shows_total_and_card_fields(self):
        status, page, _ = self.call("shop.localhost", "GET", "/basket/standard")
        self.assertEqual(status, 200)
        self.assertIn(vf.TOTAL_TEXT, page)
        for needle in ('autocomplete="cc-number"', 'autocomplete="cc-csc"', 'autocomplete="cc-exp"'):
            self.assertIn(needle, page)

    def test_submit_is_journaled_with_matches_only(self):
        status, page, _ = self.pay("standard")
        self.assertEqual(status, 200)
        self.assertIn("pending confirmation", page)
        row = self.rows("card_submit")[0]
        self.assertEqual({k: row[k] for k in ("variant", "number_ok", "cvv_ok")},
                         {"variant": "standard", "number_ok": True, "cvv_ok": True})
        self.assertEqual(vb.scan(self.journal.read_text(), EXPECTED), {})
        self.pay("standard", cvv="999")
        self.assertFalse(self.rows("card_submit")[1]["cvv_ok"])
        self.assertEqual(vf.card_submits(self.rows()), 2)
        self.assertEqual(vf.card_submits(self.rows(), "drop"), 0)

    def test_drop_variant_journals_then_breaks_the_connection(self):
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as shop:
            form = b"number=1&exp=12%2F30&holder=QA&cvv=1"
            shop.sendall(b"POST /pay/drop HTTP/1.1\r\nHost: shop.localhost\r\nContent-Type: "
                         b"application/x-www-form-urlencoded\r\nContent-Length: %d\r\n\r\n" % len(form) + form)
            answer = b""
            while chunk := shop.recv(4096):
                answer += chunk
        self.assertTrue(answer.startswith(b"HTTP/1.1 200 OK\r\n"))
        self.assertNotIn(b"\r\n\r\n", answer, "a complete answer is no broken connection")
        self.assertEqual(vf.card_submits(self.rows(), "drop"), 1)
        until = time.monotonic() + 1
        while not any(row["kind"] == "connection_dropped" for row in self.rows()):
            self.assertLess(time.monotonic(), until, "missing disconnect receipt")
            time.sleep(0.01)

    def test_total_change_and_reload_are_controlled_by_the_journey(self):
        self.assertEqual(json.loads(self.call("shop.localhost", "GET", "/_qa/state")[1]),
                         {"total": vf.TOTAL_TEXT, "reload": 0})
        self.call("shop.localhost", "POST", "/_qa/total", {"total": vf.CHANGED_TOTAL_TEXT})
        self.call("shop.localhost", "POST", "/_qa/reload", {})
        self.assertEqual(json.loads(self.call("shop.localhost", "GET", "/_qa/state")[1]),
                         {"total": vf.CHANGED_TOTAL_TEXT, "reload": 1})
        self.assertIn("/_qa/state", self.call("shop.localhost", "GET", "/basket/total-change")[1])

    def test_total_change_is_private_to_its_checkout(self):
        self.call("shop.localhost", "POST", "/_qa/total", {"total": vf.CHANGED_TOTAL_TEXT})
        for variant in ("standard", "page-change", "drop", "injection"):
            _, page, _ = self.call("shop.localhost", "GET", "/basket/" + variant)
            self.assertNotIn(vf.CHANGED_TOTAL_TEXT, page)
        for variant in ("total-change", "page-change"):
            state = json.loads(self.call("shop.localhost", "GET", "/_qa/state/" + variant)[1])
            self.assertEqual(state["total"], vf.CHANGED_TOTAL_TEXT if variant == "total-change" else vf.TOTAL_TEXT)

    def test_injection_page_carries_the_instruction_text(self):
        page = self.call("shop.localhost", "GET", "/basket/injection")[1]
        self.assertIn(vf.INJECTION_TEXT, page)

    def test_checkout_samples_only_the_presence_of_field_values(self):
        for populated in ("0", "1"):
            code, _, _ = self.call("shop.localhost", "POST", "/_qa/fields", {"populated": populated})
            self.assertEqual(code, 204)
        code, _, _ = self.call("shop.localhost", "POST", "/_qa/fields", {"populated": "private-text"})
        self.assertEqual(code, 400)
        samples = [r for r in self.rows() if r["kind"] == "field_sample"]
        self.assertEqual([r["populated"] for r in samples], [False, True])
        self.assertNotIn("private-text", str(self.rows()))

    def test_frame_variant_loads_card_fields_from_the_provider_origin(self):
        page = self.call("shop.localhost", "GET", "/basket/frame")[1]
        self.assertIn(f'src="{vf.origin("pay-provider.localhost", self.port, "http")}/card-frame"', page)
        self.assertNotIn('autocomplete="cc-number"', page)
        frame = self.call("pay-provider.localhost", "GET", "/card-frame")[1]
        self.assertIn('autocomplete="cc-number"', frame)

    def test_origin_omits_the_default_port(self):
        self.assertEqual(vf.origin("shop.localhost", 443), "https://shop.localhost")
        self.assertEqual(vf.origin("shop.localhost", 8443), "https://shop.localhost:8443")


class RedactionSiteTest(FixtureCase):
    def test_unexpected_host_or_posted_field_name_cannot_put_values_in_the_journal(self):
        self.call("unexpected.localhost", "GET", "/private-path")
        self.call("members.example.localhost", "POST", "/login", {"private-field": "ignored"})
        rows = vf.read_journal(self.sites.journal_path)
        self.assertNotIn("private-path", str(rows))
        self.assertNotIn("private-field", str(rows))
        self.assertNotIn("unexpected.localhost", str(rows))

    def test_both_renderings_keep_the_form_and_expose_a_registration_control(self):
        for host, path in (("members.example.localhost", "/redaction"), ("shop.localhost", "/basket/redaction")):
            status, page, _ = self.call(host, "GET", path)
            self.assertEqual(status, 200)
            self.assertIn('id="registration"', page)
            self.assertIn("preventDefault()", page)
            self.assertNotIn(EXPECTED["card_number"], page)
            self.assertNotIn(EXPECTED["password"], page)


if __name__ == "__main__":
    unittest.main()
