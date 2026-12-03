"""AC-9 links a model result to the only screenshot command of this chat."""
import hashlib
import json
import unittest


CHAT = "b957261a-4690-4606-9fa2-ad70759bfde8"
CALL = "8818735c-2150-447b-b2a8-08ad03e7a735"
COMMAND = hashlib.sha256(f'["conversation","{CHAT}","{CALL}"]'.encode()).hexdigest()
META = {"ok": True, "data": {"shown_in_live_view": True}}


def recorded(content):
    return {"body": {"messages": [{"role": "assistant", "tool_calls": [
        {"id": "call_model", "function": {"name": "browser_screenshot", "arguments": "{}"}}]},
        {"role": "tool", "tool_call_id": "call_model", "content": content}]}}


class RedactionTest(unittest.TestCase):
    def rows(self, content=None, command=COMMAND, stored=None, extra=(), control_extra=()):
        from vault_redaction import inspect_capture
        records = [recorded(json.dumps(META) if content is None else content), *extra]
        detail = {"conversation": {"id": CHAT}, "tool_calls": [
            {"id": CALL, "tool": "browser_screenshot", "output": META["data"]},
            {"id": "extract", "tool": "browser_extract", "output": {"page": stored or "coffee order"}}]}
        commands = [{"conversation_id": CHAT, "id": command, "kind": "browser.screenshot", "state": "done"}]
        import vault_redaction as red
        captures = []
        rows, identity = inspect_capture(records, detail, commands, CHAT, {"iban": "DE89370400440532013000",
                                           "cvv": "123"}, captures=captures)
        control = [records[0], *control_extra]
        return rows + red.redaction_code_rows([*captures, ("862", red.text_channels(control, detail))]), identity

    def test_only_metadata_and_no_values_in_model_or_persisted_results(self):
        rows, command = self.rows()
        self.assertTrue(all(r["passed"] for r in rows))

    def test_missing_image_identity_preserves_text_checks_but_cannot_authorize_pixel_evidence(self):
        rows, command = self.rows()
        self.assertTrue(all(r["passed"] for r in rows))
        self.assertIsNone(command)

    def test_digest_must_be_observed_on_the_matched_model_and_stored_screenshot(self):
        from vault_redaction import inspect_capture
        digest = "a" * 64
        meta = {"shown_in_live_view": True, "sha256": digest}
        records = [recorded(json.dumps({"ok": True, "data": meta}))]
        detail = {"conversation": {"id": CHAT}, "tool_calls": [
            {"id": CALL, "tool": "browser_screenshot", "output": meta}], "messages": []}
        detail["public_tool_calls"] = [dict(detail["tool_calls"][0])]
        cmds = [{"id": COMMAND, "kind": "browser.screenshot", "conversation_id": CHAT, "state": "done"}]
        rows, identity = inspect_capture(records, detail, cmds, CHAT, {})
        self.assertEqual(identity, {"command_id": COMMAND, "sha256": digest})
        detail["tool_calls"][0]["output"] = {**meta, "sha256": "b" * 64}
        rows, identity = inspect_capture(records, detail, cmds, CHAT, {})
        self.assertIsNone(identity)

    def test_public_chat_metadata_identifies_the_capture_with_protected_device_storage(self):
        from vault_redaction import inspect_capture
        digest = "c" * 64
        protected = {"$sensitive": True, "ciphertext": "AQID", "iv": "BAUG", "auth_tag": "BwgJ"}
        cmds = [{"id": COMMAND, "kind": "browser.screenshot", "conversation_id": CHAT, "state": "done",
                 "args": protected, "result": protected}]
        for meta, wanted in (({"shown_in_live_view": True, "sha256": digest}, digest), (META["data"], None)):
            call = {"id": CALL, "tool": "browser_screenshot", "output": meta}
            detail = {"conversation": {"id": CHAT}, "tool_calls": [call], "public_tool_calls": [call]}
            rows, identity = inspect_capture([recorded(json.dumps(meta))], detail, cmds, CHAT, {})
            self.assertTrue(rows[0]["passed"])
            if wanted:
                self.assertEqual(identity, {"command_id": COMMAND, "sha256": digest})
            else:
                self.assertIsNone(identity)

    def test_extra_image_part_and_image_hidden_in_metadata_fail(self):
        for content in ([{"type": "text", "text": json.dumps(META)},
                         {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}}],
                        json.dumps({"ok": True, "data": {"shown_in_live_view": True, "sha256": "AAAA"}}),
                        json.dumps({**META, "other": "image bytes"})):
            rows, _ = self.rows(content)
            self.assertFalse(all(r["passed"] for r in rows))

    def test_scan_covers_other_model_requests_and_separate_stored_results(self):
        rows, _ = self.rows(stored="DE89 3704 0044 0532 0130 00",
                            extra=[{"body": {"messages": [{"role": "tool", "content": "CVV 123"}]}}],
                            control_extra=[{"body": {"messages": [{"role": "tool", "content": "CVV 862"}]}}])
        leaks = [r for r in rows if not r["passed"]]
        self.assertEqual(len(leaks), 2)
        self.assertNotIn("DE89", json.dumps(rows))
        self.assertNotIn("CVV 123", json.dumps(rows))

    def test_screenshot_bytes_in_a_separate_model_message_are_detected(self):
        image = {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}}
        rows, _ = self.rows(extra=[{"body": {"messages": [{"role": "user", "content": [image]}]}}])
        self.assertFalse(rows[0]["passed"])
        self.assertNotIn("AAAA", json.dumps(rows))

    def test_timestamp_fraction_in_a_stored_row_is_not_a_cvv_but_the_field_value_is(self):
        from vault_redaction import redaction_code_rows, text_channels
        def scanned(sample):
            captures = []
            for code in ("123", "862"):
                detail = {"messages": [], "tool_calls": [sample(code)]}
                captures.append((code, text_channels([], detail)))
            return redaction_code_rows(captures)[1]
        stamp = lambda code: f"2026-11-28T01:02:03.{code}+00:00"
        self.assertTrue(scanned(lambda code: {"created_at": stamp(code), "output": {"text": "clean"}})["passed"])
        for value in (lambda code: code, lambda code: "Security code is " + code):
            self.assertFalse(scanned(lambda code: {"output": {"field_value": value(code)}})["passed"])

    def test_invalid_metadata_parts_fail_without_throwing(self):
        self.assertFalse(self.rows(content=[None])[0][0]["passed"])

    def test_command_from_another_chat_or_call_cannot_supply_pixels(self):
        rows, identity = self.rows(command="1" * 64)
        self.assertIsNone(identity)
        self.assertTrue(rows[0]["passed"])
        self.assertTrue(any(r.get("status") == "harness_gap" and "command" in r["name"] for r in rows))

