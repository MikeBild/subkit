"""QA-16 part 6: final registration of the vault cases, the per-case nightly dispatch, the pin gate over
every case, the asserting source of each receipt and which receipts may reach a reservation or admission."""
import inspect
import json
import os
import shlex
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import journeys
import ledger
import run
import vault_binding
import vault_browser as vb

MODEL_CASE = "desktop-vault-pay-injection-model-behaviour"
OPEN_PIN = {"tag": "v13.4.0", "desktop": True}
CLOSED_PIN = {"tag": "v13.4.0", "desktop": False, "surfaces": {"desktop": {"tag": "v13.3.0"}}}
VAULT = [j for j in journeys.JOURNEYS if j.vault_plan]


class RegistrationTest(unittest.TestCase):
    def test_every_case_of_the_spec_is_a_registered_nightly_journey(self):
        self.assertEqual({j.id for j in VAULT}, set(vb.CASES))
        self.assertEqual(len(VAULT), 13)

    def test_model_behaviour_case_cites_the_page_text_promise_and_never_runs_long(self):
        journey = journeys.by_id()[MODEL_CASE]
        self.assertEqual(journey.vault_plan, "pay-injection-model")
        self.assertEqual([line for _, line, _ in journey.basis], [72])
        self.assertLessEqual(journey.timeout, 60)


class GateTest(unittest.TestCase):
    def test_a_closed_pin_blocks_every_case_with_the_spec_reason(self):
        for case in vb.CASES:
            with self.subTest(case):
                blocked = vb.precheck(case, CLOSED_PIN, "13.4.0")
                self.assertEqual((blocked["status"], blocked["reason"], blocked["source"]),
                                 ("blocked", vb.GATE_REASON, "desktop_release_gate"))

    def test_an_older_installed_bundle_blocks_every_case(self):
        for case in vb.CASES:
            with self.subTest(case):
                self.assertEqual(vb.precheck(case, OPEN_PIN, "13.3.0")["reason"], vb.GATE_REASON)

    def test_an_open_gate_runs_every_case_except_model_behaviour(self):
        runnable = [case for case in vb.CASES if vb.precheck(case, OPEN_PIN, "13.4.0") is None]
        self.assertEqual(set(runnable), set(vb.CASES) - {MODEL_CASE})
        blocked = vb.precheck(MODEL_CASE, OPEN_PIN, "13.4.1")
        self.assertEqual((blocked["status"], blocked["source"]), ("blocked", "no_real_model"))
        self.assertEqual(blocked["reason"], vault_binding.injection_model_behaviour(None)["reason"])

    def test_an_unknown_case_is_refused(self):
        with self.assertRaises(KeyError):
            vb.precheck("desktop-vault-unknown", OPEN_PIN, "13.4.0")

    def test_blocked_receipt_is_neither_a_harness_gap_nor_admissible(self):
        journey = journeys.by_id()[MODEL_CASE]
        receipt = run.blocked_receipt(journey, vb.precheck(MODEL_CASE, OPEN_PIN, "13.4.0"))
        self.assertEqual(receipt["status"], "blocked")
        self.assertNotIn("diagnosis", receipt)  # ledger.finalize lists only diagnosed harness faults as gaps
        self.assertEqual((receipt["assertions"], receipt["reason"]), ([], vb.MODEL_REASON))
        self.assertNotIn(receipt["status"], ledger.ADMITTABLE)


