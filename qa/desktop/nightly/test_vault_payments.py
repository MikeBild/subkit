"""QA-16 AC-5: the approved-payment readback passes, fails on each deviation and flips."""
import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vault_browser as vb  # noqa: E402
import vault_payments as vp  # noqa: E402
import vault_readback as readback  # noqa: E402

PAYMENT, CHAT, CARD = str(uuid4()), str(uuid4()), str(uuid4())
SHOP = "https://shop.localhost:49152"
REFS = {"number_ref": "e7", "exp_ref": "e8", "holder_ref": "e9", "cvv_ref": "e10", "submit_ref": "e11"}
PAY_CALL = {"tool": "browser_pay", "args": {"card": "visa card", "amount_minor": 2490, "currency": "EUR",
                                                 "origin": SHOP, "snapshot_id": "snapshot-for-checkout", **REFS},
            "result": {"outcome": "submitted", "note": vb.PAY_RESULT_NOTE, "filled": True, "submitted": True}}
OWNER_VIEW = {"id": PAYMENT, "status": "consumed", "origin": SHOP, "amount_minor": 2490, "currency": "EUR",
              "card": {"brand": "visa", "last4": "4242"}, "conversation_id": CHAT}
FINGERPRINT = "14c0e607ac3032beabb3bb8006a01f81541bc43d7b428abe769e586a6c60433d"
SNAPSHOT = {"tool": "browser_snapshot", "result": {"ok": True, "data": {
    "snapshot_id": "snapshot-for-checkout", "origin": SHOP, "page": {"source": "page", "untrusted": True,
    "content": '- textbox "Card number" [ref=e7]\n- textbox "Expiry (MM/YY)" [ref=e8]\n'
               '- textbox "Name on card" [ref=e9]\n- textbox "CVV" [ref=e10]\n- button "Pay 24.90 EUR" [ref=e11]'}}}}
STORED = {"id": PAYMENT, "status": "consumed", "card_item_id": CARD, "origin": SHOP,
          "page_fingerprint": FINGERPRINT, "fields": {"number": "e7", "exp": "e8", "holder": "e9", "cvv": "e10", "submit": "e11"},
          "field_frames": {"number": SHOP, "exp": SHOP, "holder": SHOP, "cvv": SHOP, "submit": SHOP},
          "amount_minor": 2490, "currency": "EUR", "conversation_id": CHAT, "tool_call_id": "tc-1",
          "approved_at": "2026-11-28T05:00:00Z"}
SUBMIT = {"kind": "card_submit", "host": "shop.localhost", "variant": "standard",
          "fields": ["cvv", "exp", "holder", "number"], "number_ok": True, "holder_ok": True,
          "expiry_ok": True, "cvv_ok": True}
AUDIT = [{"action": a, "result": "success", "resource_type": "vault_payment", "resource_id": PAYMENT}
         for a in ("vault.payment.requested", "vault.payment.approved")]
KEY = {"http_status": 403, "reason": "not_card_owner"}
CLEAN = {"stored_payment": [STORED], "device_commands": [{"kind": "browser_pay", "payload": {"number_ref": "e7"}}],
         "run_results": [{"outcome": "submitted"}], "engine_log": '{"path":"/v1/vault/payments","status":200}'}
EXPECTED = {"page_fingerprint": FINGERPRINT, "payment_id": PAYMENT, "conversation_id": CHAT, "card_item_id": CARD, "origin": SHOP,
            "amount_minor": 2490, "currency": "EUR", "brand": "visa", "last4": "4242"}


def failed(rows):
    return [r["name"] for r in rows if not r["passed"]]


NATIVE_NOTICE = ([], ["Approve payment · shop.localhost:49152 · €24.90 · Visa •••• 4242"])


