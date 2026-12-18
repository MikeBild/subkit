"""Bug #1453: synthetic private text must not escape stdio evidence boundaries."""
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

HERE = Path(__file__).resolve().parent
CASE = 'desktop-user-confirms-stdio-connector-in-local-workspace'

class StdioPrivacyTest(unittest.TestCase):
    def test_official_receipt_filters_sheet_text_on_success_failure_and_timeout(self):
        for outcome in ('passed', 'failed', 'inconclusive'):
            with self.subTest(outcome=outcome):
                fixture = test_stdio.LocalCommandTest()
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
        fixture = 'var privacyCase = 0\n' + fixture.replace('0..<8', '0..<9').replace('works = scenario != 5', 'privacyCase = scenario; works = scenario != 5')
        fixture = fixture.replace('presses.append(e);', 'if privacyCase == 8 { return nil }; presses.append(e);')
        fixture = fixture.replace('func capture(_ name: String) -> String? { name }',
                                  'func capture(_ name: String) -> String? { print("UNSAFE_IMAGE"); return name }')
        fixture = fixture.replace('func visibleStrings(_ e: String) -> [String] { labels(e) }',
                                  'func visibleStrings(_ e: String) -> [String] { labels(e) + ["private-visible-" + String(privacyCase)] }')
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

    def test_transcript_boundary_and_capture_policy_cover_all_outcomes(self):
        driver = (HERE / 'driver.swift').read_text()
        labels = driver.split('func stdioLabels(')[1].split('// Deliberately separate')[0]
        helper = driver.split('// MARK: stdio transcript privacy\n')[1].split('// MARK: transcript output')[0]
        # Execute the real capture guard, before any platform-specific screenshot work.
        guard = driver.split('func capture(_ name: String, screen: Bool = false) -> URL? {')[1].split('  let output')[0]
        ocr_guard = driver.split('func ocrRegion(_ window: WindowInfo?) -> [OCRHit] {')[1].split('  let name')[0]
        source = 'func stdioLabels(' + labels + helper + '''
let stdioPrivateEvidence = true
var lastOCRObservations: [[String: Any]] = []
func capture() -> String? { GUARD
  print("UNSAFE_IMAGE"); return "image"
}
func ocrRegion() -> [String] { OCR_GUARD
  print("UNSAFE_OCR_IMAGE"); return []
}
for status in ["completed", "step_failed", "running"] {
  let sentinel = "private-transcript-" + status
  let payload: [String: Any] = ["status": status,
    "steps": [["op": "press", "ok": true, "detail": ["labels": [sentinel]]]],
    "failed_step": ["op": "wait_text", "ax_texts": [sentinel]],
    "harness_actions": [["button": sentinel]],
    "captures": ["dialog": ["synthetic command", sentinel], "save_screen": ["Not saved " + sentinel],
      "tool_screen": ["env_dump", sentinel], "unknown": sentinel, "before_pids": [], "allow_click": "synthetic-time"]]
  let safe = stdioTranscript(payload, command: "synthetic command")
  print(safe)
  _ = capture(); _ = ocrRegion()
  if !lastOCRObservations.isEmpty { print("UNSAFE_OCR_OBSERVATION") }
}
'''.replace('OCR_GUARD', ocr_guard).replace('GUARD', guard)
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / 'transcript.swift'
            script.write_text(source)
            result = subprocess.run(['bash', HERE / 'tests/run-swift-replay.sh', script], text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn('private-transcript-', result.stdout + result.stderr)
        self.assertNotIn('UNSAFE_', result.stdout + result.stderr)
        self.assertIn('synthetic command', result.stdout)
        self.assertIn('env_dump', result.stdout)
        self.assertIn('stdioTranscript(payload, command: stdioExpectedCommand)', driver)
        case = journeys.by_id()[CASE]
        self.assertEqual(run.driver_env(case)['QA_STDIO_PRIVATE_EVIDENCE'], '1')
        for sibling in journeys.by_id().values():
            if not sibling.local_stdio:
                self.assertNotIn('QA_STDIO_PRIVATE_EVIDENCE', run.driver_env(sibling))
