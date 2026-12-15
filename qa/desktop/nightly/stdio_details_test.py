"""Bug #1453: replay the real Swift dispatch against two actionable Details controls."""
import json
from pathlib import Path
import subprocess
import tempfile
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import journeys
from local_connector_navigation_test import swift_step


class StdioDetailsTest(unittest.TestCase):
    def test_scoped_disclosure_is_independent_of_candidate_order_and_fails_closed(self):
        driver = (HERE / 'driver.swift').read_text()
        helper = ''
        if '// MARK: stdio tool readback' in driver:
            helper = driver.split('// MARK: stdio tool readback\n')[1].split('// MARK: step execution')[0]
        start = driver.index('func execute(')
        dispatch = driver[start:driver.index('  case "attach":', start)]
        arm = driver[driver.index('  case "press":'):].split('\n  case ')[0].replace('case "press":', 'case "stdio_tool_details":')
        if '  case "stdio_tool_details":' in driver:
            arm = driver.split('  case "stdio_tool_details":')[1].split('\n  case ')[0]
            arm = '  case "stdio_tool_details":' + arm
        helper = driver[driver.index('let pressRoles:'):driver.index('// MARK: windows')] + helper
        source = (HERE / 'tests/stdio_details.swift').read_text() + helper + dispatch + arm
        source += '\n  default: return (false, ["reason": "unknown-op"])\n  }\n}\n'
        phase = journeys.by_id()['desktop-user-confirms-stdio-connector-in-local-workspace'].phases[0]
        step, = [s for s in phase if s['op'] == 'stdio_tool_details']
        source += '\nlet registeredStep: [String: Any] = ' + swift_step(step) + '\nrunCases()\n'
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'replay.swift'
            script.write_text(source)
            result = subprocess.run(['bash', HERE / 'tests/run-swift-replay.sh', script],
                                    text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), [
            'true|tool-details|true', 'true|tool-details|true',
            'false||false', 'false||false', 'false||false',
            'false|tool-details|false', 'false|tool-details|false',
            'true|tool-details|true',
        ])
