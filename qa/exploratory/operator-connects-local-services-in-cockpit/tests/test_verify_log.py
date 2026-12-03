"""Unit tests for the Engine-log checks of the QA-11 Cockpit journeys (verify-log.py of
operator-connects-local-services-in-cockpit and operator-is-refused-plain-http-to-remote-address-in-cockpit)."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

EXPLORATORY = Path(__file__).resolve().parents[2]
JOURNEYS = ('operator-connects-local-services-in-cockpit', 'operator-is-refused-plain-http-to-remote-address-in-cockpit')


def load(journey):
    spec = importlib.util.spec_from_file_location('verify_log_' + journey.replace('-', '_'), EXPLORATORY / journey / 'verify-log.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def completed(ts, method, path, status):
    return json.dumps({'ts': ts, 'module': 'http', 'action': 'request.completed', 'method': method, 'path': path, 'status': status})


def invoked(ts, connector, result='success'):
    return json.dumps({'ts': ts, 'action': 'connector.invoked', 'resource_id': connector, 'result': result, 'reason': 'tool_invocation'})


CREATE = '/cockpit/i/x/api/v1/connectors'


class VerifyLogTest(unittest.TestCase):
    def run_check(self, journey, lines, http, tests=(), verdict='passed'):
        module = load(journey)
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            receipt = {'started': '2026-11-27T10:00:00Z', 'finished': '2026-11-27T11:00:00Z', 'http': http,
                       'cockpit_tests': list(tests), 'verdict_before_log_check': verdict, 'attempts': [{'id': journey, 'status': verdict}]}
            (out / 'qa-commit.txt').write_text('c' * 40 + '\n')
            (out / 'attempt.json').write_text(json.dumps(receipt))
            (out / 'engine.raw').write_text('\n'.join(lines) + '\n')
            module.main(out / 'engine.raw', out)
            return json.loads((out / 'result.json').read_text())

    def test_confirmed_calls_keep_the_verdict(self):
        for journey in JOURNEYS:
            result = self.run_check(journey, [completed('2026-11-27T10:01:00Z', 'POST', CREATE, 201),
                                              completed('2026-11-27T10:01:01Z', 'POST', CREATE + '/c1/test', 200),
                                              invoked('2026-11-27T10:01:01Z', 'c1')],
                                    [{'method': 'POST', 'path': CREATE, 'status': 201}, {'method': 'POST', 'path': CREATE + '/c1/test', 'status': 200}],
                                    [{'connector_id': 'c1', 'ok': True}])
            self.assertEqual(result['status'], 'passed', journey)
            self.assertEqual(result['attempts'][0]['status'], 'passed')

    def test_receipt_links_the_executed_cockpit_assertion_at_the_launcher_commit(self):
        assertions = {
            JOURNEYS[0]: 'C-5',
            JOURNEYS[1]: 'R-1',
            'operator-connects-local-mcp-server-with-sign-in-in-cockpit': 'C-6',
            'operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit': 'C-3',
        }
        for journey, assertion in assertions.items():
            with self.subTest(journey=journey):
                result = self.run_check(journey, [], [])
                proof = result['attempts'][0].get('source_proof', {})
                path = f'qa/exploratory/{journey}/decide.mjs'
                self.assertEqual(proof.get('path'), path)
                lines = (EXPLORATORY / journey / 'decide.mjs').read_text().splitlines()
                self.assertEqual(proof['excerpt'], lines[proof['line'] - 1].strip())
                self.assertIn(assertion, proof['excerpt'])
                self.assertEqual(proof['url'], f"https://github.com/MikeBild/subkit-qa/blob/{'c' * 40}/{path}#L{proof['line']}")

    def test_a_claimed_call_missing_from_the_log_is_inconclusive(self):
        for journey in JOURNEYS:
            result = self.run_check(journey, [], [{'method': 'POST', 'path': CREATE, 'status': 201}], verdict='failed')
            self.assertEqual(result['status'], 'inconclusive', journey)

    def test_a_call_outside_the_run_window_does_not_count(self):
        result = self.run_check(JOURNEYS[0], [completed('2026-11-27T12:00:00Z', 'POST', CREATE, 201)],
                                [{'method': 'POST', 'path': CREATE, 'status': 201}])
        self.assertEqual(result['status'], 'inconclusive')

    def test_a_test_without_its_audit_entry_is_inconclusive(self):
        result = self.run_check(JOURNEYS[0], [completed('2026-11-27T10:01:01Z', 'POST', CREATE + '/c1/test', 200),
                                              invoked('2026-11-27T10:01:01Z', 'c2'), invoked('2026-11-27T10:01:01Z', 'c1', 'failure')],
                                [{'method': 'POST', 'path': CREATE + '/c1/test', 'status': 200}], [{'connector_id': 'c1', 'ok': True}])
        self.assertEqual(result['status'], 'inconclusive')
        self.assertIn(['connector.invoked', 'c1'], result['engine_log_missing'])

    def test_an_unclaimed_connector_creation_is_inconclusive(self):
        for journey in JOURNEYS:
            result = self.run_check(journey, [completed('2026-11-27T10:01:00Z', 'POST', CREATE, 201),
                                              completed('2026-11-27T10:02:00Z', 'POST', '/v1/connectors', 201)],
                                    [{'method': 'POST', 'path': CREATE, 'status': 201}])
            self.assertEqual(result['status'], 'inconclusive', journey)
            self.assertEqual(result['engine_log_missing'], [['unclaimed connector creation', '/v1/connectors']])


if __name__ == '__main__':
    unittest.main()
