#!/usr/bin/env python3
"""bug #1796: journeys run 52952123993 (v14.21.0) used up the Desktop budget, and the 12 journeys that
never started had no result.json, so the evidence listed 59 journeys instead of 71."""
import json
import os
import plistlib
import sys
import tempfile
import unittest
from collections import Counter
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import ledger  # noqa: E402
import run  # noqa: E402
import signin_fixture  # noqa: E402
import update_source  # noqa: E402
from teardown_wait_test import Clock  # noqa: E402

BUDGET = 600
FIRST = "desktop-connect-empty-address-asks-for-address"
SECOND = "desktop-allow-app"
SIGNED_IN = "desktop-allow-app-from-ask-then-step-runs"
VAULT = "desktop-vault-pay-approved-submitted-not-paid"
SKIPPED = "desktop-language-persists"
UPDATE = update_source.CASE
HOSTED = {"QA_EXECUTION_HOST": "github-actions-journeys", "RUNNER_ENVIRONMENT": "github-hosted",
          "RUNNER_OS": "macOS", "QA_RELEASE": "{}"}
SIGNIN = {"QA_SIGNIN_ORIGIN": "http://127.0.0.1:1", "QA_SIGNIN_IDP_ORIGIN": "http://127.0.0.1:2",
          "QA_SIGNIN_ENGINE_LOG": "engine.log", "QA_SIGNIN_DRIVER": "driver", "QA_SIGNIN_READBACK_KEY": "key"}