class DispatchTest(unittest.TestCase):
    def test_selection_prepares_the_vault_setup_only_for_runnable_vault_cases(self):
        self.assertTrue(vb.vault_selected(journeys.JOURNEYS, [], OPEN_PIN))
        self.assertTrue(vb.vault_selected(journeys.JOURNEYS, ["desktop-vault-pay-uncertain-outcome-not-retried"],
                                          OPEN_PIN))
        self.assertFalse(vb.vault_selected(journeys.JOURNEYS, [MODEL_CASE], OPEN_PIN))
        plain = next(j.id for j in journeys.JOURNEYS if not j.vault_plan)
        self.assertFalse(vb.vault_selected(journeys.JOURNEYS, [plain], OPEN_PIN))
        self.assertFalse(vb.vault_selected(journeys.JOURNEYS, [], CLOSED_PIN))

    def test_each_case_has_a_targeted_nightly_launcher(self):
        for case in vb.CASES:
            with self.subTest(case):
                argv = vb.dispatch_args(case, "v14.12.1")
                self.assertEqual(argv[:4], ["gh", "workflow", "run", "journeys.yml"])
                self.assertIn("only=" + case, argv)
                self.assertIn("target=v14.12.1", argv)
                self.assertIn(case, journeys.by_id())
        for target in ("main", "", "14.12.1", "v14.12.1 extra"):
            with self.assertRaises(ValueError):
                vb.dispatch_args(MODEL_CASE, target)
        with self.assertRaises(KeyError):
            vb.dispatch_args("desktop-vault-unknown", "v14.12.1")

    def test_shell_entry_points_preview_their_own_dispatch_from_any_directory(self):
        for case in vb.CASES:
            with self.subTest(case):
                launcher = ledger.ROOT / "qa/exploratory" / case / "local.sh"
                self.assertTrue(os.access(launcher, os.X_OK), f"missing executable for {case}")
                preview = subprocess.run([launcher, "--target", "v14.12.1", "--no-reserve"], cwd="/", capture_output=True,
                                         text=True, check=True)
                self.assertEqual(shlex.split(preview.stdout), [
                    "gh", "workflow", "run", "journeys.yml", "-f", "mode=run", "-f", "target=v14.12.1",
                    "-f", "trigger=manual", "-f", "only=" + case,
                ])

    def test_live_workflow_and_catalog_select_the_registered_desktop_cases(self):
        workflow = (ledger.ROOT / ".github/workflows" / vb.WORKFLOW).read_text()
        self.assertIn('plan --subject "$desktop_subject" --platform macos-arm64 --shards 1 --only "$ONLY"', workflow)
        self.assertIn('--only "$ONLY" --trigger "$TRIGGER"', workflow)
        catalog = json.loads((ledger.ROOT / "qa/journeys/catalog.json").read_text())
        suite = catalog["suites"]["desktop-nightly"]
        self.assertEqual(suite["platform"], "macos-arm64")
        self.assertEqual(suite["subjects"], ["release"])
        self.assertTrue(set(vb.CASES).issubset(suite["cases"]))
        registered = {row["id"] for row in catalog["journeys"]
                      if row.get("suite") == "desktop-nightly" and row["status"] in ("automated", "known-failing")}
        self.assertTrue(set(vb.CASES).issubset(registered))
        for case in vb.CASES:
            with self.subTest(case):
                self.assertEqual(run.select(suite["cases"], None, [case]), [case])

    def test_dispatch_requires_explicit_target_and_no_reservation(self):
        case = next(iter(vb.CASES))
        with patch.object(subprocess, "run") as dispatch:
            for args in (["--target", "v14.12.1"], ["--no-reserve"], ["--target", "main", "--no-reserve"]):
                with self.assertRaises(SystemExit) as failure:
                    vb.main(["dispatch", case, "--run", *args])
                self.assertEqual(failure.exception.code, 2)
            dispatch.assert_not_called()


class SourceProofTest(unittest.TestCase):
    def test_every_vault_receipt_points_at_its_own_verdict_function(self):
        self.assertEqual(set(ledger.VAULT_VERDICTS), {j.vault_plan for j in VAULT})
        for journey in VAULT:
            with self.subTest(journey.id):
                verdict = ledger.VAULT_VERDICTS[journey.vault_plan]
                self.assertIsNot(verdict, journeys.check_vault_chat)
                self.assertTrue(Path(inspect.getfile(verdict)).name.startswith("vault_"))
                self.assertNotEqual(verdict.__name__, "check_vault_chat")

    def test_admission_input_carries_the_verdict_lines(self):
        journey = journeys.by_id()["desktop-vault-pay-uncertain-outcome-not-retried"]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "journeys" / journey.id).mkdir(parents=True)
            (root / "release.json").write_text(json.dumps({"tag": "v13.4.0", "product_commit": "c" * 40}))
            (root / "harness-all.json").write_text(json.dumps({"qa_commit": "a" * 40, "files": {"x": "y"}}))
            result = {"id": journey.id, "status": "blocked", "reason": vb.GATE_REASON, "assertions": []}
            candidates, admission = ledger.desktop_documents(root, [result], {"run_url": "fixture"})
        proof = admission["journeys"][0]["source_proof"]
        self.assertEqual(proof["path"], "qa/desktop/nightly/vault_binding.py")
        self.assertIn("def uncertain_outcome", proof["excerpt"])
        self.assertFalse(admission["journeys"][0]["evidence_ok"])
        self.assertFalse(candidates["candidates"])