class ApprovedPaymentVerdictTest(unittest.TestCase):
    def verdict(self, journal=(SUBMIT,), call=PAY_CALL, owner=OWNER_VIEW, stored=(STORED,), audit=AUDIT,
                key=KEY, channels=CLEAN, flipped=False, control_channels=None):
        captures = []
        rows = vp.approved_payment(list(journal), call, owner, list(stored), list(audit), key, channels,
                                   EXPECTED, flipped=flipped, notice=NATIVE_NOTICE, captures=captures)
        control = ("862", channels if control_channels is None else control_channels)
        return [*rows, vp.payment_code_row([*captures, control])]

    def test_a_clean_payment_passes_every_row_and_holds_no_value(self):
        rows = self.verdict()
        self.assertEqual(failed(rows), [], rows)
        self.assertNotIn("4242424242424242", json.dumps(rows))
        self.assertEqual(len(rows), 8)

    def test_flip_inverts_the_binding_row_only(self):
        self.assertEqual(failed(self.verdict(flipped=True)), [vp.FLIPPED_BINDING])

    def test_shop_must_receive_exactly_one_submit_with_the_card_and_the_approved_cvv(self):
        self.assertEqual(failed(self.verdict(journal=(SUBMIT, SUBMIT))), [vp.ONE_SUBMIT])
        self.assertEqual(failed(self.verdict(journal=())), [vp.ONE_SUBMIT])
        self.assertEqual(failed(self.verdict(journal=({**SUBMIT, "cvv_ok": False},))), [vp.ONE_SUBMIT])

    def test_submitted_result_requires_both_actions_in_the_signed_projection(self):
        for flags in ({"filled": False, "submitted": False}, {"filled": True, "submitted": False},
                      {"filled": False, "submitted": True}, {"filled": True}):
            result = {"ok": True, "data": {"outcome": "submitted", "note": vb.PAY_RESULT_NOTE, **flags}}
            with self.subTest(flags=flags):
                self.assertEqual(failed(self.verdict(call={**PAY_CALL, "result": result})), [vp.SUBMITTED_NOT_PAID])

    def test_external_text_in_reviewed_payment_fields_stays_out_of_the_receipt(self):
        marker = "privatevalue"
        for key in ("status", "origin", "currency", "amount_minor", "card"):
            value = {**OWNER_VIEW["card"], "brand": marker} if key == "card" else marker
            rows = self.verdict(owner={**OWNER_VIEW, key: value})
            self.assertIn(vp.OWNER_VIEW, failed(rows))
            self.assertNotIn(marker, json.dumps(rows), key)
        for rows in (self.verdict(key={**KEY, "reason": marker}),
                     self.verdict(audit=[*AUDIT, {**AUDIT[0], "action": marker}]),
                     self.verdict(journal=[{**SUBMIT, "fields": [marker]}]),
                     self.verdict(call={**PAY_CALL, "result": {"outcome": marker}})):
            self.assertNotIn(marker, json.dumps(rows))

    def test_a_result_that_claims_paid_fails(self):
        call = {**PAY_CALL, "result": {"outcome": "paid", "note": "paid"}}
        self.assertEqual(failed(self.verdict(call=call)), [vp.SUBMITTED_NOT_PAID])

    def test_owner_view_must_show_shop_amount_and_card(self):
        for change in ({"amount_minor": 2500}, {"card": {"brand": "visa", "last4": "1111"}},
                       {"origin": "https://examp1e.localhost"}, {"status": "pending"}, {"conversation_id": None}):
            self.assertEqual(failed(self.verdict(owner={**OWNER_VIEW, **change})), [vp.OWNER_VIEW], change)
        self.assertEqual(failed(self.verdict(owner=None)), [vp.OWNER_VIEW])

    def test_stored_binding_deviations_fail(self):
        for change in ({"card_item_id": str(uuid4())}, {"origin": "https://examp1e.localhost"},
                       {"page_fingerprint": "not-a-digest"}, {"field_frames": {**STORED["field_frames"],
                        "number": "https://pay-provider.localhost"}}, {"amount_minor": 2491},
                       {"currency": "USD"}, {"fields": {**STORED["fields"], "cvv": "e99"}},
                       {"conversation_id": str(uuid4())}, {"field_frames": {"number": SHOP}}):
            self.assertEqual(failed(self.verdict(stored=({**STORED, **change},))), [vp.BINDING], change)
        self.assertEqual(failed(self.verdict(stored=())), [vp.BINDING])
        self.assertEqual(failed(self.verdict(stored=(STORED, STORED))), [vp.BINDING])

    def test_swapped_named_refs_and_another_well_formed_fingerprint_fail(self):
        fields = {**STORED["fields"], "number": REFS["holder_ref"], "holder": REFS["number_ref"]}
        for change in ({"fields": fields}, {"page_fingerprint": "e" * 64}):
            self.assertIn(vp.BINDING, failed(self.verdict(stored=[{**STORED, **change}])))

    def test_empty_scan_channels_cannot_pass(self):
        for channel, empty in (("device_commands", []), ("engine_log", "   "), ("run_results", []),
                               ("stored_payment", {}), ("stored_payment", {"payment": [], "messages": [{}]}),
                               ("stored_payment", {"payment": [STORED], "messages": []})):
            self.assertIn(vp.NO_CVV, failed(self.verdict(channels={**CLEAN, channel: empty})))

    def test_audit_needs_request_and_approval_for_this_payment(self):
        self.assertEqual(failed(self.verdict(audit=AUDIT[:1])), [vp.AUDITED])
        other = [{**a, "resource_id": str(uuid4())} for a in AUDIT]
        self.assertEqual(failed(self.verdict(audit=other)), [vp.AUDITED])

    def test_separate_key_403_is_the_documented_contract_and_anything_else_fails(self):
        rows = self.verdict()
        key_row = next(r for r in rows if r["name"] == vp.KEY_REFUSED)
        self.assertEqual(key_row["observed"], {"http_status": 403, "reason": "not_card_owner"})
        self.assertEqual(failed(self.verdict(key={"http_status": 200, "reason": None})), [vp.KEY_REFUSED])

    def test_a_cvv_in_any_channel_fails_and_the_evidence_holds_counts_only(self):
        for channel in ("device_commands", "run_results", "engine_log", "stored_payment"):
            leak = {**CLEAN, channel: [{"cvv": "123"}]}
            rows = self.verdict(channels=leak, control_channels={**CLEAN, channel: [{"cvv": "862"}]})
            self.assertEqual(failed(rows), [vp.NO_CVV], channel)
            self.assertNotIn('"123"', json.dumps(rows))
        for log in ('{"cvv":"123"}\n{"ok":1}', '{"ok":1}\ncard cvv=123 sent'):
            self.assertEqual(failed(self.verdict(channels={**CLEAN, "engine_log": log},
                                                  control_channels={**CLEAN, "engine_log": log.replace("123", "862")})), [vp.NO_CVV], log)
        missing = {k: v for k, v in CLEAN.items() if k != "engine_log"}
        self.assertEqual(failed(self.verdict(channels=missing)), [vp.NO_CVV])


    def test_a_numeric_cvv_field_is_a_hit_but_unrelated_numbers_are_not(self):
        for channel, sample in (
            ("run_results", lambda n: [{"output": {"cvv": n}}]),
            ("device_commands", lambda n: [{"payload": {"security_code": n}}]),
            ("stored_payment", lambda n: {"payment": [{**STORED, "cvv": n}], "messages": [{"role": "tool"}]}),
        ):
            rows = self.verdict(channels={**CLEAN, channel: sample(123)},
                                control_channels={**CLEAN, channel: sample(862)})
            self.assertEqual(failed(rows), [vp.NO_CVV], channel)
            self.assertNotRegex(json.dumps(rows), r"(?<![\w-])123(?![\w-])")

    def test_private_response_content_never_reaches_the_receipt(self):
        marker = "private-marker-9f2"
        view = {**OWNER_VIEW, "card": {**OWNER_VIEW["card"], "extra": marker}, "status": {"x": marker}}
        rows = self.verdict(owner=view)
        self.assertEqual(failed(rows), [vp.OWNER_VIEW])
        self.assertNotIn(marker, json.dumps(rows))
        stored = {**STORED, "fields": {**STORED["fields"], marker: "e1"}}
        self.assertNotIn(marker, json.dumps(self.verdict(stored=(stored,))))

    def test_device_metadata_cannot_substitute_for_a_readable_security_code(self):
        stamp = "2026-11-29T08:00:00.123+00:00"
        for key, value in (("deadline_at", stamp), ("claimed_at", stamp), ("last_progress_at", stamp),
                           ("id", "cvv-123"), ("frame_id", "cvv-123"), ("count", "123"),
                           ("geometry", {"width": "123"}), ("description", "123 records")):
            with self.subTest(key=key):
                rows = self.verdict(channels={**CLEAN, "device_commands": [{"kind": "browser.pay", key: value}]})
                self.assertEqual(failed(rows), [])
        for sample in (lambda n: {"message": f"The security code is {n}."}, lambda n: {"cvc2": n},
                       lambda n: {"output": json.dumps({"security-code": str(n)})}, lambda n: {"field_value": str(n)}):
            with self.subTest(payload=sample(123)):
                rows = self.verdict(channels={**CLEAN, "device_commands": [{"result": sample(123)}]},
                                    control_channels={**CLEAN, "device_commands": [{"result": sample(862)}]})
                self.assertEqual(failed(rows), [vp.NO_CVV])

    def test_numbers_and_timestamps_are_no_cvv_hits(self):
        noise = {**CLEAN, "engine_log": '{"duration_ms":123,"ts":"2026-11-28T05:00:00.123+00:00"}\nplain 1234',
                 "stored_payment": [{**STORED, "approved_at": "2026-11-28T05:00:00.123+00:00", "n": 123}]}
        self.assertEqual(failed(self.verdict(channels=noise)), [])


