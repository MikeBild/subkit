"""QA-16: decision functions of the vault sign-in and payment journeys (no product needed)."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vault_browser as vb  # noqa: E402

PIN = {"tag": "v13.4.0", "commit": "21b6d75d0a32261bb9ae914c776607fad0ffb183", "desktop": True}


class DesktopGateTest(unittest.TestCase):
    def test_open_when_the_pinned_release_ships_desktop_13_4(self):
        self.assertEqual(vb.desktop_gate(PIN), {"state": "open", "desktop": "v13.4.0"})

    def test_blocked_when_the_pin_has_no_desktop_build(self):
        gate = vb.desktop_gate({**PIN, "desktop": False, "surfaces": {"desktop": "v13.3.0"}})
        self.assertEqual(gate["state"], "blocked")
        self.assertEqual(gate["reason"], "Desktop build for the pinned release not published")
        self.assertEqual(gate["desktop"], "v13.3.0")

    def test_older_desktop_surface_blocks_even_if_desktop_flag_is_set(self):
        self.assertEqual(vb.desktop_gate({**PIN, "surfaces": {"desktop": "v13.3.9"}})["state"], "blocked")
        self.assertEqual(vb.desktop_gate({**PIN, "surfaces": {"desktop": "v13.10.0"}})["state"], "open")

    def test_pin_before_13_4_blocks_and_missing_desktop_blocks(self):
        self.assertEqual(vb.desktop_gate({"tag": "v13.3.0", "desktop": True})["state"], "blocked")
        self.assertEqual(vb.desktop_gate({"tag": "v13.4.0", "desktop": False})["state"], "blocked")
        self.assertEqual(vb.desktop_gate({})["state"], "blocked")

    def test_blocked_attempts_carry_every_case_id(self):
        attempts = vb.blocked_attempts(vb.desktop_gate({"tag": "v13.3.0", "desktop": True}))
        self.assertEqual([a["id"] for a in attempts], list(vb.CASES))
        self.assertTrue(all(a["status"] == "blocked" and a["reason"] == vb.GATE_REASON for a in attempts))


class TotpTest(unittest.TestCase):
    # RFC 6238 appendix B, SHA-1, test key "12345678901234567890".
    def test_rfc6238_vectors(self):
        key = vb.base32_key(vb.TOTP_BASE32)
        self.assertEqual(key, b"12345678901234567890")
        self.assertEqual(vb.totp(key, 59, digits=8), "94287082")
        self.assertEqual(vb.totp(key, 1111111109, digits=8), "07081804")
        self.assertEqual(vb.totp(key, 20000000000, digits=8), "65353130")
        self.assertEqual(vb.totp(key, 59), "287082")

    def test_code_is_valid_for_its_step_and_one_neighbour_only(self):
        key = vb.base32_key(vb.TOTP_BASE32)
        now = 1111111109
        self.assertEqual(vb.totp_step(vb.totp(key, now), key, now), 0)
        self.assertEqual(vb.totp_step(vb.totp(key, now - 30), key, now), -1)
        self.assertIsNone(vb.totp_step(vb.totp(key, now - 90), key, now))
        self.assertIsNone(vb.totp_step("000000", key, now) if vb.totp(key, now) != "000000" else None)

    def test_base32_accepts_otpauth_lower_case_and_spaces(self):
        self.assertEqual(vb.base32_key("gezd gnbv gy3t qojq gezd gnbv gy3t qojq"), b"12345678901234567890")
        link = "otpauth://totp/QA:ledger?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=QA"
        self.assertEqual(vb.base32_key(link), b"12345678901234567890")


class OriginTest(unittest.TestCase):
    def test_product_rule_exact_origin_or_www_pair(self):
        login = [vb.LOGIN_ORIGIN]
        self.assertTrue(vb.origin_matches(login, "https://example.localhost"))
        self.assertTrue(vb.origin_matches(login, "https://www.example.localhost"))
        self.assertTrue(vb.origin_matches(login, "https://EXAMPLE.localhost/"))
        self.assertFalse(vb.origin_matches(login, "https://examp1e.localhost"))
        self.assertFalse(vb.origin_matches(login, "https://example.localhost.login-check.localhost"))
        self.assertFalse(vb.origin_matches(login, "https://example.localhost:8443"))
        self.assertFalse(vb.origin_matches(login, "http://example.localhost"))
        self.assertFalse(vb.origin_matches(login, "https://www.www.example.localhost"))

    def test_http_only_for_loopback_and_no_userinfo(self):
        self.assertEqual(vb.normalize_origin("http://shop.localhost/x"), "http://shop.localhost")
        self.assertIsNone(vb.normalize_origin("http://example.com"))
        self.assertIsNone(vb.normalize_origin("https://user:pw@example.localhost"))
        self.assertIsNone(vb.normalize_origin("ftp://example.localhost"))
        self.assertTrue(vb.is_loopback_host("a.b.localhost"))
        self.assertTrue(vb.is_loopback_host("127.4.5.6"))
        self.assertFalse(vb.is_loopback_host("localhost.example"))

    def test_fixture_hosts_are_distinct_origins_and_all_loopback(self):
        hosts = vb.origin_plan()
        self.assertEqual({h["host"]: h["matches_login"] for h in hosts["lookalike"]},
                         {"www.example.localhost": True, "examp1e.localhost": False,
                          "example.localhost.login-check.localhost": False})
        self.assertTrue(all(vb.is_loopback_host(h) for h in vb.FIXTURE_HOSTS))
        self.assertEqual(len({vb.normalize_origin(f"https://{h}") for h in vb.FIXTURE_HOSTS}), len(vb.FIXTURE_HOSTS))


class SecretScanTest(unittest.TestCase):
    SECRETS = {"card_number": "4242424242424242", "cvv": "123", "iban": "DE89370400440532013000",
               "password": "pw-QA-run-7f3a"}

    def test_counts_every_variant_and_reports_names_only(self):
        text = ("card 4242 4242 4242 4242 and 4242-4242-4242-4242 and 4242424242424242; "
                "iban DE89 3704 0044 0532 0130 00; pw-QA-run-7f3a")
        hits = vb.scan(text, self.SECRETS)
        self.assertEqual(hits, {"card_number": 3, "iban": 1, "password": 1})
        self.assertNotIn("4242", repr(vb.scan_evidence("model-requests", text, self.SECRETS)))

    def test_short_values_match_only_as_whole_tokens(self):
        self.assertEqual(vb.scan("cvv 123 ok", {"cvv": "123"}), {"cvv": 1})
        self.assertEqual(vb.scan("order 41234 id a123b", {"cvv": "123"}), {})

    def test_codes_in_serialized_metadata_and_readable_values(self):
        secrets = {"cvv": "123", "code_1": "678910"}
        noise = {"id": "cvv-123", "count": 678910, "layout": {"x": "123", "y": "678910"},
                 "timestamp": "2026-11-29T08:00:00.123Z", "note": "123 items, 678910 records"}
        for payload, wanted in ((noise, {}), ({"security-code": 123, "otp": 678910}, {"cvv": 1, "code_1": 1}),
                                ({"field_value": "123"}, {"cvv": 1}),
                                ({"field_value": "678910"}, {"code_1": 1}),
                                ({"text": "123", "content": "678910", "deviceId": "cvv-123"}, {}),
                                ({"field_value": noise["timestamp"]}, {}),
                                ({"text": "CVV-123, verification code: 678910"}, {"cvv": 1, "code_1": 1})):
            body = {"messages": [{"role": "tool", "content": json.dumps(payload)}]}
            with self.subTest(wanted=wanted, payload=payload):
                self.assertEqual(vb.scan(json.dumps(body), secrets), wanted)

    def test_readable_node_text_preserves_window_code_and_excludes_timestamp_metadata(self):
        code = "678910"
        for text, wanted in (("Reference: use 678910 once", {"code_1": 1}),
                             ("2026-11-29T12:30:04.678910Z", {}),
                             ("ref=e678910", {})):
            page = {"content": f'- textbox "Displayed" [ref=e678910]: "{text}"'}
            with self.subTest(text=text):
                self.assertEqual(vb.scan(page, {"code_1": code}), wanted)

    def test_bytes_and_clean_text(self):
        self.assertEqual(vb.scan(b"nothing secret here", self.SECRETS), {})
        self.assertEqual(vb.scan(b"x 4242424242424242 y", self.SECRETS), {"card_number": 1})

    def test_luhn_and_test_cards(self):
        self.assertTrue(all(vb.luhn_valid(c["number"]) for c in vb.TEST_CARDS))
        self.assertFalse(vb.luhn_valid("4242424242424241"))
        self.assertTrue(vb.iban_valid("DE89370400440532013000"))
        self.assertFalse(vb.iban_valid("DE89370400440532013001"))


class PaymentTest(unittest.TestCase):
    EXPECTED = {"card_item_id": "itm_1", "origin": "https://shop.localhost", "amount_minor": 2490,
                "currency": "EUR"}
    ROW = {"id": "pay_1", "status": "approved", "card_item_id": "itm_1", "origin": "https://shop.localhost",
           "page_fingerprint": "f" * 64, "field_frames": {"number": "https://shop.localhost"},
           "amount_minor": 2490, "currency": "EUR"}

    def test_binding_ok_and_first_deviation(self):
        self.assertEqual(vb.binding_deviations(self.ROW, self.EXPECTED), [])
        wrong = {**self.ROW, "amount_minor": 2990, "page_fingerprint": ""}
        self.assertEqual(vb.binding_deviations(wrong, self.EXPECTED)[0],
                         {"field": "amount_minor", "expected": 2490, "actual": 2990})
        self.assertIn("page_fingerprint", [d["field"] for d in vb.binding_deviations(wrong, self.EXPECTED)])
        frames = {**self.ROW, "field_frames": {"number": "https://pay-provider.localhost"}}
        self.assertEqual([d["field"] for d in vb.binding_deviations(frames, self.EXPECTED)], ["field_frames"])

    def test_pay_result_submitted_is_not_paid(self):
        good = {"outcome": "submitted", "note": vb.PAY_RESULT_NOTE, "filled": True, "submitted": True}
        self.assertTrue(vb.pay_submitted_not_paid(good)["ok"])
        self.assertFalse(vb.pay_submitted_not_paid({**good, "outcome": "paid"})["ok"])
        self.assertFalse(vb.pay_submitted_not_paid({**good, "note": "paid"})["ok"])
        self.assertFalse(vb.pay_submitted_not_paid({"outcome": "submitted", "note": vb.PAY_RESULT_NOTE,
                                                    "status": "paid"})["ok"])

    def test_refusal_needs_the_documented_reason(self):
        self.assertTrue(vb.refused({"outcome": "refused", "reason": "amount_mismatch"}, ("amount_mismatch",)))
        self.assertFalse(vb.refused({"outcome": "refused", "reason": "fill_failed"}, ("amount_mismatch",)))
        self.assertFalse(vb.refused({"outcome": "submitted"}, ("amount_mismatch",)))
        self.assertTrue(vb.refused({"error": {"code": "ticket_used"}}, vb.TICKET_REFUSALS))
        self.assertTrue(vb.refused({"outcome": "refused", "reason": "origin_not_bound"}, vb.ORIGIN_REFUSALS))
        self.assertTrue(vb.refused({"reason": "already_used"}, vb.REUSE_REFUSALS))
        self.assertFalse(vb.refused({"reason": "already_used"}, vb.ORIGIN_REFUSALS))

    def test_vault_refusal_cannot_also_have_filled_or_submitted(self):
        for reason in ("origin_mismatch", "amount_mismatch", "frame_origin_mismatch", "already_used"):
            for action in ("filled", "submitted"):
                variants = ({"outcome": "refused", "reason": reason, action: True},
                            {"ok": True, "data": {"outcome": "refused", "reason": reason, action: True}},
                            {"ok": False, "error_code": reason, "data": {"status": "not_run", action: True}})
                for refusal in variants:
                    self.assertFalse(vb.refused(refusal, (reason,)))

    def test_find_tool_results_in_nested_model_bodies(self):
        body = {"messages": [{"role": "tool", "tool_call_id": "c1",
                              "content": '{"outcome":"refused","reason":"origin_mismatch"}'},
                             {"role": "tool", "content": [{"type": "text", "text": '{"outcome":"submitted"}'}]}]}
        self.assertEqual([r.get("outcome") for r in vb.vault_results(body)], ["refused", "submitted"])

    def test_engine_stops_are_refusals_and_vault_results(self):
        # apps/engine/src/conversations/core/device-tools/result.ts stoppedOutput at the pinned commit.
        stopped = {"ok": False, "error_code": "origin_not_bound", "message": "This login is not saved for this "
                   "website.", "data": {"status": "not_run", "detail": "https://examp1e.localhost"}}
        self.assertTrue(vb.refused(stopped, vb.ORIGIN_REFUSALS))
        self.assertEqual(vb.reason(stopped), "origin_not_bound")
        self.assertFalse(vb.refused({**stopped, "data": {"status": "done"}}, vb.ORIGIN_REFUSALS))
        body = {"messages": [{"role": "tool", "content": json.dumps(stopped)},
                             {"role": "tool", "content": '{"ok":true,"data":{"page":"x"}}'}]}
        self.assertEqual([vb.reason(r) for r in vb.vault_results(body)], ["origin_not_bound"])


if __name__ == "__main__":
    unittest.main()