class BudgetEndTest(unittest.TestCase):
    def main(self, ids, seconds, skips=None):
        """Run main() over `ids`; each started journey takes `seconds[id]` or raises it."""
        clock = Clock(1000.0)
        started = []

        def journey_run(journey, _app, _executable, _driver, out, *_args, **_kwargs):
            started.append(journey.id)
            cost = seconds[journey.id]
            if isinstance(cost, Exception):
                raise cost
            clock.sleep(cost)
            result = {"id": journey.id, "title": journey.title, "status": "passed", "reason": "ok", "seconds": cost,
                      "action": journey.action, "expected": journey.expected, "assertions": []}
            (out / journey.id).mkdir()
            (out / journey.id / "result.json").write_text(json.dumps(result))
            return result
        with tempfile.TemporaryDirectory() as runtime, ExitStack() as stack:
            app = Path(runtime) / "Example.app" / "Contents"
            app.mkdir(parents=True)
            (app / "Info.plist").write_bytes(plistlib.dumps(
                {"CFBundleShortVersionString": "14.21.0", "CFBundleExecutable": "Example"}))
            env = {"QA_RUNTIME": runtime, "QA_VERSION": "14.21.0", "QA_SKIP_JOURNEYS": json.dumps(skips or {}),
                   **HOSTED, **SIGNIN}
            # The resolver writes the pin into the checkout on a real run; this one belongs to the test.
            pin = Path(runtime) / "checkout/qa/coverage/release-pin.json"
            pin.parent.mkdir(parents=True)
            pin.write_text("{}")
            stack.enter_context(patch.object(run, "ROOT", Path(runtime) / "checkout"))
            stack.enter_context(patch.object(run, "HARNESS_FILES", []))
            stack.enter_context(patch.dict(os.environ, env, clear=True))
            stack.enter_context(patch.object(sys, "argv", ["run.py", "--budget-seconds", str(BUDGET), "--only", *ids]))
            stack.enter_context(patch.object(run, "time", clock))
            stack.enter_context(patch.object(run, "select", return_value=ids))
            stack.enter_context(patch.object(run.subprocess, "run",
                                             return_value=SimpleNamespace(stdout="{}", returncode=0)))
            stack.enter_context(patch.object(run, "lan_address", return_value=""))
            stack.enter_context(patch.object(run, "spec_result"))
            stack.enter_context(patch.object(signin_fixture, "needed", return_value=False))
            stack.enter_context(patch.object(run.vault_browser, "precheck", return_value=None))
            prepare = stack.enter_context(patch.object(update_source, "prepare", side_effect=TimeoutError))
            stack.enter_context(patch.object(run, "run_journey", side_effect=journey_run))
            stack.enter_context(patch.object(run, "run_private_vault", side_effect=journey_run))
            self.assertEqual(run.main(), 0)
            nightly = Path(runtime) / "evidence/nightly"
            receipts = {p.parent.name: json.loads(p.read_text()) for p in nightly.glob("*/result.json")}
            summary = json.loads((nightly / "summary-all.json").read_text())
        return started, receipts, summary, prepare

    def test_bug_1796_every_selected_journey_has_exactly_one_result_when_the_budget_ends_early(self):
        ids = [FIRST, SECOND, UPDATE, SKIPPED, SIGNED_IN, VAULT]
        started, receipts, summary, prepare = self.main(
            ids, {FIRST: BUDGET - 20}, skips={SKIPPED: "skipped: not on this release"})
        self.assertEqual(started, [FIRST])
        prepare.assert_not_called()
        self.assertEqual(sorted(receipts), sorted(ids))
        self.assertEqual(Counter(row["id"] for row in summary["journeys"]), Counter(ids))
        self.assertEqual(receipts[FIRST]["status"], "passed")
        for journey_id in (SECOND, UPDATE, SIGNED_IN, VAULT):
            with self.subTest(journey=journey_id):
                receipt = receipts[journey_id]
                self.assertEqual(receipt["id"], journey_id)
                self.assertEqual(receipt["status"], "blocked")
                self.assertEqual(receipt["source"], "run_budget")
                self.assertEqual(receipt["reason"], "run budget used up: 20 s of 600 s left, "
                                                    "a journey needs at least 30 s to start")
        self.assertEqual(receipts[SKIPPED]["status"], "skipped")
        self.assertEqual(receipts[SKIPPED]["reason"], "skipped: not on this release")
        self.assertEqual(summary["counts"], {"passed": 1, "failed": 0, "inconclusive": 0, "blocked": 4,
                                             "not_run": 0, "skipped": 1})

    def test_a_journey_without_its_precondition_stays_skipped_when_the_budget_is_used_up(self):
        with patch.dict(SIGNIN):
            del SIGNIN["QA_SIGNIN_READBACK_KEY"]
            _started, receipts, _summary, _prepare = self.main([FIRST, SIGNED_IN], {FIRST: BUDGET})
        self.assertEqual(receipts[SIGNED_IN]["status"], "skipped")
        self.assertIn("no readback key", receipts[SIGNED_IN]["reason"])

    def test_a_journey_still_starts_with_exactly_the_minimum_time_left(self):
        started, receipts, _summary, _prepare = self.main(
            [FIRST, SECOND], {FIRST: BUDGET - run.MIN_JOURNEY_SECONDS, SECOND: 5})
        self.assertEqual(started, [FIRST, SECOND])
        self.assertEqual(receipts[SECOND]["status"], "passed")

    def test_a_journey_that_crashes_near_the_end_of_the_budget_keeps_its_own_result(self):
        started, receipts, _summary, _prepare = self.main(
            [FIRST, SECOND, VAULT], {FIRST: BUDGET - 40, SECOND: TimeoutError("late"), VAULT: TimeoutError("late")})
        self.assertEqual(started, [FIRST, SECOND, VAULT])
        for journey_id in (SECOND, VAULT):
            self.assertEqual(receipts[journey_id]["status"], "inconclusive")
            self.assertIn("TimeoutError", receipts[journey_id]["reason"])

    def test_the_ledger_still_counts_a_skipped_journey_once(self):
        # The ledger takes skipped journeys from the run summary, not from their receipts.
        with tempfile.TemporaryDirectory() as tmp:
            for journey_id, status in ((FIRST, "blocked"), (SKIPPED, "skipped")):
                folder = Path(tmp) / "nightly" / journey_id
                folder.mkdir(parents=True)
                (folder / "result.json").write_text(json.dumps({"id": journey_id, "status": status}))
            self.assertEqual([r["id"] for r in ledger.load_results(Path(tmp))], [FIRST])


if __name__ == "__main__":
    unittest.main()