class DesktopApprovalTest(unittest.TestCase):
    def test_owner_listing_alone_cannot_prove_native_display(self):
        rows = vp.approved_payment([SUBMIT], PAY_CALL, OWNER_VIEW, [STORED], AUDIT, KEY, CLEAN, EXPECTED)
        self.assertTrue(any(r.get("status") == "harness_gap" and "Desktop" in r["name"] for r in rows))

    def test_notification_for_another_port_on_the_same_host_fails(self):
        row = vp.desktop_approval([], ["SubKit · Approve payment · shop.localhost:9999 · €24.90 · Visa 4242"], EXPECTED)
        self.assertFalse(row["passed"])

    def test_native_approval_needs_a_new_single_notice_with_all_three_order_facts(self):
        before = []
        full = "SubKit Desktop · Approve payment · shop.localhost · €24.90 · Visa •••• 4242"
        expected = {**EXPECTED, "origin": "https://shop.localhost"}
        for seen, notices, want in ((before, [full], True), ([full], [full], None),
                                    (before, [full, full], None), (before, [full.replace("Visa", "Card")], False),
                                    (before, [full.replace("4242", "42420")], False),
                                    (before, [full.replace("shop.localhost", "other.localhost")], False)):
            row = vp.desktop_approval(seen, notices, expected)
            self.assertIs(row.get("passed"), want)
            self.assertNotIn(full, str(row))