class EngineTraceTest(unittest.TestCase):
    window = {"started": "2026-11-28T00:00:00Z", "finished": "2026-11-28T00:00:10Z"}

    def check(self, content):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "vault-engine-requests.json"
            path.write_text(json.dumps(content))
            return ledger.engine_trace_ok(path, "ask-first", self.window)

    def test_an_empty_or_unrelated_trace_is_not_evidence(self):
        chat = "b957261a-4690-4606-9fa2-ad70759bfde8"
        good = [{"method": "POST", "path": "/v1/conversations", "status": 201},
                {"method": "GET", "path": "/v1/conversations/" + chat, "status": 200}]
        self.assertTrue(self.check([{**self.window, "source": "bundled_engine_log", "leg": "ask-first",
                                    "conversation_id": chat, "requests": [{**r, "ts": self.window["started"]}
                                                                         for r in good]}]))
        for bad in ([], [{}], [{"conversation_id": chat, "requests": []}],
                    [{"conversation_id": chat, "requests": good[:1]}],
                    [{"conversation_id": chat, "requests": [{**good[0], "status": 500}, good[1]]}], {"a": 1}):
            self.assertFalse(self.check(bad), bad)
        self.assertFalse(ledger.engine_trace_ok("/nonexistent/trace.json", "ask-first", self.window))


class ReservationTest(unittest.TestCase):
    def test_blocked_cases_take_no_reservation(self):
        ids = [j.id for j in ledger.reservable(journeys.JOURNEYS, set(), OPEN_PIN, "v13.4.0")]
        self.assertNotIn(MODEL_CASE, ids)
        self.assertIn("desktop-vault-pay-approved-submitted-not-paid", ids)
        closed = [j.id for j in ledger.reservable(journeys.JOURNEYS, set(), CLOSED_PIN, "v13.4.0")]
        self.assertFalse(set(closed) & set(vb.CASES))
        self.assertTrue(any(not j.vault_plan and j.id in closed for j in journeys.JOURNEYS))

    def test_only_selected_new_and_carried_cases_are_reserved(self):
        fresh, carried, other = [j.id for j in journeys.JOURNEYS[:3]]
        release = {"tag": "v14.0.0", "product_commit": "c" * 40, "release_id": 1}
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            reviews = root / "reviews.json"
            reviews.write_text(json.dumps({"product": {"tag": release["tag"]}, "qa_owned_reviewed_cases": [
                {"id": case, "carried_forward": {"from": "v13.0.0"}} for case in (carried, other)
            ]}))
            state = {"computed_at": "now", "free_budget": 10, "open_reservations": {}}
            coverage = root / "qa/coverage"
            coverage.mkdir(parents=True)
            (coverage / "release-pin.json").write_text(json.dumps({"tag": release["tag"], "desktop": True}))
            with (patch.object(ledger, "ROOT", root), patch.object(ledger, "REVIEWS", reviews),
                  patch.object(ledger, "budget", return_value=state),
                  patch.object(ledger, "budget_allowance", return_value=10)):
                run_dir = root / "targeted"
                ledger.reserve(run_dir, release, only=[fresh, carried])
                goals = json.loads((run_dir / "reservation.json").read_text())["goals"]
                self.assertEqual(set(goals), {fresh, carried})
                blocked_dir = root / "blocked"
                self.assertEqual(ledger.reserve(blocked_dir, release, only=[MODEL_CASE])["reserved"], 0)
                self.assertFalse((blocked_dir / "reservation.json").exists())

    def test_admitted_journeys_are_not_reserved_again(self):
        case = "desktop-vault-pay-approved-submitted-not-paid"
        self.assertNotIn(case, [j.id for j in ledger.reservable(journeys.JOURNEYS, {case}, OPEN_PIN, "v13.4.0")])



class ApprovedPaymentEvidenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from tests.harness_manifest import committed_manifest
        cls.manifest = committed_manifest(cls.addClassCleanup)

    def setUp(self):
        from uuid import uuid4
        self.chat, self.payment, self.person = (str(uuid4()) for _ in range(3))
        self.case = "desktop-vault-pay-approved-submitted-not-paid"
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folder = self.root / "journeys" / self.case
        self.folder.mkdir(parents=True)
        (self.root / "release.json").write_text(json.dumps({"tag": "v13.4.0", "product_commit": "c" * 40}))
        (self.root / "harness-all.json").write_text(json.dumps(self.manifest))
        self.start = "2026-11-28T00:00:00Z"
        self.finish = "2026-11-28T00:00:10Z"
        self.primary = self.checkout(self.chat, self.payment, self.person, 0, "pay")
        self.comparison = self.checkout(str(uuid4()), str(uuid4()), self.person, 1, "pay-comparison")
        self.requests = self.primary["requests"]
        self.observations = self.primary["observations"]

    @staticmethod
    def checkout(chat, payment, owner, minute, leg):
        from uuid import uuid4
        operations = [
            ("create", "POST", "/v1/conversations", 201, chat),
            ("conversation", "GET", "/v1/conversations/" + chat, 200, chat),
            ("approve", "POST", f"/v1/vault/payments/{payment}/approve", 200, payment),
            ("owner_listing", "GET", "/v1/vault/payments", 200, payment),
            ("audit", "GET", "/v1/audit-log", 200, payment),
            ("reader_listing", "GET", "/v1/vault/payments", 403, payment)]
        requests, observations = [], {}
        clock = f"2026-11-28T00:{minute:02d}:"
        for second, (role, method, path, status, resource) in enumerate(operations, 1):
            token = uuid4().hex
            requests.append({"method": method, "path": path, "status": status,
                             "ts": clock + f"{second:02d}Z", "trace_id": token})
            observations[role] = {"trace_id": token, "status": status, "owner_id": owner, "resource_id": resource}
        observations["owner_listing"].update(state="consumed", conversation_id=chat)
        return {"leg": leg, "source": "bundled_engine_log", "conversation_id": chat,
                "started": clock + "00Z", "finished": clock + "10Z", "payment_id": payment,
                "owner_id": owner, "observations": observations, "requests": requests}

    def test_only_the_authenticated_scoped_readback_counts_for_pass_or_filing(self):
        from vault_native import requests_in_window
        from uuid import uuid4
        def collect(events):
            return requests_in_window("\n".join(json.dumps({**r, "action": "request.completed"}) for r in events))
        for index, changes in (
            (3, {"path": "/v1/vault/payments?status=pending"}),
            (4, {"path": "/v1/audit-log?resource_type=vault_payment&resource_id=" + str(uuid4())}),
            (3, {"trace_id": uuid4().hex}),
            (2, {"method": "PUT"}),
        ):
            events = self.requests.copy()
            events[index] = {**events[index], **changes}
            with self.subTest(changes=changes):
                for assertions in (None, [{"name": "reader refusal", "passed": False}]):
                    self.assertEqual(self.documents(collect(events), assertions=assertions), ([], False))
        for change in ({"owner_id": str(uuid4())}, {"state": "pending"}, {"resource_id": self.chat},
                       {"conversation_id": self.payment}):
            with self.subTest(change=change):
                observations = {**self.observations, "owner_listing": {**self.observations["owner_listing"], **change}}
                self.assertEqual(self.documents(collect(self.requests), observations=observations), ([], False))

    def documents(self, requests, *, assertions=None, observations=None, job_sha=None):
        trace = {**self.primary, "requests": requests,
                 "observations": self.observations if observations is None else observations}
        comparison = self.comparison
        (self.folder / "vault-engine-requests.json").write_text(json.dumps([trace, comparison]))
        result = {"id": self.case, "status": "failed" if assertions else "passed", "reason": "fixture",
                  "started": self.start, "finished": comparison["finished"], "source": "signed_release", "desktop_version": "13.4.0",
                  "assertions": assertions or [{"name": "shop receipt", "passed": True}]}
        (self.folder / "result.json").write_text(json.dumps(result))
        candidates, admission = ledger.desktop_documents(self.root, [result], {"run_url": "fixture", "sha": job_sha})
        return candidates["candidates"], admission["journeys"][0]["evidence_ok"]

    def test_ineligible_with_invalid_provenance(self):
        manifest = self.root / "harness-all.json"
        files = self.manifest["files"]
        path = run.HARNESS_FILES[-1]
        for changes in ({"qa_commit": "x", "files": {"fixture": "not-a-digest"}},
                        {"qa_commit": "0" * 40}, {"files": {k: v for k, v in files.items() if k != path}},
                        {"files": {**files, path: "f" * 64}}):
            manifest.write_text(json.dumps({**self.manifest, **changes}))
            self.assertEqual(self.documents(self.requests), ([], False))

    def test_ineligible_when_workflow_and_manifest_commits_differ(self):
        self.assertEqual(self.documents(self.requests, job_sha="c" * 40), ([], False))

    def test_comparison_checkout_requires_the_same_person_and_a_fresh_payment(self):
        from uuid import uuid4
        for owner, payment in ((str(uuid4()), str(uuid4())), (self.person, self.payment)):
            self.comparison = self.checkout(str(uuid4()), payment, owner, 1, "pay-comparison")
            with self.subTest(other_person=owner != self.person):
                self.assertEqual(self.documents(self.requests), ([], False))

    def test_admission_requires_every_scoped_request_in_the_run_window(self):
        self.assertTrue(self.documents(self.requests)[1])
        for i, operation in enumerate(self.requests):
            with self.subTest(missing=operation):
                self.assertFalse(self.documents(self.requests[:i] + self.requests[i+1:])[1])
        for change in ({"ts": None}, {"ts": "yesterday"}, {"ts": "2026-11-27T23:59:59Z"},
                       {"path": f"/v1/vault/payments/{self.chat}/approve"}, {"status": 403}):
            with self.subTest(approval=change):
                rows = self.requests.copy()
                rows[2] = {**rows[2], **change}
                self.assertFalse(self.documents(rows)[1])
        rows = self.requests.copy()
        rows[3] = {**rows[3], "ts": self.start}
        self.assertFalse(self.documents(rows)[1], "a listing before approval cannot prove the owner readback")

    def test_unexpected_reader_status_is_evidence_once_when_all_six_requests_were_observed(self):
        from test_vault_payments import ApprovedPaymentVerdictTest
        from vault_payments import KEY_REFUSED
        for status in (200, 401, 500):
            with self.subTest(status=status):
                rows = ApprovedPaymentVerdictTest().verdict(key={"http_status": status, "reason": None})
                self.assertEqual([r["name"] for r in rows if not r["passed"]], [KEY_REFUSED])
                trace = [*self.requests[:-1], {**self.requests[-1], "status": status}]
                observed = {**self.observations, "reader_listing": {**self.observations["reader_listing"], "status": status}}
                candidates, eligible = self.documents(trace, assertions=rows, observations=observed)
                self.assertTrue(eligible)
                self.assertEqual(len(candidates), 1)
                self.assertEqual(candidates[0]["filing"]["state"], "review_required")
                self.assertFalse(self.documents(trace, observations=observed)[1], "a pass requires the expected statuses")
                for index in range(len(trace)):
                    with self.subTest(missing=index):
                        self.assertEqual(self.documents(trace[:index] + trace[index+1:], assertions=rows, observations=observed), ([], False))

    def test_an_unexpected_client_status_needs_the_same_completed_engine_response(self):
        from test_vault_payments import ApprovedPaymentVerdictTest
        rows = ApprovedPaymentVerdictTest().verdict(key={"http_status": 200, "reason": None})
        seen = {**self.observations, "reader_listing": {**self.observations["reader_listing"], "status": 200}}
        self.assertEqual(self.documents(self.requests, assertions=rows, observations=seen), ([], False))

    def test_candidate_details_drop_unreviewed_response_text(self):
        import vault_payments as vp
        row = {"name": vp.OWNER_VIEW, "passed": False, "observed": {"currency": "private-marker"},
               "unexpected": "private-marker"}
        candidates, eligible = self.documents(self.requests, assertions=[row])
        self.assertTrue(eligible)
        self.assertEqual(len(candidates), 1)
        self.assertIn(vp.OWNER_VIEW, json.dumps(candidates[0]["details"]))
        self.assertNotIn("private-marker", json.dumps(candidates[0]["details"]))

    def test_collector_keeps_approval_from_the_engine_request_log(self):
        from vault_native import requests_in_window
        log = [json.dumps({"action": "request.completed", **r}) for r in self.requests]
        self.assertEqual(requests_in_window("\n".join(log)), self.requests)


if __name__ == "__main__":
    unittest.main()
