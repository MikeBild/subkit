"""verify-log.py of the OAuth journey keeps the Engine's own account of the sign-in in result.json."""
import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('verify_log', Path(__file__).resolve().parents[1] / 'verify-log.py')
verify_log = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify_log)


class SignInEventsTest(unittest.TestCase):
    def test_each_negative_connection_test_needs_its_own_error_audit_for_the_saved_connector(self):
        tests = [{'connector_id': 'c1', 'ok': False}, {'connector_id': 'c2', 'ok': False}]
        audits = [{'resource_id': 'c1', 'result': 'error'}, {'resource_id': 'c2', 'result': 'success'}]
        self.assertEqual(verify_log.missing_invocations(tests, audits), ['c2'])
        self.assertEqual(verify_log.missing_invocations(tests + [tests[0]], audits), ['c2', 'c1'])

    def test_keeps_egress_blocks_and_failed_starts_inside_the_window_without_other_fields(self):
        lines = [
            json.dumps({'ts': '2026-11-27T10:00:01Z', 'module': 'egress_guard', 'action': 'blocked', 'reason': 'private_ip_blocked',
                        'host': 'localhost', 'mode': 'strict', 'session_id': 'secret-session'}),
            json.dumps({'ts': '2026-11-27T10:00:02Z', 'module': 'mcp_oauth', 'action': 'authorize.failed', 'connector_id': 'c1',
                        'error_class': 'EgressBlockedError', 'error': 'private_ip_blocked: localhost'}),
            json.dumps({'ts': '2026-11-27T10:00:03Z', 'module': 'http', 'action': 'request.completed', 'status': 200}),
            json.dumps({'ts': '2026-11-27T11:00:00Z', 'module': 'egress_guard', 'action': 'blocked', 'host': 'late'}),
            'not json',
        ]
        kept = verify_log.sign_in_events(lines, '2026-11-27T10:00:00Z', '2026-11-27T10:59:59Z')
        self.assertEqual(kept, [
            {'ts': '2026-11-27T10:00:01Z', 'module': 'egress_guard', 'action': 'blocked', 'reason': 'private_ip_blocked', 'host': 'localhost', 'mode': 'strict'},
            {'ts': '2026-11-27T10:00:02Z', 'module': 'mcp_oauth', 'action': 'authorize.failed', 'connector_id': 'c1',
             'error_class': 'EgressBlockedError', 'error': 'private_ip_blocked: localhost'},
        ])


if __name__ == '__main__':
    unittest.main()
