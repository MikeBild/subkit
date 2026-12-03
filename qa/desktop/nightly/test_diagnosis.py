#!/usr/bin/env python3
"""Harness-vs-product diagnosis of nightly Desktop failures on fixture artifacts."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import diagnosis  # noqa: E402

ID = "desktop-update-keeps-server-sign-in"
PRE = ["the browser sign-in completed and wrote the device profile", "profiles.json holds the server profile before the update",
       "the same bundle path holds the newest release after the restart (Info.plist)", "the updated bundle keeps a valid signature"]
PROMISE = ["after the update the same profile is kept and active", "the updated app's menu bar does not say Not signed in",
           "the updated app made an authenticated Engine request (fixture Engine log, 200)"]
DONE = [{"status": "completed"}, {"status": "completed"}]


def result(status, failing=()):
    return {"id": ID, "status": status, "assertions": [{"name": n, "passed": n not in failing} for n in PRE + PROMISE]}


class DiagnosisTest(unittest.TestCase):
    def test_lost_session_after_update_is_a_product_fault(self):
        d = diagnosis.diagnose(result("failed", PROMISE[1:2]), DONE)
        self.assertEqual((d["fault"], d["filing"]), ("product", "candidate"))
        self.assertIn("Not signed in", d["stage"])

    def test_unmet_precondition_is_a_harness_fault(self):
        d = diagnosis.diagnose(result("failed", [PRE[0], PROMISE[0]]), DONE)
        self.assertEqual((d["fault"], d["filing"]), ("harness", "review_required"))

    def test_an_unobserved_promise_cannot_explain_a_product_failure(self):
        failure = result("failed")
        failure["assertions"][-1] = {"name": PROMISE[-1], "status": "harness_gap"}
        self.assertEqual(diagnosis.diagnose(failure, DONE)["fault"], "harness")

    def test_in_flow_assertion_and_timeouts_are_harness(self):
        stuck = [{"status": "assertion_failed", "failed_step": {"index": 1, "op": "wait_text"}}]
        self.assertEqual(diagnosis.diagnose(result("failed", PROMISE), stuck)["fault"], "harness")
        timed = diagnosis.diagnose({"id": ID, "status": "inconclusive", "reason": "driver timed out in phase 1"},
                                   [{"status": "completed"}, {"status": "step_failed", "failed_step": {"index": 2, "op": "tray_open"}}])
        self.assertEqual(timed["fault"], "harness")
        self.assertEqual(timed["stage"], "phase 1 step 2 (tray_open): step_failed")

    def test_skip_is_a_harness_gap_and_pass_is_clean(self):
        skipped = diagnosis.diagnose({"id": ID, "status": "skipped", "reason": "skipped: fixture did not start"}, [])
        self.assertEqual((skipped["fault"], skipped["stage"]), ("harness", "skipped: fixture did not start"))
        self.assertEqual(diagnosis.diagnose(result("passed"), DONE), {"fault": "none", "stage": "passed"})

    def test_other_journeys_keep_product_semantics_and_list_artifacts(self):
        folder = Path(tempfile.mkdtemp())
        (folder / "phase-1").mkdir()
        for name in ("phase-1/failure-3.png", "accessibility-dump.json", "fixture-engine-requests.jsonl", "phase-1/script.json"):
            (folder / name).write_text("x")
        d = diagnosis.diagnose({"id": "desktop-other", "status": "failed", "assertions": [{"name": "x", "passed": False}]},
                               DONE, folder)
        self.assertEqual(d["fault"], "product")
        self.assertEqual(d["artifacts"], ["accessibility-dump.json", "fixture-engine-requests.jsonl", "phase-1/failure-3.png"])


if __name__ == "__main__":
    unittest.main()
