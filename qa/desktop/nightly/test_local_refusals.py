"""Offline checks for Desktop refusal messages and the independent profile readback."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import expectations
import journeys
import run


CASES = {
    "desktop-home-folder-refused": ("folders", ["Choose a subfolder.", "your home folder."]),
    "desktop-website-with-path-refused": ("sites", ["Enter only the website address", "without a path."]),
}


class LocalRefusalTest(unittest.TestCase):
    def test_registered_refusals_reach_the_assertion_with_current_copy(self):
        root = HERE.parents[2]
        skips = expectations.check(root)["skip"]
        catalog = json.loads((root / "qa/journeys/catalog.json").read_text())["journeys"]
        for case, (_, labels) in CASES.items():
            with self.subTest(case=case):
                self.assertNotIn(case, skips, skips.get(case))
                journey = journeys.by_id()[case]
                spec = next(row for row in catalog if row["id"] == case)
                self.assertEqual((journey.action, journey.expected), (spec["action"], spec["expected"]))
                step = journey.phases[0][-2]
                self.assertEqual(step["op"], "wait_text")
                self.assertTrue(step["assert"])
                self.assertEqual(step["all"], labels)

    def test_refusal_needs_an_enabled_profile_and_an_empty_list(self):
        for case, (key, _) in CASES.items():
            for profile, status in [
                ({"personal_enabled": True, key: []}, "passed"),
                ({"personal_enabled": True, key: [{"id": "unexpected"}]}, "failed"),
                ({"personal_enabled": False, key: []}, "inconclusive"),
                ({"personal_enabled": False, key: [{"id": "unexpected"}]}, "failed"),
                ({"personal_enabled": True}, "inconclusive"),
                ({"personal_enabled": True, key: {}}, "inconclusive"),
                (None, "inconclusive"),
            ]:
                with self.subTest(case=case, profile=profile):
                    ctx = Mock()
                    ctx.read_json.return_value = profile
                    checks = journeys.by_id()[case].check(ctx)
                    ctx.read_json.assert_called_once_with("local-allowances.json")
                    self.assertEqual(run.classify([{"status": "completed"}], checks, None, None)[0], status)
                    self.assertNotIn("unexpected", json.dumps(checks))
                    self.assertEqual(run.classify([{"status": "assertion_failed"}], checks, None, None)[0], "failed")
