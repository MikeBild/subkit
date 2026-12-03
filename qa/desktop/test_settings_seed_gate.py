#!/usr/bin/env python3
"""Exercise the native receipt gate on Linux without launching Desktop or Actions."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/desktop-support.yml"
QUALIFY = ROOT / "qa/desktop/qualify-settings-seed.py"


class SettingsSeedGateTest(unittest.TestCase):
    def test_receipt_qualification(self):
        for name, receipt, directory, driver_exit, expected in [
            ("guarded run regression", None, False, 0, 3),
            ("malformed receipt", "{", True, 0, 3),
            ("inconclusive receipt", '{"status":"inconclusive"}', True, 0, 3),
            ("missing directory", '{"status":"passed","host":"127.0.0.1:49173"}', False, 0, 3),
            ("nonlocal host", '{"status":"passed","host":"example.test:49173"}', True, 0, 3),
            ("invalid port", '{"status":"passed","host":"127.0.0.1:65536"}', True, 0, 3),
            ("failed driver", '{"status":"passed","host":"127.0.0.1:49173"}', True, 7, 3),
            ("qualified seed", '{"status":"passed","host":"127.0.0.1:49173"}', True, 0, 0),
        ]:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                runtime = Path(tmp)
                if directory:
                    (runtime / "local-profile-seed").mkdir()
                evidence = runtime / "evidence"
                evidence.mkdir()
                if receipt is not None:
                    (evidence / "local-profile-seed.json").write_text(receipt)
                result = subprocess.run(
                    [sys.executable, str(QUALIFY), tmp, str(driver_exit)],
                    capture_output=True, text=True, check=False,
                )
                self.assertEqual(result.returncode, expected)
                blocked = evidence / "profile-removal-prerequisite.json"
                if expected:
                    self.assertEqual(result.stdout, "")
                    observation = json.loads(blocked.read_text())
                    self.assertEqual((observation["status"], observation["removal"]), ("blocked", "skipped"))
                    self.assertEqual(observation["seed_receipt_present"], receipt is not None)
                    self.assertEqual(observation["onboarding_exit"], driver_exit)
                else:
                    self.assertEqual(result.stdout, "host=127.0.0.1:49173\n")
                    self.assertFalse(blocked.exists())

    def test_workflow_requires_seed_and_still_cleans_up(self):
        workflow = WORKFLOW.read_text()
        steps = {step.splitlines()[0]: step for step in workflow.split("      - name: ")[1:]}
        provision = steps["Provision and verify a disposable Settings profile seed"]
        removal = steps["Remove the provisioned profile and verify persistence after relaunch"]
        cleanup = steps["Tear down the scoped local profile seed"]
        self.assertIn("id: settings_seed", provision)
        self.assertIn('qualify-settings-seed.py "$QA_RUNTIME" "$onboarding_exit" >> "$GITHUB_OUTPUT"', provision)
        self.assertIn("success() && steps.settings_seed.outcome == 'success' && steps.settings_seed.outputs.host != ''", removal)
        self.assertIn("QA_DESKTOP_REMOVE_PROFILE_HOST: ${{ steps.settings_seed.outputs.host }}", removal)
        self.assertIn("always()", cleanup)


if __name__ == "__main__":
    unittest.main()