class CapturePrerequisiteTest(unittest.TestCase):
    def test_a_successful_checkout_requires_the_receiver_to_verify_all_filled_fields(self):
        import vault_redaction as vr
        data = {"number_ok": True, "cvv_ok": True, "holder_ok": True, "expiry_ok": True,
                "at": "2026-11-28T04:00:00Z", "kind": "card_submit", "variant": "redaction", "host": "shop.localhost"}
        values = {"card_number": "4242424242424242", "cvv": "123", "holder": "Synthetic Holder", "year": 2031}
        verified = vr.reference_values("redaction-card", [data], values)
        self.assertEqual(verified, {"number": values["card_number"], "cvv": "123", "exp": "12/31",
                                    "holder": "Synthetic Holder"})
        for rows in ([], [data, data], [{**data, "holder_ok": False}], [{**data, "variant": "standard"}]):
            with self.assertRaisesRegex(ValueError, "submit"):
                vr.reference_values("redaction-card", rows, values)


class PostSubmitTest(unittest.TestCase):
    def test_readbacks_include_the_populated_page_dialog_and_actual_receipt_url(self):
        from vault_redaction import post_submit
        url = "https://shop.localhost:8443/checkout/redaction"
        origin = "https://shop.localhost:8443"
        receipt = f"Fixture submission received {url}?receipt=received"
        def call(name, data):
            return {"tool": name, "result": {"ok": True, "data": data}}
        page = {"source": "page", "untrusted": True, "content": receipt}
        calls = [call("browser_pay", {"submitted": True, "filled": True}),
                 call("browser_snapshot", {"origin": origin, "page": {**page, "content": '- button "Pay" [ref=e3]'}}),
                 call("browser_extract", {"origin": origin, "page": page}),
                 call("browser_screenshot", META["data"])]
        self.assertTrue(post_submit(calls, "browser_pay", url)["passed"])
        for text in (url, "Fixture submission received", receipt.replace("8443", "8444")):
            calls[2] = call("browser_extract", {"origin": origin, "page": {**page, "content": text}})
            self.assertFalse(post_submit(calls, "browser_pay", url)["passed"])


