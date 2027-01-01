"""The normal nightly selector must reach real, origin-isolated sign-in journeys."""
import hashlib
import io
import json
import os
from contextlib import redirect_stdout
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import journeys
import run
import vault_browser as vb
import vault_native
import vault_session as vs


class VaultNativeTest(unittest.TestCase):
    def test_native_signin_cases_reach_a_paired_device_and_a_readback(self):
        cases = {case for case, criterion in vb.CASES.items() if criterion in ("AC-1", "AC-2")}
        catalog = journeys.by_id()
        self.assertEqual(set(run.select(list(catalog), None, list(cases))), cases)
        for case in cases:
            self.assertTrue(catalog[case].signin_fixture)
            self.assertTrue(catalog[case].check)
            self.assertTrue(catalog[case].continuation)

    def test_older_effective_desktop_pin_keeps_the_gate_closed(self):
        gate = vb.desktop_gate({"tag": "v14.0.0", "desktop": False, "surfaces": {
            "desktop": {"tag": "v13.3.0", "commit": "older"}}})
        self.assertEqual(gate["desktop"], "v13.3.0")
        self.assertEqual(gate["state"], "blocked")
        self.assertEqual(vb.desktop_gate({"desktop": False, "surfaces": {
            "desktop": {"tag": "v13.4.0"}}})["state"], "open")

    def test_session_receipt_identifies_its_fixture_and_scans_example_iban(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with vs.VaultSession(root / "out", root / "private", vs.run_secrets()) as session:
                session.record.write_text(json.dumps({"body": {"text": "DE89 3704 0044 0532 0130 00"}}))
                rows = session.write_evidence()
            self.assertEqual(rows[0]["hits"].get("iban"), 1)
            self.assertEqual(rows[0]["source"], "recording_model_fixture")
            self.assertEqual(rows[1]["source"], "website_fixture")
            self.assertNotIn("DE89", (root / "out" / vs.SCAN).read_text())


class PassiveTicketTest(unittest.TestCase):
    def observation(self, statuses=(200,), add_other=False, missing_bounds=False, substitute_call=False, overlap=False, page=None, extract=None):
        import vault_verdicts as vv
        chat = "d0147a5f-158c-455e-b2e2-ecb7da25634b"
        token = "71e52bf5-d3a9-4d1e-9671-e644ff725799"
        call_id = "8818735c-2150-447b-b2a8-08ad03e7a735"
        command_id = hashlib.sha256(json.dumps(["conversation", chat, call_id], separators=(",", ":")).encode()).hexdigest()
        command = {"id": command_id, "conversation_id": chat, "kind": "browser.sign_in", "state": "done",
                   "args": {"$sensitive": True, "ciphertext": "AQID", "iv": "BAUG", "auth_tag": "BwgJ"}}
        detail = {"conversation": {"id": chat}, "tool_calls": [
            {"tool": "browser_sign_in", "id": call_id, "output": {"outcome": "submitted", "submitted": True, "filled": True}}]}
        raw = [json.dumps({"action": "request.completed", "method": "POST", "status": s,
                           "ts": "2023-11-14T22:13:20.000Z", "path": "/v1/device-runner/secret-tickets/"
                           + (token if not add_other else "other") + "/claim"}) for s in statuses]
        def lifecycle(identifier, verb):
            return json.dumps({"action": "request.completed", "method": "POST", "status": 200,
                               "ts": "2023-11-14T22:13:20.000Z",
                               "path": f"/v1/device-runner/commands/{identifier}/{verb}"})
        if not missing_bounds:
            raw = [lifecycle(command_id, "claim"), *raw, lifecycle(command_id, "result")]
        if overlap:
            raw.insert(0, lifecycle("a" * 64, "claim"))
            raw.append(lifecycle("a" * 64, "result"))
        if substitute_call:
            detail["tool_calls"][0]["id"] = "d3365af0-af5e-4bf5-968f-e65d45bd4d73"
        if page is not None:
            detail["tool_calls"][0]["output"]["page"] = {"source": "page", "content": page}
        if extract:
            detail["tool_calls"].append({"tool": "browser_extract", "output": {
                "page": {"source": "page", "untrusted": True, "content": extract}}})
        return vv.passive_ticket([command], detail, "\n".join(raw), chat, {"username": "qa-user", "totp_seed": vb.TOTP_BASE32},
                                 (1700000000, 1700000005))

    def test_stored_snapshot_code_fails_its_own_channel_despite_ticket_gaps(self):
        code = vb.totp(vb.base32_key(vb.TOTP_BASE32), 1700000000)
        for page in (f'- textbox "One-time code" [ref=e13]: "{code}"',
                     f'- heading "You entered {code}" [level=1] [ref=e13]',
                     f'- link "Invoice" [ref=e13]:\n  - /url: /invoice.pdf?receipt={code}'):
            rows = self.observation(page=page)
            failures = [r for r in rows if r.get("passed") is False]
            self.assertEqual([r["observed"]["source"] for r in failures], ["run_results"])
            self.assertEqual(sum(r.get("status") == "harness_gap" for r in rows), 2)

    def test_extracted_code_fails_the_stored_channel_alongside_both_ticket_gaps(self):
        code = vb.totp(vb.base32_key(vb.TOTP_BASE32), 1700000000)
        rows = self.observation(extract=f"⟦untrusted:page⟧\nReceipt ?confirmation={code}\n⟦/untrusted⟧")
        self.assertEqual([r["observed"]["source"] for r in rows if r.get("passed") is False], ["run_results"])
        self.assertEqual(sum(r.get("status") == "harness_gap" for r in rows), 2)

    def test_a_single_matching_collection_leaves_both_unobserved_legs_as_gaps(self):
        rows = self.observation()
        self.assertTrue(all(row["passed"] for row in rows if "passed" in row))
        self.assertEqual(sum(row.get("status") == "harness_gap" for row in rows), 2)
        self.assertNotIn("71e52bf5", json.dumps(rows))
        self.assertNotIn("qa-user", json.dumps(rows))
        self.assertEqual(run.classify([{"status": "completed"}], rows, None, None)[0], "inconclusive")

    def test_duplicate_success_is_a_failure_even_with_an_unobserved_expiry(self):
        self.assertEqual(run.classify([{"status": "completed"}], self.observation((200, 200)), None, None)[0],
                         "failed")

    def test_duplicate_success_in_isolated_log_is_visible_even_without_command_bounds(self):
        rows = self.observation((200, 200), missing_bounds=True)
        self.assertTrue(any(r.get("passed") is False for r in rows))
        self.assertNotIn("71e52bf5", json.dumps(rows))

    def test_another_ticket_outside_this_command_cannot_change_its_observed_collection_count(self):
        from vault_trace import collection_observation
        command = "a" * 64
        first = "71e52bf5-d3a9-4d1e-9671-e644ff725799"
        second = "cafebabe-1234-4321-8765-0123456789ab"
        prefix = "/v1/device-runner/"
        paths = [f"secret-tickets/{first}/claim"] * 2 + [
            f"commands/{command}/claim", f"secret-tickets/{second}/claim", f"commands/{command}/result"]
        lines = [json.dumps({"action": "request.completed", "method": "POST", "status": 200,
                             "ts": "2023-11-14T22:13:20Z", "path": prefix + path}) for path in paths]
        self.assertEqual(collection_observation("\n".join(lines), (1700000000, 1700000005), command),
                         ([200], False))

    def test_only_a_success_between_the_matched_commands_can_confirm_collection(self):
        from vault_trace import collection_observation
        command = "b" * 64
        ticket = "/v1/device-runner/secret-tickets/71e52bf5-d3a9-4d1e-9671-e644ff725799/claim"
        path = "/v1/device-runner/commands/" + command
        lines = [json.dumps({"action": "request.completed", "method": "POST", "status": status,
                             "ts": "2023-11-14T22:13:20Z", "path": route})
                 for route, status in [(ticket, 200), (path + "/claim", 200), (ticket, 410), (path + "/result", 200)]]
        self.assertEqual(collection_observation("\n".join(lines), (1700000000, 1700000005), command),
                         ([410], False))

    def test_malformed_ticket_route_is_not_a_collection_observation(self):
        rows = self.observation(add_other=True)
        self.assertFalse(any(r["observed"].get("collections") == 1 for r in rows if "observed" in r))

    def test_missing_bounds_or_unrelated_call_keeps_the_scans_and_labels_all_unseen_legs(self):
        for options in ({"missing_bounds": True}, {"substitute_call": True}, {"overlap": True}):
            rows = self.observation(**options)
            self.assertEqual(len([r for r in rows if "passed" in r]), 3)
            self.assertEqual(len([r for r in rows if r.get("status") == "harness_gap"]), 3)
            self.assertEqual(run.classify([{"status": "completed"}], rows, None, None)[0], "inconclusive")


class PrivateReadsTest(unittest.TestCase):
    def test_receipt_omits_unrecognized_paths_and_values_from_the_query(self):
        import vault_native
        paths = ["/v1/vault/embedded-secret", "/v1/conversations?value=embedded-secret",
                 "/v1/device-runner/secret-tickets/embedded-secret/claim", "/v1/device-runner/embedded-secret"]
        log = "\n".join(json.dumps({"action": "request.completed", "method": "GET", "status": 200,
                                    "ts": "2026-11-28T00:00:00Z", "path": path}) for path in paths)
        receipt = vault_native.requests_in_window(log)
        self.assertEqual(len(receipt), 2)
        self.assertNotIn("embedded-secret", json.dumps(receipt))

    def test_passive_trace_preserves_command_bounds_and_duplicate_counts_without_handles(self):
        import vault_native
        command = "a" * 64
        ticket = "71e52bf5-d3a9-4d1e-9671-e644ff725799"
        base = "/v1/device-runner/"
        routes = [f"commands/{command}/claim", f"secret-tickets/{ticket}/claim",
                  f"secret-tickets/{ticket}/claim", f"commands/{command}/result"]
        rows = vault_native.requests_in_window("\n".join(json.dumps({
            "action": "request.completed", "method": "POST", "ts": "2026-11-28T00:00:00Z",
            "path": base + path, "status": 200}) for path in routes))
        self.assertEqual([r["path"] for r in rows], [base + routes[0], base + "secret-tickets/{id}/claim",
                                                   base + "secret-tickets/{id}/claim", base + routes[-1]])
        self.assertEqual([r["ticket_group"] for r in rows if "ticket_group" in r], [1, 1])
        self.assertNotIn(ticket, json.dumps(rows))

    def test_persisted_evidence_includes_tool_rows_and_message_bodies_for_only_the_chat(self):
        import vault_native
        from unittest.mock import patch
        chat = "b957261a-4690-4606-9fa2-ad70759bfde8"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / "bundled-server-oidc"
            config.mkdir()
            (root / "password").write_text("fixture-only")
            (config / "fixture-readback-context.json").write_text(json.dumps({"postgres": {
                "password_file": str(root / "password"), "database": "fixture", "user": "fixture",
                "libpq": "fixture", "port": 12345}}))
            with patch.object(vault_native.readback, "query_libpq", return_value=[[json.dumps({
                    "commands": [{}], "tool_calls": [{}], "messages": [{}]})]]) as read:
                data = vault_native.stored_conversation(root, chat)
            self.assertEqual(set(data), {"commands", "tool_calls", "messages"})
            query = read.call_args.args[2]
            for table in ("device_commands", "conversation_tool_calls", "conversation_messages"):
                self.assertIn("subkit." + table, query)
            self.assertEqual(query.count(chat), 3)
            self.assertIn("read_only=on", read.call_args.args[1]["options"])

    def test_shared_engine_diagnostics_cannot_export_ticket_handles_or_query_values(self):
        import os
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "engine.log"
            path.write_text(json.dumps({"action": "request.completed", "method": "POST", "status": 200,
                "path": "/v1/device-runner/secret-tickets/fixture-handle/claim?debug=private"}))
            with patch.dict(os.environ, {"QA_SIGNIN_ENGINE_LOG": str(path)}):
                summary = run.engine_requests_since(0)
            self.assertEqual(summary[0]["path"], "/v1/device-runner/secret-tickets/{id}/claim")

class LedgerEvidenceTest(unittest.TestCase):
    def test_fixture_output_cannot_fund_admission_or_a_product_finding(self):
        import ledger
        case = next(case for case, ac in vb.CASES.items() if ac == "AC-2")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "journeys" / case
            folder.mkdir(parents=True)
            (root / "release.json").write_text(json.dumps({"tag": "v13.4.0", "product_commit": "c" * 40}))
            (root / "harness-all.json").write_text(json.dumps({"qa_commit": "a" * 40, "files": {"x": "y"}}))
            for status in ("passed", "failed", "inconclusive"):
                result = {"id": case, "status": status, "source": "fixture", "assertions": [
                    {"name": "expiry", "status": "harness_gap", "reason": "no observed expiry"}]}
                (folder / "result.json").write_text(json.dumps(result))
                candidates, admission = ledger.desktop_documents(root, [result], {"run_url": "fixture"})
                self.assertFalse(candidates["candidates"])
                self.assertFalse(admission["journeys"][0]["evidence_ok"])
                self.assertIn("harness gap", admission["journeys"][0]["outcome_readback"])


if __name__ == "__main__":
    unittest.main()


class CertificateSetupTest(unittest.TestCase):
    HOSTED = {"QA_EXECUTION_HOST": "github-actions-journeys", "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "macOS"}
    LOCAL = {**HOSTED, "RUNNER_ENVIRONMENT": ""}

    def session(self, failures=(), environment=HOSTED, body=None, once=False):
        steps = []

        def command(args, **options):
            step = args[1] if args[0] == "mkcert" else args[-1]
            steps.append(step)
            if step in failures and not (once and steps.count(step) > 1):
                raise failures[step]
            return subprocess.CompletedProcess(args, 0, b"", b"")

        def opened(*_, **__):
            steps.append("session")
            return vault_native.nullcontext("session")

        log = io.StringIO()
        try:
            with tempfile.TemporaryDirectory() as directory, redirect_stdout(log), \
                    patch.dict(os.environ, environment), \
                    patch("vault_native.local_connectors.mkcert_binary", return_value="mkcert"), \
                    patch("vault_native.subprocess.run", side_effect=command), \
                    patch("vault_native.time.sleep"), \
                    patch("vault_native.vs.VaultSession", side_effect=opened):
                with vault_native.paired_session(Path(directory), Path(directory), None):
                    if body:
                        raise body
        finally:
            self.steps, self.log = steps, log.getvalue()

    def test_hosted_mac_renews_the_authorization_service_before_each_trust_change(self):
        self.session()
        self.assertEqual(self.steps, ["-cert-file", "authd", "-install", "session", "authd", "-uninstall"])

    def test_any_other_mac_keeps_its_trust_prompt(self):
        self.session(environment=self.LOCAL)
        self.assertEqual(self.steps, ["-cert-file", "-install", "session", "-uninstall"])

    def test_failing_install_is_reported_with_its_output_although_the_cleanup_fails_too(self):
        failures = {"-install": subprocess.CalledProcessError(1, "mkcert", b"", b"trust  denied\n"),
                    "-uninstall": subprocess.CalledProcessError(1, "mkcert", b"", b"not found")}
        with self.assertRaises(vault_native.CertificateSetupError) as raised:
            self.session(failures)
        self.assertEqual(str(raised.exception), "mkcert -install exited 1: trust denied")
        self.assertIn("mkcert -uninstall exited 1: not found", self.log)
        self.assertNotIn("session", self.steps)

    def test_timed_out_install_is_named_and_still_cleaned_up(self):
        with self.assertRaises(vault_native.CertificateSetupError) as raised:
            self.session({"-install": subprocess.TimeoutExpired("mkcert", 40, None, b"waiting for a password")})
        self.assertEqual(str(raised.exception), "mkcert -install timed out after 40 s: waiting for a password")
        self.assertEqual(self.steps[-2:], ["authd", "-uninstall"])
        self.assertEqual(self.steps.count("-install"), 2)

    def test_one_hanging_trust_change_is_tried_again_only_on_the_hosted_mac(self):
        hanging = {"-uninstall": subprocess.TimeoutExpired("mkcert", 40)}
        self.session(hanging, once=True)
        self.assertEqual(self.steps[-4:], ["authd", "-uninstall", "(authd|security)", "-uninstall"])
        self.assertIn("mkcert -uninstall timed out after 40 s", self.log)
        with self.assertRaises(vault_native.CertificateSetupError):
            self.session(hanging, environment=self.LOCAL, once=True)
        self.assertEqual(self.steps.count("-uninstall"), 1)

    def test_failing_cleanup_does_not_hide_a_journey_error_but_is_reported_alone(self):
        failures = {"-uninstall": subprocess.CalledProcessError(1, "mkcert", b"", b"not found")}
        with self.assertRaisesRegex(ValueError, "journey"):
            self.session(failures, body=ValueError("journey"))
        with self.assertRaisesRegex(vault_native.CertificateSetupError, "mkcert -uninstall exited 1: not found"):
            self.session(failures)


class ScriptStopTest(unittest.TestCase):
    def test_a_stop_names_the_step_and_only_a_plain_error_code(self):
        record = {"stop": "ref_not_found", "wanted": "browser_sign_in"}
        self.assertEqual(vault_native.script_stop(record, []),
                         "scripted model stopped: ref_not_found for browser_sign_in")
        call = {"tool": "browser_open", "result": {"ok": False, "error_code": "site_insecure"}}
        self.assertEqual(vault_native.script_stop(record, [call]),
                         "scripted model stopped: ref_not_found for browser_sign_in after browser_open (site_insecure)")
        call["result"] = {"error_code": "secret value 123"}
        self.assertNotIn("secret", vault_native.script_stop(record, [call]))


class HarnessHashTest(unittest.TestCase):
    def test_every_vault_module_is_in_the_committed_harness_hashes(self):
        here = Path(run.__file__).resolve().parent
        modules = {"qa/desktop/nightly/" + p.name for p in here.glob("vault_*")
                   if p.suffix in (".py", ".mjs") and not p.name.endswith(".test.mjs")}
        self.assertTrue(modules)
        self.assertEqual(modules - set(run.HARNESS_FILES), set())
