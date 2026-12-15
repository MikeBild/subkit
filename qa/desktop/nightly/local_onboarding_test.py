"""Bug #1446: replay registered owner-name → provisioning → Done presses.

The AX boundary models the released flow from 51a4d2c56; the driver handler
itself is compiled unchanged. This is not a signed macOS integration run.
"""
from pathlib import Path
import subprocess
import tempfile
import unittest

import journeys
from local_connector_navigation_test import driver_press_source, swift_step

HERE = Path(__file__).resolve().parent
CASES = (
    "desktop-user-confirms-stdio-connector-in-local-workspace",
    "desktop-operator-tests-local-http-and-https-connectors",
    "desktop-local-workspace-runs-engine-and-database-without-server",
)


class LocalOnboardingTest(unittest.TestCase):
    def test_owner_next_waits_for_successful_provisioning_in_every_entry_point(self):
        phases = [(name, journeys.by_id()[name].phases[0]) for name in CASES]
        phases.append(("shared helper", journeys.local_workspace_setup("QA Owner")))
        source = [(HERE / "tests/local_onboarding.swift").read_text(), driver_press_source()]
        expected = []
        for name, steps in phases:
            owner = next(i for i, s in enumerate(steps) if s.get("any") == ["Your name"])
            done = next(i for i in range(owner, len(steps)) if steps[i].get("any") == ["Done"])
            sequence = steps[owner + 1:done + 1]
            for step in sequence:
                self.assertFalse(step.get("optional"), name)
            entry = ", ".join(swift_step(step) for step in sequence)
            for state, trace in (
                ("success", "completed|Next|Done"),
                ("unfinished", "disabled|Next"),
                ("failed", "disabled|Next"),
                ("text-only", "not-found|Next"),
            ):
                source.append(f'replay([{entry}], scenario: "{state}")')
                expected.append((name, state, trace))
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / "onboarding.swift"
            script.write_text("\n".join(source))
            run = subprocess.run(["bash", HERE / "tests/run-swift-replay.sh", script],
                                 capture_output=True, text=True, timeout=90)
        self.assertEqual(run.returncode, 0, run.stderr)
        traces = run.stdout.splitlines()
        self.assertEqual(len(traces), len(expected), run.stdout)
        for (name, state, trace), actual in zip(expected, traces):
            with self.subTest(entry=name, provisioning=state):
                self.assertEqual(actual, trace)
