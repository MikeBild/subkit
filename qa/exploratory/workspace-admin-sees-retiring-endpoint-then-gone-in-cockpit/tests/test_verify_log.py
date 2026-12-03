"""Unit tests for the Engine-log checks of the QA-12 journeys (verify-log.py of each journey in JOURNEYS)."""
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

EXPLORATORY = Path(__file__).resolve().parents[2]
JOURNEYS = ('workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit', 'workspace-admin-sees-retirement-boundaries-in-cockpit',
            'workspace-admin-snoozes-and-restores-an-entry-in-step', 'workspace-admin-sees-one-overview-refresh-per-event-burst')
T0, T1, T2 = '2026-11-28T01:00:00.000Z', '2026-11-28T01:00:01.000Z', '2026-11-28T01:00:09.000Z'


def load(journey):
    spec = importlib.util.spec_from_file_location('verify_log_' + journey.replace('-', '_'), EXPLORATORY / journey / 'verify-log.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def completed(ts, method, path, status):
    return json.dumps({'ts': ts, 'module': 'http', 'action': 'request.completed', 'method': method, 'path': path, 'status': status})


def receipt(verdict='passed'):
    return {'started': T0, 'finished': T2, 'verdict_before_log_check': verdict,
            'http': [{'method': 'POST', 'path': '/v1/connectors', 'status': 201}, {'method': 'GET', 'path': '/v1/attention', 'status': 200}],
            'browser': [{'method': 'GET', 'path': '/v1/identity/login/callback', 'status': 302, 'trace_id': 'oidc'},
                        {'method': 'GET', 'path': '/v1/attention', 'status': 200, 'trace_id': 'overview'}],
            'runs': [{'execution_id': 'e-1'}], 'attempts': [{'id': 'x', 'status': verdict}]}


def dict_line(path, status, trace):
    return json.dumps(dict(json.loads(completed(T1, 'POST', path, status)), trace_id=trace))


LOG = [completed(T1, 'POST', '/v1/connectors', 201), completed(T1, 'GET', '/v1/attention', 200),
       json.dumps({'ts': T1, 'action': 'execution.started', 'execution_id': 'e-1'}),
       json.dumps(dict(json.loads(completed(T1, 'GET', '/v1/identity/login/callback', 302)), trace_id='oidc')),
       json.dumps(dict(json.loads(completed(T1, 'GET', '/v1/attention', 200)), trace_id='overview'))]


class VerifyLogTest(unittest.TestCase):
    def judge(self, journey, lines, claim):
        module = load(journey)
        events, executions = module.engine_events(lines, claim['started'], claim['finished'])
        return module.judge(claim, events, executions)

    def test_confirmed_run_keeps_its_verdict(self):
        for journey in JOURNEYS:
            for verdict in ('passed', 'failed'):
                self.assertEqual(self.judge(journey, LOG, receipt(verdict))[0], verdict, journey)

    def test_a_claimed_call_missing_in_the_log_is_inconclusive(self):
        for journey in JOURNEYS:
            verdict, missing, _ = self.judge(journey, LOG[1:], receipt())
            self.assertEqual(verdict, 'inconclusive', journey)
            self.assertIn(['POST', '/v1/connectors', 201], missing)

    def test_a_call_outside_the_run_window_does_not_count(self):
        for journey in JOURNEYS:
            late = [completed('2026-11-28T01:00:10.000Z', 'POST', '/v1/connectors', 201)] + LOG[1:]
            self.assertEqual(self.judge(journey, late, receipt())[0], 'inconclusive', journey)

    def test_an_unclaimed_execution_or_connector_creation_is_inconclusive(self):
        for journey in JOURNEYS:
            extra_run = LOG + [json.dumps({'ts': T1, 'action': 'step.completed', 'execution_id': 'e-2'})]
            self.assertIn(['unclaimed execution', 'e-2'], self.judge(journey, extra_run, receipt())[1])
            extra_create = LOG + [completed(T1, 'POST', '/v1/connectors', 201)]
            self.assertEqual(self.judge(journey, extra_create, receipt())[0], 'inconclusive', journey)

    def test_a_claimed_execution_missing_in_the_log_is_inconclusive(self):
        for journey in JOURNEYS:
            verdict, missing, _ = self.judge(journey, LOG[:2], receipt())
            self.assertEqual(verdict, 'inconclusive')
            self.assertIn(['execution_id', 'e-1'], missing)

    def test_an_inconclusive_journey_stays_inconclusive(self):
        for journey in JOURNEYS:
            self.assertEqual(self.judge(journey, LOG, receipt('inconclusive'))[0], 'inconclusive')

    def test_snooze_receipt_requires_each_cockpit_and_mcp_request(self):
        claim = receipt()
        path = '/cockpit/i/isolated/api/v1/attention/unsnooze'
        claim['cockpit_actions'] = [{'method': 'POST', 'path': path, 'status': 200, 'trace_id': 'restore'}]
        claim['mcp'] = [{'http': 200, 'traceId': 'mcp-1'}, {'http': 200, 'traceId': 'mcp-2'}]
        calls = [dict(json.loads(completed(T1, 'POST', p, 200)), trace_id=trace)
                 for p, trace in [(path, 'restore'), ('/mcp', 'mcp-1'), ('/mcp', 'mcp-2')]]
        module = load(JOURNEYS[2])
        direct, executions = module.engine_events(LOG, T0, T2)
        self.assertEqual(module.judge(claim, direct + calls, executions)[0], 'passed')
        for i in range(len(calls)):
            with self.subTest(missing=calls[i]['trace_id']):
                self.assertEqual(module.judge(claim, direct + calls[:i] + calls[i + 1:], executions)[0], 'inconclusive')
        calls[2]['trace_id'] = 'another-mcp-request'
        self.assertEqual(module.judge(claim, direct + calls, executions)[0], 'inconclusive')

    def test_overview_and_oidc_callback_are_independently_confirmed(self):
        for journey in JOURNEYS:
            for drop in (-2, -1):
                self.assertEqual(self.judge(journey, [e for e in LOG if e != LOG[drop]], receipt())[0], 'inconclusive')
            claim = receipt()
            claim['browser'] = []
            self.assertEqual(self.judge(journey, LOG, claim)[0], 'inconclusive')

    def test_legacy_browser_action_without_a_route_is_unconfirmed(self):
        claim = receipt()
        claim['cockpit_actions'] = [{'action': 'show again', 'status': 200}]
        self.assertEqual(self.judge(JOURNEYS[2], LOG, claim)[0], 'inconclusive')

    def test_claimed_cockpit_event_stream_requires_its_engine_request(self):
        claim = receipt()
        claim['browser'].append({'method': 'GET', 'path': '/v1/cockpit/events/stream', 'status': 200})
        self.assertEqual(self.judge(JOURNEYS[3], LOG, claim)[0], 'inconclusive')

    def test_an_mcp_receipt_without_its_trace_cannot_be_matched_to_another_request(self):
        claim = receipt()
        claim['mcp'] = [{'http': 200, 'method': 'tools/call'}]
        raw = LOG + [completed(T1, 'POST', '/mcp', 200)]
        self.assertEqual(self.judge(JOURNEYS[2], raw, claim)[0], 'inconclusive')

    def test_a_failed_overview_refresh_is_a_deviation(self):
        # Round-2 acceptance S-11: a counted refresh answered 500 in the browser and in the Engine log.
        for journey in JOURNEYS:
            for status in (500, 503, 401):
                with self.subTest(journey=journey, status=status):
                    claim = receipt()
                    claim['browser'][1]['status'] = status
                    lines = LOG[:-1] + [json.dumps(dict(json.loads(completed(T1, 'GET', '/v1/attention', status)), trace_id='overview'))]
                    verdict, missing, _ = self.judge(journey, lines, claim)
                    self.assertEqual(verdict, 'failed')
                    self.assertEqual(missing, [])
                    module = load(journey)
                    events, _ = module.engine_events(lines, T0, T2)
                    self.assertIn(['unsuccessful request', 'GET', '/v1/attention', status], sys.modules['attention_log'].unsuccessful_calls(claim, events))

    def test_a_server_error_in_any_claim_or_in_the_engine_log_is_a_deviation(self):
        module = load(JOURNEYS[2])
        claim = receipt()
        claim['http'][1]['status'] = 500
        lines = [LOG[0], completed(T1, 'GET', '/v1/attention', 500), *LOG[2:]]
        events, executions = module.engine_events(lines, T0, T2)
        self.assertEqual(module.judge(claim, events, executions)[0], 'failed')
        claim = receipt()
        claim['mcp'] = [{'http': 502, 'traceId': 'mcp-1'}]
        events, executions = module.engine_events(LOG + [dict_line('/mcp', 502, 'mcp-1')], T0, T2)
        self.assertEqual(module.judge(claim, events, executions)[0], 'failed')
        # An Engine 5xx nobody claimed still counts: the server failed during the normal flow.
        events, executions = module.engine_events(LOG + [completed(T1, 'GET', '/v1/settings', 500)], T0, T2)
        self.assertEqual(module.judge(receipt(), events, executions)[0], 'failed')

    def test_an_expected_client_error_outside_the_overview_keeps_the_verdict(self):
        module = load(JOURNEYS[2])
        claim = receipt()
        claim['http'].append({'method': 'POST', 'path': '/v1/attention/snooze', 'status': 422})
        events, executions = module.engine_events(LOG + [completed(T1, 'POST', '/v1/attention/snooze', 422)], T0, T2)
        self.assertEqual(module.judge(claim, events, executions)[0], 'passed')

    def test_main_writes_result_with_the_source_proof_line(self):
        commit = subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True, cwd=EXPLORATORY).stdout.strip()
        for journey in JOURNEYS:
            module = load(journey)
            with tempfile.TemporaryDirectory() as temp:
                out = Path(temp)
                (out / 'qa-commit.txt').write_text(commit + '\n')
                (out / 'attempt.json').write_text(json.dumps(receipt()))
                (out / 'engine.raw').write_text('\n'.join(LOG) + '\n')
                module.main(out / 'engine.raw', out)
                result = json.loads((out / 'result.json').read_text())
                self.assertEqual(result['status'], 'passed')
                proof = result['attempts'][0]['source_proof']
                self.assertTrue(proof['excerpt'].startswith(module.PROOF_PREFIX), journey)
                self.assertTrue(proof['path'].endswith(journey + '/decide.mjs'))


if __name__ == '__main__':
    unittest.main()