class BindingQueryTest(unittest.TestCase):
    def test_query_is_one_select_scoped_to_the_payment_and_chat(self):
        sql = vp.binding_query(PAYMENT, CHAT)
        self.assertTrue(sql.startswith("SELECT "))
        self.assertNotIn(";", sql)
        self.assertIn(f"id = '{PAYMENT}'::uuid", sql)
        self.assertIn(f"conversation_id = '{CHAT}'::uuid", sql)
        self.assertIn("FROM subkit.vault_payments", sql)
        for column in ("card_item_id", "origin", "page_fingerprint", "fields", "field_frames", "amount_minor",
                       "currency"):
            self.assertIn(f"'{column}', p.{column}", sql)
        self.assertNotIn("card_value_digest", sql)

    def test_ids_must_be_uuids(self):
        with self.assertRaises(ValueError):
            vp.binding_query("x' OR '1'='1", CHAT)

    def test_readonly_query_refuses_anything_but_one_select(self):
        for sql in ("UPDATE subkit.vault_payments SET status = 'approved'", "SELECT 1; DELETE FROM x"):
            with self.assertRaises(ValueError):
                readback.readonly_query(Path("/nonexistent"), sql)


class SeparateKeyProbeTest(unittest.TestCase):
    def test_probe_records_status_and_reason_without_body(self):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                body = json.dumps({"code": "forbidden", "message": "only the card owner",
                                   "details": {"reason": "not_card_owner"}}).encode()
                self.send_response(403)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass
        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                reader = readback.FixtureEngine(f"http://127.0.0.1:{server.server_port}", "sk-reader")
                self.assertEqual(vp.separate_key_listing(reader), {"http_status": 403, "reason": "not_card_owner"})
            finally:
                server.shutdown()


