"""Static contract for the signed Linux critical quiet-hours probe.

Run remotely:
    PYTHONDONTWRITEBYTECODE=1 python3 -m unittest qa.exploratory.schedule_auto_pause_registry_test
"""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]


class CriticalQuietHoursProbeTest(unittest.TestCase):
    def test_replay_keeps_server_and_native_boundaries_explicit(self):
        journey = (ROOT / "qa/exploratory/schedule-auto-pause/journey.mjs").read_text()
        launcher = (ROOT / "qa/exploratory/schedule-auto-pause/run.sh").read_text()
        readme = (ROOT / "qa/exploratory/schedule-auto-pause/README.md").read_text()

        self.assertIn("criticalNotificationCase", journey)
        self.assertIn("execution_mode: environment", journey)
        self.assertIn("critical_breakthrough: true", journey)
        self.assertIn("workflow.automation_changed", journey)
        self.assertIn("frame.delivery, 'critical_only'", journey)
        self.assertIn("schedule_auto_paused", journey)
        self.assertIn("native_boundary", journey)
        self.assertIn('--critical-notification', launcher)
        self.assertIn("signed macOS Desktop run", readme)
        self.assertIn("not a claim that a system notification appeared", readme)


if __name__ == "__main__":
    unittest.main()
