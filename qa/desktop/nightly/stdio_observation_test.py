"""Bug #1453: preserve private-safe ancestry before a failing native selector."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import journeys
import run

HERE = Path(__file__).resolve().parent
CASE = 'desktop-user-confirms-stdio-connector-in-local-workspace'

class StdioObservationTest(unittest.TestCase):
    def test_capture_is_between_row_press_and_selector_on_comparison_onboarding(self):
        steps = journeys.by_id()[CASE].phases[0]
        selector = next(i for i, s in enumerate(steps) if s['op'] == 'stdio_tool_details')
        self.assertEqual(steps[selector - 1]['op'], 'stdio_ax_observation')
        self.assertEqual(steps[selector - 2]['op'], 'press')
        self.assertFalse(any('Set up later' in str(s) for s in steps))

    def test_official_receipt_keeps_full_observation_even_when_selector_fails(self):
        observation = {'schema_version': 1, 'nodes': [
            {'index': i, 'parent': i - 1 if i else None, 'role': 'AXGroup',
             'subrole': '', 'labels': [], 'expanded': None} for i in range(512)], 'truncated': True}
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'QA_RUNTIME': tmp, 'QA_RELEASE_TAG': 'v14.11.8'}):
            run.spec_result({'id': CASE, 'title': 'stdio', 'action': 'inspect', 'expected': 'env_dump',
                             'status': 'failed', 'reason': 'tool-disclosure-not-unique',
                             'assertions': [], 'stdio_ax_observation': observation})
            receipt = json.loads((Path(tmp) / 'evidence/spec-results.json').read_text())
        self.assertEqual(receipt['cases'][0].get('stdio_ax_observation'), observation)
        self.assertEqual(receipt['cases'][0]['steps'][0]['status'], 'failed')

    def test_native_serialization_bounds_and_redacts_without_assuming_dialog_role(self):
        driver = (HERE / 'driver.swift').read_text()
        self.assertIn('// MARK: stdio AX observation', driver)
        helper = driver.split('// MARK: stdio AX observation\n')[1].split('// MARK: stdio tool readback')[0]
        source = '''import Foundation
 typealias AXUIElement = Int
 let app = 0
 func children(_ e: Int) -> [Int] { e == 0 ? [1, 2, 3] : (e >= 3 && e < 600 ? [e + 1] : []) }
 func role(_ e: Int) -> String { e == 1 || e == 2 ? "AXButton" : "AXGroup" }
 func subrole(_ e: Int) -> String { "" }
 func labels(_ e: Int) -> [String] { e == 1 || e == 2 ? ["Details", "SECRET"] : ["Environment names", "user text"] }
 func attr(_ e: Int, _ key: String) -> AnyObject? { key == "AXExpanded" && e == 2 ? NSNumber(value: false) : NSString(string: "ENV_SECRET") }
 let kAXExpandedAttribute = "AXExpanded"
'''
        source += helper + '\nprint(String(data: try! JSONSerialization.data(withJSONObject: stdioAXObservation()), encoding: .utf8)!)\n'
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'observation.swift'
            script.write_text(source)
            result = subprocess.run(['bash', HERE / 'tests/run-swift-replay.sh', script], text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        value = json.loads(result.stdout)
        self.assertTrue(value['truncated'])
        self.assertLessEqual(len(value['nodes']), 512)
        self.assertEqual(value['nodes'][1]['parent'], 0)
        self.assertEqual(value['nodes'][2]['expanded'], False)
        self.assertIsNone(value['nodes'][1]['expanded'])
        self.assertEqual(value['nodes'][1]['labels'], ['Details'])
        self.assertNotIn('SECRET', result.stdout)
        self.assertNotIn('user text', result.stdout)
        for node in value['nodes'][1:]:
            self.assertLess(node['parent'], node['index'])
