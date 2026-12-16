"""Bug #1453: an open disclosure with the wrong name fails the official case."""
import ast
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import journeys
import run
import test_stdio
from local_connector_navigation_test import swift_step

HERE = Path(__file__).resolve().parent
CASE = 'desktop-user-confirms-stdio-connector-in-local-workspace'


class StdioVerdictTest(unittest.TestCase):
    def test_native_readback_verdict_preserves_independent_official_assertions(self):
        driver = (HERE / 'driver.swift').read_text()
        fixture = (HERE / 'tests/stdio_details.swift').read_text()
        fixture = fixture.replace('struct Date {}', 'struct Date { func timeIntervalSince(_ other: Date) -> Double { 0 } }')
        helper = driver.split('// MARK: stdio tool readback\n')[1].split('// MARK: step execution')[0]
        start = driver.index('func execute(')
        dispatch = driver[start:driver.index('  case "attach":', start)]
        arm = '  case "stdio_tool_details":' + driver.split('  case "stdio_tool_details":')[1].split('\n  case ')[0]
        loop = driver[driver.index('var outcome = "completed"'):]
        step, = [s for s in journeys.by_id()[CASE].phases[0] if s['op'] == 'stdio_tool_details']
        source = fixture + driver[driver.index('let pressRoles:'):driver.index('// MARK: windows')] + helper + dispatch + arm
        source += '\n default: return (false, [:])\n }\n}\n'
        source += '\nlet registeredStep: [String: Any] = ' + swift_step(step) + '''
let stdioPrivateEvidence = true
func dismissUpdateAlertIfShown(force: Bool) {}
func writeTranscript(_ status: String, failed: [String: Any]?) {}
for scenario in 0..<4 {
  order = scenario == 2 ? ["connector-details"] : ["connector-details", "sheet", "tool-details"]
  works = scenario != 3; exact = scenario != 1; applicationDialog = true
  opened = false; presses = []; captures = [:]
  let script = [registeredStep]
  var steps: [[String: Any]] = []
''' + loop + '''
  print(outcome + "|" + presses.joined(separator: ",") + "|" + ((captures["tool_screen"] as? [String]) ?? []).joined(separator: ","))
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'verdict.swift'
            script.write_text(source)
            result = subprocess.run(['bash', HERE / 'tests/run-swift-replay.sh', script], text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        rows = result.stdout.splitlines()
        self.assertEqual(len(rows), 4)

        # Execute the runner's actual independent-readback branch, not a copied policy.
        tree = ast.parse((HERE / 'run.py').read_text())
        branch, = [node for node in ast.walk(tree) if isinstance(node, ast.If)
                   and ast.unparse(node.test).startswith('not blocked and ') and 'ctx.transcripts' in ast.unparse(node.test)]
        readbacks = compile(ast.Module(body=[branch], type_ignores=[]), str(HERE / 'run.py'), 'exec')
        expected = [('completed', 'passed', 7, 'tool-details'),
                    ('assertion_failed', 'failed', 7, 'tool-details'),
                    ('step_failed', 'inconclusive', 0, ''),
                    ('step_failed', 'inconclusive', 0, 'tool-details')]
        for row, (want_transcript, want_case, count, pressed) in zip(rows, expected):
            with self.subTest(expected=want_transcript, case=want_case, presses=pressed):
                status, actual_presses, labels = row.split('|')
                fixture = test_stdio.LocalCommandTest()
                fixture.setUp()
                ctx = fixture.ctx
                ctx.captures['tool_screen'] = labels.split(',') if labels else []
                ctx.transcripts = [{'status': status, 'failed_step': {'op': 'stdio_tool_details', 'index': 46}}]
                scope = dict(ctx=ctx, journey=journeys.by_id()[CASE], blocked=None, harness_error=None)
                exec(readbacks, scope)
                assertions = scope['assertions']
                verdict, reason = run.classify(ctx.transcripts, assertions, None, scope['harness_error'])
                with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'QA_RUNTIME': tmp, 'QA_RELEASE_TAG': 'v14.11.8'}):
                    run.spec_result(dict(id=CASE, title='stdio', action='inspect', expected='env_dump',
                                         status=verdict, reason=reason, assertions=assertions))
                    receipt = json.loads((Path(tmp) / 'evidence/spec-results.json').read_text())['cases'][0]
                self.assertEqual(receipt['steps'][0]['status'], want_case)
                self.assertEqual(status, want_transcript)
                self.assertEqual(actual_presses, pressed)
                actual = json.loads(receipt['steps'][0]['actual'])['assertions']
                self.assertEqual(len(actual), count)
                if count:
                    self.assertTrue(all(a['passed'] for a in actual[:-1]))
                    self.assertEqual(actual[-1]['passed'], want_case == 'passed')
                    self.assertEqual(actual[-1]['observed']['inspect'][0]['status'], 200)
                    self.assertEqual('env_dump' in actual[-1]['observed']['tool_screen'], want_case == 'passed')