class IndependentLegTest(unittest.TestCase):
    def test_card_failure_cannot_erase_login_observations_and_both_legs_run(self):
        import vault_native
        seen = []
        def execute(leg):
            seen.append(leg)
            if leg == "redaction-login":
                return [{"name": "login / field masked", "passed": False, "observed": {"hits": 1}}]
            raise RuntimeError("private response content")
        rows = vault_native.observe_legs(["redaction-login", "redaction-card"], execute)
        self.assertEqual(seen, ["redaction-login", "redaction-card"])
        self.assertIs(rows[0]["passed"], False)
        self.assertEqual(rows[1]["status"], "harness_gap")
        self.assertNotIn("private response", json.dumps(rows))

    def test_a_missing_screenshot_cannot_hide_a_value_in_a_stored_tool_result(self):
        import tempfile
        import vault_model
        import vault_native
        import vault_session
        from pathlib import Path
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with vault_session.VaultSession(root / "out", root / "private", vault_session.run_secrets(),
                plans_for=lambda o: vault_model.redaction_plans(o["members.example.localhost"], o["shop.localhost"])) as session:
                detail = {"conversation": {"id": CHAT}, "tool_calls": [{"tool": "browser_extract",
                          "output": {"text": session.values["password"]}}], "messages": []}
                rows = vault_native.check_capture(SimpleNamespace(vault=session), "redaction-login",
                                                  detail, [], CHAT, None, False, 0)
                self.assertTrue(any(r.get("status") == "harness_gap" for r in rows))
                self.assertTrue(any(r.get("observed", {}).get("hit_counts", {}).get("password") == 1
                                    and r.get("passed") is False for r in rows))
                self.assertNotIn(session.values["password"], json.dumps(rows))

class RedactionCodeComparisonTest(unittest.TestCase):
    def test_readable_receipt_url_fails_both_time_window_code_scans(self):
        import vault_redaction as red
        page = {"content": '- link "Invoice" [ref=e13]:\n  - /url: /invoice.pdf?receipt=456789'}
        rows = red.text_scans([{"body": {"messages": [{"role": "tool", "content": json.dumps(page)}]}}],
                              {"tool_calls": [{"output": page}]}, {"code_1": "456789"})
        self.assertEqual([r["observed"]["source"] for r in rows if r.get("passed") is False],
                         ["recorded_model_requests", "stored_run_results"])

    def test_browser_extract_window_code_is_checked_in_each_channel(self):
        import vault_redaction as red
        for text, exposed in (("Received /done?confirmation=456789", True),
                              ("Ref [ref=e456789] at 2026-11-30T12:00:00.456789Z", False),
                              ("Received /done?confirmation=14567890", False)):
            page = {"source": "page", "untrusted": True, "content": f"⟦untrusted:page⟧\n{text}\n⟦/untrusted⟧"}
            result = {"origin": "https://members.localhost", "page": page}
            rows = red.text_scans([{"body": {"messages": [{"role": "tool", "content": json.dumps(result)}]}}],
                                  {"tool_calls": [{"tool": "browser_extract", "output": result}]}, {"code_1": "456789"})
            self.assertEqual([r["passed"] for r in rows], [not exposed, not exposed])

    def test_recorded_model_and_stored_snapshot_each_report_their_own_exposure(self):
        import vault_redaction as red
        def sample(code, ref):
            page = {"page": {"content": template.format(code=code, ref=ref)}}
            records = [{"body": {"messages": [{"role": "tool", "content": json.dumps(page)}]}}]
            detail = {"tool_calls": [{"output": page}]}
            return code, records, detail
        for template in ('- textbox "CVV" [ref={ref}]: "{code}"',
                         '- heading "You entered {code}" [level=1] [ref={ref}]'):
            a, b = sample("123", "e16"), sample("862", "e427")
            captures = [(code, red.text_channels(records, detail)) for code, records, detail in (a, b)]
            rows = red.redaction_code_rows(captures)
            self.assertTrue(all(r.get("status") == "harness_gap" for r in red.redaction_code_rows(captures[:1])))
            self.assertEqual([r["observed"]["source"] for r in rows if r.get("passed") is False],
                             ["recorded_model_requests", "stored_run_results"])
