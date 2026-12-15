"""Bug #36: both local connector setups must be reachable from collapsed navigation.

On systems without native Swift, run tests/run-swift-replay.sh --install once
from this directory (via bash). The regression itself runs offline.
"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys

CASE = "desktop-operator-tests-local-http-and-https-connectors"
DUMP = HERE / "fixtures/hosted-nightly-desktop-v13.3.0-46077371246/connector-navigation.json"


def driver_press_source():
    """Compile the driver's dispatch and press arm with the offline AX primitives."""
    driver = (HERE / "driver.swift").read_text()

    def section(start, end):
        offset = driver.index(start)
        return driver[offset:driver.index(end, offset + len(start))]

    return "\n".join([
        section("let pressRoles:", "// MARK: windows"),  # role sets and AX lookup
        section("func list(", '  case "attach":'),      # dispatch up to its first arm
        section('  case "press":', "\n  case "),
        '  default: return (false, ["reason": "unknown-op"])\n  }\n}',
    ])


def swift_step(step):
    # The registered press steps contain only strings, string lists, numbers and booleans.
    fields = (f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in step.items())
    return "[" + ", ".join(fields) + "]"


class LocalConnectorNavigationTest(unittest.TestCase):
    def test_bug_36_each_setup_presses_add_connector_from_the_recorded_window(self):
        failed = json.loads(DUMP.read_text())
        self.assertEqual((failed["index"], failed["op"]), (14, "press"))
        self.assertNotIn("Connectors", failed["ax_texts"])
        self.assertIn("Toggle navigation", failed["ax_texts"])

        phase = journeys.by_id()[CASE].phases[0]
        starts = [i for i, step in enumerate(phase) if step.get("any") == ["Add connector"]]
        self.assertEqual(len(starts), 2)
        self.assertEqual(phase[starts[0] - 1]["any"], ["Connectors"])

        source = [(HERE / "tests/connector_navigation.swift").read_text(), driver_press_source(),
                  "overview = " + json.dumps(failed["ax_texts"], ensure_ascii=False)]
        cases = [
            ("collapsed", "initiallyExpanded: false", "completed|Toggle navigation|Connectors|Add connector"),
            ("expanded", "initiallyExpanded: true", "completed|Connectors|Add connector"),
            ("unresponsive", "initiallyExpanded: false, toggleWorks: false", "not-found|Toggle navigation"),
        ]
        expected = []
        for leg, start in zip(("http", "https"), starts):
            # Historical v13.3.0 boundary retains coverage of the driver reveal option.
            steps = [{**journeys.press("Connectors"), "reveal_with": "Toggle navigation"},
                     journeys.press("Add connector")]
            for step in steps:
                self.assertFalse(step.get("optional"))
                self.assertFalse(step.get("assert"))
            entry = ", ".join(swift_step(step) for step in steps)
            for state, arguments, trace in cases:
                source.append(f"replay([{entry}], {arguments})")
                expected.append((leg, state, trace))

        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / "replay.swift"
            script.write_text("\n".join(source))
            run = subprocess.run(["bash", HERE / "tests/run-swift-replay.sh", script],
                                 capture_output=True, text=True, timeout=90)
        self.assertEqual(run.returncode, 0, run.stderr)
        traces = run.stdout.splitlines()
        self.assertEqual(len(traces), len(expected), traces)
        for (leg, state, expected_trace), actual in zip(expected, traces):
            with self.subTest(leg=leg, navigation=state):
                self.assertEqual(actual, expected_trace)

    def test_bug_1446_released_settings_path_reaches_each_connector_wizard(self):
        source = [(HERE / "tests/settings_navigation.swift").read_text(), driver_press_source()]
        expected = []
        for name in (CASE, "desktop-user-confirms-stdio-connector-in-local-workspace"):
            phase = journeys.by_id()[name].phases[0]
            starts = [i for i, step in enumerate(phase) if step.get("any") == ["Add connector"]]
            for start in starts:
                steps = phase[start - 2:start + 1]
                self.assertTrue(all(not step.get("optional") for step in steps))
                entry = ", ".join(swift_step(step) for step in steps)
                for works, trace in (("true", "completed|Settings|Connectors|Add connector"),
                                     ("false", "not-found|Settings")):
                    source.append(f"replay([{entry}], settingsWorks: {works})")
                    expected.append(trace)
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / "settings.swift"
            script.write_text("\n".join(source))
            run = subprocess.run(["bash", HERE / "tests/run-swift-replay.sh", script],
                                 capture_output=True, text=True, timeout=90)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stdout.splitlines(), expected)
