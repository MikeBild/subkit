"""Nightly macOS gate: run only when the Desktop under test changed, weekly, or on dispatch."""
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import should_run  # noqa: E402

MONDAY = datetime(2026, 11, 23, 22, 30, tzinfo=timezone.utc)
SUNDAY = datetime(2026, 11, 29, 22, 30, tzinfo=timezone.utc)


def diff(*files):
    return lambda old, new: {"files": list(files)}


def failing(old, new):
    raise OSError("network")


class ShouldRunTest(unittest.TestCase):
    def test_dispatch_and_first_run_always_run(self):
        self.assertTrue(should_run.decide("v1.0.0", "workflow_dispatch", "v1.0.0", MONDAY, diff())["run"])
        self.assertTrue(should_run.decide("v1.0.0", "schedule", None, MONDAY, diff())["run"])

    def test_same_release_runs_only_on_the_weekly_full_day(self):
        self.assertFalse(should_run.decide("v1.0.0", "schedule", "v1.0.0", MONDAY, diff())["run"])
        self.assertTrue(should_run.decide("v1.0.0", "schedule", "v1.0.0", SUNDAY, diff())["run"])

    def test_new_release_runs_when_the_diff_touches_desktop(self):
        touched = should_run.decide("v1.1.0", "schedule", "v1.0.0", MONDAY, diff("apps/desktop/src/main.ts"))
        self.assertTrue(touched["run"])
        contract = diff("apps/engine/src/http/reference/subkit-desktop.en.md")
        self.assertTrue(should_run.decide("v1.1.0", "schedule", "v1.0.0", MONDAY, contract)["run"])
        untouched = should_run.decide("v1.1.0", "schedule", "v1.0.0", MONDAY, diff("apps/engine/src/api/x.ts"))
        self.assertFalse(untouched["run"])
        self.assertIn("does not touch", untouched["reason"])

    def test_unknown_diff_runs(self):
        self.assertTrue(should_run.decide("v1.1.0", "schedule", "v1.0.0", MONDAY, failing)["run"])
        many = diff(*[f"apps/engine/{n}.ts" for n in range(400)])
        self.assertTrue(should_run.decide("v1.1.0", "schedule", "v1.0.0", MONDAY, many)["run"])

    def test_last_hosted_tag_is_the_newest_run_with_results(self):
        with tempfile.TemporaryDirectory() as root:
            runs = Path(root) / should_run.RUNS
            for name, result in (("hosted-nightly-desktop-v1.0.0-100", True), ("hosted-nightly-desktop-v1.1.0-200", True),
                                 ("hosted-nightly-desktop-v1.2.0-300", False), ("hosted-nightly-desktop-findings-v1.2.0", True)):
                (runs / name).mkdir(parents=True)
                if result:
                    (runs / name / "results.json").write_text("{}")
            self.assertEqual(should_run.last_hosted_tag(Path(root)), "v1.1.0")


if __name__ == "__main__":
    unittest.main()
