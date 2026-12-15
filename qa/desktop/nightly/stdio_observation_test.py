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
            {'index': i, 'parent': i - 1, 'role': 'AXGroup',
             'subrole': '', 'labels': [], 'expanded': 'unknown'} for i in range(512)], 'truncated': True}
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'QA_RUNTIME': tmp, 'QA_RELEASE_TAG': 'v14.11.8'}):
            run.spec_result({'id': CASE, 'title': 'stdio', 'action': 'inspect', 'expected': 'env_dump',
                             'status': 'failed', 'reason': 'tool-disclosure-not-unique',
                             'assertions': [], 'stdio_ax_observation': observation})
            receipt = json.loads((Path(tmp) / 'evidence/spec-results.json').read_text())
        self.assertEqual(receipt['cases'][0].get('stdio_ax_observation'), observation)
        self.assertEqual(receipt['cases'][0]['steps'][0]['status'], 'failed')

    def test_native_serialization_bounds_and_redacts_without_assuming_dialog_role(self):
        driver = (HERE / 'driver.swift').read_text()
        self.assertTrue('// MARK: stdio AX observation' in driver, "missing native observation")
        helper = driver.split('// MARK: stdio AX observation\n')[1].split('// MARK: stdio tool readback')[0]
        source = '''
 typealias AXUIElement = Int
 func appWindows() -> [Int] { [0] }
 var wide = false
 func children(_ e: Int) -> [Int] { e == 0 ? (wide ? Array(1...700) : [1, 2, 3]) : (e >= 3 && e < 600 ? [e + 1] : []) }
 func role(_ e: Int) -> String { e == 1 || e == 2 ? "AXButton" : "AXGroup" }
 func subrole(_ e: Int) -> String { e == 3 ? "AXDialog" : "" }
 func visibleStrings(_ e: Int) -> [String] { e == 1 || e == 2 ? ["Details", "SECRET"] : ["Environment names", "Environment names PRIVATE_DESCRIPTION", "user text"] }
 func attr(_ e: Int, _ key: String) -> Any? { key == "AXExpanded" && e == 2 ? false : (key == "AXExpanded" && e == 4 ? true : "ENV_SECRET") }
 let kAXExpandedAttribute = "AXExpanded"
'''
        arm = driver.split('  case "stdio_ax_observation":')[1].split('\n  case ')[0]
        source += helper + '\nvar captures: [String: Any] = [:]\nfunc observe() -> (Bool, [String: Any]) {' + arm + '\n}\n'
        source += r'''
// Test transport only; receipt JSON is exercised through run.spec_result below.
let (ok, _) = observe()
precondition(ok)
precondition(((captures["stdio_ax_observation"] as! [String: Any])["nodes"] as! [[String: Any]])[0]["synthetic_title_prefix"] as! Bool)
let observation = captures["stdio_ax_observation"] as! [String: Any]
precondition(Set(observation.keys) == Set(["schema_version", "nodes", "truncated"]))
wide = true
let broad = stdioAXObservation()
precondition((broad["nodes"] as! [[String: Any]]).count == 512)
precondition(broad["truncated"] as! Bool)
print(observation["truncated"]!)
for node in observation["nodes"] as! [[String: Any]] {
  precondition(Set(node.keys) == Set(["index", "parent", "role", "subrole", "labels", "synthetic_title_prefix", "expanded"]))
  print("\(node["index"]!)|\(node["parent"]!)|\(node["role"]!)|\(node["subrole"]!)|\((node["labels"] as! [String]).joined(separator: ","))|\(node["expanded"]!)")
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'observation.swift'
            script.write_text(source)
            result = subprocess.run(['bash', HERE / 'tests/run-swift-replay.sh', script], text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        lines = result.stdout.splitlines()
        value = {'truncated': lines[0] == 'true', 'nodes': []}
        for line in lines[1:]:
            index, parent, role, subrole, labels, expanded = line.split('|')
            value['nodes'].append({'index': int(index), 'parent': int(parent), 'role': role,
                                   'subrole': subrole, 'labels': labels.split(',') if labels else [],
                                   'expanded': {'true': True, 'false': False}.get(expanded, expanded)})
        self.assertTrue(value['truncated'])
        self.assertLessEqual(len(value['nodes']), 512)
        self.assertEqual(value['nodes'][1]['parent'], 0)
        self.assertEqual(value['nodes'][4]['parent'], 3)
        self.assertEqual(value['nodes'][1]['role'], 'AXButton')
        self.assertEqual(value['nodes'][3]['subrole'], 'AXDialog')
        self.assertEqual(value['nodes'][4]['expanded'], True)
        self.assertEqual(value['nodes'][2]['expanded'], False)
        self.assertEqual(value['nodes'][1]['expanded'], 'unknown')
        self.assertEqual(value['nodes'][1]['labels'], ['Details'])
        self.assertNotIn('SECRET', result.stdout)
        self.assertNotIn('PRIVATE_DESCRIPTION', result.stdout)
        self.assertNotIn('user text', result.stdout)
        for node in value['nodes'][1:]:
            self.assertLess(node['parent'], node['index'])
