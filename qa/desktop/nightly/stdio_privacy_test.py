"""Bug #1453: synthetic private text must not escape stdio evidence boundaries."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import journeys
import run
from test_stdio import LocalCommandTest

HERE = Path(__file__).resolve().parent
CASE = 'desktop-user-confirms-stdio-connector-in-local-workspace'

class StdioPrivacyTest(unittest.TestCase):
    def test_official_receipt_filters_sheet_text_on_success_failure_and_timeout(self):
        for outcome in ('passed', 'failed', 'inconclusive'):
            with self.subTest(outcome=outcome):
                fixture = LocalCommandTest()
                fixture.setUp()
                sentinel = 'private-fixture-' + outcome
                fixture.ctx.captures['tool_screen'].append(sentinel)
                if outcome != 'passed':
                    fixture.ctx.captures['tool_screen'].remove('env_dump')
                assertions = journeys.check_stdio_command(fixture.ctx)
                self.assertEqual(assertions[-1]['passed'], outcome == 'passed')
                with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'QA_RUNTIME': tmp, 'QA_RELEASE_TAG': 'v14.11.8'}):
                    run.spec_result(dict(id=CASE, title='stdio', action='inspect', expected='env_dump',
                                         status=outcome, reason=outcome, assertions=assertions))
                    exported = (Path(tmp) / 'evidence/spec-results.json').read_text()
                self.assertNotIn(sentinel, exported)
                actual = json.loads(json.loads(exported)['cases'][0]['steps'][0]['actual'])
                observed = actual['assertions'][-1]['observed']
                self.assertEqual(observed['inspect'][0]['status'], 200)
                self.assertEqual('env_dump' in observed['tool_screen'], outcome == 'passed')

    def test_native_diagnostics_never_capture_images_or_arbitrary_labels(self):
        driver = (HERE / 'driver.swift').read_text()
        helper = driver.split('// MARK: stdio tool readback\n')[1].split('// MARK: step execution')[0]
        fixture = (HERE / 'tests/stdio_details.swift').read_text()
        fixture = fixture.replace('func capture(_ name: String) -> String? { name }',
                                  'func capture(_ name: String) -> String? { print("UNSAFE_IMAGE"); return name }')
        fixture = fixture.replace('func visibleStrings(_ e: String) -> [String] { labels(e) }',
                                  'func visibleStrings(_ e: String) -> [String] { labels(e) + ["private-visible"] }')
        fixture = fixture.replace('let (ok, _) = execute(registeredStep)',
                                  'let (ok, detail) = execute(registeredStep); print(detail); print(captures)')
        fixture = fixture.replace('["Details"] :', '["Details", "private-label"] :')
        source = fixture + driver[driver.index('let pressRoles:'):driver.index('// MARK: windows')] + helper
        source += '\nlet registeredStep: [String: Any] = [:]\nfunc execute(_ s: [String: Any]) -> (Bool, [String: Any]) { stdioToolDetails(0) }\nrunCases()\n'
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'privacy.swift'
            script.write_text(source)
            result = subprocess.run(['bash', HERE / 'tests/run-swift-replay.sh', script], text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        for sentinel in ('private-visible', 'private-label', 'UNSAFE_IMAGE'):
            self.assertNotIn(sentinel, result.stdout + result.stderr)
        self.assertIn('true|tool-details|true', result.stdout)
        self.assertIn('false|tool-details|false', result.stdout)