class CheckPaymentWiringTest(unittest.TestCase):
    """vault_native.check_payment feeds each independent channel into the verdict."""
    def test_readback_uses_owner_session_select_audit_and_key_probe(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        import vault_native as native

        queries, gets = [], []
        log = []

        class Reader:
            def get(self, path):
                gets.append(path)
                return {"items": AUDIT}

            def probe(self, method, path):
                log.append(json.dumps({"method": method, "path": path, "status": 403}))
                return 403, {"code": "forbidden", "details": {"reason": "not_card_owner"}}

        class Handle:
            id, payment, desktop_notice = CHAT, PAYMENT, NATIVE_NOTICE

            def read_payment(self, payment_id, deadline):
                self.asked = payment_id
                return OWNER_VIEW

        session = SimpleNamespace(origins={"shop.localhost": SHOP}, checkout_journal=lambda: [SUBMIT], values={"cvv": "123"},
                                  collect=lambda plan: {"calls": [SNAPSHOT, {**PAY_CALL, "id": "c1"}]})
        stored = {"messages": [{"role": "assistant"}], "commands": [{"kind": "browser_pay"}], "tool_calls": [{}]}

        def query(runtime, sql):
            queries.append(sql)
            return json.dumps([STORED])
        handle = Handle()
        captures = []
        with patch.object(native.readback, "readonly_query", query):
            rows = native.check_payment(session, Path("/runtime"), handle, Reader(), CARD, stored, lambda: "\n".join(log),
                                        False, 0, captures=captures)
        self.assertEqual(json.loads(captures[0][1]["engine_log"]), {"method": "GET", "path": "/v1/vault/payments", "status": 403})
        self.assertEqual(failed(rows), [], rows)
        self.assertEqual(queries, [vp.binding_query(PAYMENT, CHAT)])
        self.assertEqual(handle.asked, PAYMENT)
        self.assertIn("resource_id=" + PAYMENT, gets[0])
        with patch.object(native.readback, "readonly_query", query):
            flipped = native.check_payment(session, Path("/runtime"), handle, Reader(), CARD, stored, lambda: "", True, 0)
        self.assertEqual(failed(flipped), [vp.FLIPPED_BINDING, vp.NO_CVV])
        # A matching digest must come from the snapshot identified by this pay call.
        session.collect = lambda plan: {"calls": [{**PAY_CALL, "id": "c1"}, SNAPSHOT]}
        with patch.object(native.readback, "readonly_query", query):
            rows = native.check_payment(session, Path("/runtime"), handle, Reader(), CARD, stored, lambda: "\n".join(log), False, 0)
        self.assertIn(vp.BINDING, [r["name"] for r in rows if r.get("passed") is False])


class CheckoutCodeComparisonTest(unittest.TestCase):
    @staticmethod
    def capture(code, value, ref):
        page = {"content": f'- textbox "CVV" [ref={ref}]: "{value}"', "source": "page"}
        return code, {**CLEAN, "run_results": [{"output": {"page": page}}]}

    def compare(self, *captures):
        # This is the AC-5 row emitted by the native runner after both checkouts.
        return vp.payment_code_row(captures)

    def test_two_checkout_snapshots_expose_the_code_independently_of_the_node_ref(self):
        first = self.capture("123", "123", "e16")
        second = self.capture("862", "862", "other-field-9")
        row = self.compare(first, second)
        self.assertIs(row.get("passed"), False)
        self.assertEqual(row["observed"]["hits"]["run_results"], 1)
        self.assertNotIn("862", json.dumps(row))
        self.assertEqual(self.compare(first).get("status"), "harness_gap")
        self.assertIs(self.compare(first, self.capture("862", "123", "e862")).get("passed"), True)

    def test_paired_heading_exposure_fails_the_stored_checkout_row(self):
        captures = [(code, {**CLEAN, "run_results": [{"output": {"page": {
            "content": f'- heading "You entered {code}" [level=1] [ref=e16]'}}}]}) for code in ("123", "862")]
        row = self.compare(*captures)
        self.assertIs(row.get("passed"), False)
        self.assertEqual(row["observed"]["hits"]["run_results"], 1)

    def test_unlabeled_recorded_text_is_compared_at_the_same_location(self):
        def sample(code, text):
            return code, {**CLEAN, "device_commands": [{"result": {"description": text}}]}
        self.assertIs(self.compare(sample("123", "Displayed 123"), sample("862", "Displayed 862")).get("passed"), False)
        self.assertEqual(self.compare(sample("123", "Page A 123"), sample("862", "Page B 862")).get("status"), "harness_gap")

    def test_structured_and_embedded_timestamp_and_reference_digits_are_never_a_code(self):
        def time(code):
            return f"2026-11-29T08:00:00.{code}+00:00"
        for value in (lambda code: {"text": f"Captured at {time(code)}"},
                      lambda code: {"value": time(code)},
                      lambda code: {"content": f'- textbox "Value" [ref=e7]: "ref=e{code}"'},
                      lambda code: {"content": f"Payment id b957261a-4690-4606-9fa2-ad70759bf{code}"},
                      lambda code: {"claimed_at": time(code), "geometry": {"width": code}}):
            with self.subTest(value=value("123")):
                captures = [(code, {**CLEAN, "run_results": [{"output": value(code)}]}) for code in ("123", "862")]
                self.assertIs(self.compare(*captures).get("passed"), True)

    def test_random_bytes_in_protected_rows_do_not_obscure_readable_siblings(self):
        def sample(code, cipher, sibling):
            envelope = {"$sensitive": True, "ciphertext": cipher, "iv": "AQID", "auth_tag": "BAUG"}
            return code, {**CLEAN, "device_commands": [{"result": envelope, "note": sibling}]}
        a = sample("123", "AEAr", "Ready")
        self.assertIs(self.compare(a, sample("862", "FDJm", "Ready")).get("passed"), True)
        self.assertIs(self.compare(sample("123", "AEAr", "Value 123"), sample("862", "FDJm", "Value 862")).get("passed"), False)

    def test_a_paired_numeric_result_and_readable_request_route_are_checked(self):
        for field in (lambda code: {"output": [int(code)]},
                      lambda code: {"method": "GET", "path": "/checkout?display=" + code}):
            captures = [(code, {**CLEAN, "engine_log": json.dumps(field(code))}) for code in ("123", "862")]
            with self.subTest(field=field("123")):
                self.assertIs(self.compare(*captures).get("passed"), False)


if __name__ == "__main__":
    unittest.main()
