import copy
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import journeys


class LocalCommandTest(unittest.TestCase):
    def setUp(self):
        self.ctx = SimpleNamespace(
            captures={'tool_screen': ['Environment names', 'Name on the server', 'env_dump'], 'before_pids': [], 'allow_click': '2026-01-02T11:00:03.000Z',
                      'dialog': ['/bin/node /qa/env.mjs --start-journal /qa/starts']},
            stdio_command='/bin/node /qa/env.mjs --start-journal /qa/starts',
            stdio_starts=[{'ts': '2026-01-02T11:00:04.500Z', 'pid': 81, 'matches_args': True}],
            stdio_events=[], stdio_slug='qa-stdio-test')
        def event(second, action, **fields):
            return dict(ts=f'2026-01-02T11:00:0{second}.000Z', action=action, **fields)
        self.ctx.stdio_events = [
            event(0, 'connector.created', resource_id='c1', slug='qa-stdio-test'),
            event(0, 'request.completed', method='POST', path='/v1/connectors', status=201),
            event(1, 'request.completed', method='GET', path='/v1/connectors/c1', status=200),
            event(2, 'connector.health_changed', resource_id='c1', error_code='mcp_local_command_unconfirmed'),
            event(2, 'request.completed', method='POST', path='/v1/connectors/c1/mcp/inspect', status=502),
            event(4, 'connector.local_command_confirmed', resource_id='c1', actor_type='user'),
            event(4, 'request.completed', method='POST', path='/v1/connectors/c1/mcp/confirm-command', status=200),
            event(5, 'connector.mcp_handshake_ok', resource_id='c1'),
            event(5, 'request.completed', method='POST', path='/v1/connectors/c1/mcp/inspect', status=200),
        ]

    def passed(self, ctx):
        return all(item['passed'] for item in journeys.check_stdio_command(ctx))

    def test_ac1_and_ac7_command_state_process_and_approval_belong_to_this_connector(self):
        self.assertTrue(self.passed(self.ctx))
        for index in range(len(self.ctx.stdio_events)):
            with self.subTest(missing=self.ctx.stdio_events[index]):
                ctx = copy.deepcopy(self.ctx)
                del ctx.stdio_events[index]
                self.assertFalse(self.passed(ctx))
        for field, value in [('before_pids', [81]), ('dialog', ['some other command']),
                             ('tool_screen', []), ('tool_screen', ['Environment names']),
                             ('tool_screen', ['Environment names', 'Name on the server', 'env_dump_extra'])]:
            ctx = copy.deepcopy(self.ctx)
            ctx.captures[field] = value
            self.assertFalse(self.passed(ctx))
        for change in [{'ts': '2026-01-02T11:00:02.500Z'}, {'matches_args': False}]:
            ctx = copy.deepcopy(self.ctx)
            ctx.stdio_starts[0].update(change)
            self.assertFalse(self.passed(ctx))
        ctx = copy.deepcopy(self.ctx)
        ctx.stdio_events[-2]['resource_id'] = 'other'
        self.assertFalse(self.passed(ctx))
        ctx = copy.deepcopy(self.ctx)
        ctx.stdio_events[-1]['ts'] = '2026-01-02T11:00:03.500Z'
        self.assertFalse(self.passed(ctx))
        with patch.dict(os.environ, {'QA_FLIP_EXPECTATION': '1'}):
            self.assertFalse(self.passed(self.ctx))

    def test_tool_readback_requires_server_name_and_preserves_failed_request_diagnostics(self):
        ctx = copy.deepcopy(self.ctx)
        ctx.captures['tool_screen'] = ['Environment names']
        self.assertFalse(self.passed(ctx))
        ctx = copy.deepcopy(self.ctx)
        ctx.stdio_events[-1]['status'] = 502
        row = journeys.check_stdio_command(ctx)[-1]
        self.assertFalse(row['passed'])
        self.assertEqual(row['observed']['inspect_requests'][0]['status'], 502)
        self.assertEqual(row['observed']['tool_screen'], ['Environment names', 'Name on the server', 'env_dump'])

    def test_wizard_save_refusal_is_reported_before_any_confirmation_checks(self):
        self.ctx.captures = {"save_at": "2026-01-02T11:00:00.000Z",
                             "save_screen": ["Not saved: request validation failed", "Nothing was changed."]}
        self.ctx.stdio_events = [{"ts": "2026-01-02T11:00:01.000Z", "action": "request.completed",
                                  "method": "POST", "path": "/v1/connectors", "status": 400}]
        row, = journeys.check_stdio_command(self.ctx)
        self.assertFalse(row['passed'])
        self.assertEqual(row['observed']['requests'][0]['status'], 400)
        self.assertIn('Not saved', str(row['observed']['screen']))

    def test_nightly_checks_the_optional_chapter_at_the_signed_commit(self):
        from io import BytesIO
        from tempfile import TemporaryDirectory
        from urllib.error import HTTPError
        import expectations
        commit = 'a' * 40
        doc = '\n'.join(quote for _, _, quote in journeys.by_id()['desktop-user-confirms-stdio-connector-in-local-workspace'].basis)
        case = 'desktop-user-confirms-stdio-connector-in-local-workspace'
        with TemporaryDirectory() as d:
            root = Path(d)
            with patch('urllib.request.urlopen', return_value=BytesIO(doc.encode())) as fetch:
                checked = expectations.check(root, commit)
                self.assertNotIn(case, checked['skip'])
                self.assertEqual(fetch.call_args.args[0],
                                 f'https://raw.githubusercontent.com/MikeBild/subkit/{commit}/{journeys.LOCAL_SERVERS}')
            with patch('urllib.request.urlopen', side_effect=HTTPError('', 404, '', {}, None)):
                self.assertIn(case, expectations.check(root, commit)['skip'])
            with patch('urllib.request.urlopen', side_effect=HTTPError('', 503, '', {}, None)):
                with self.assertRaises(HTTPError):
                    expectations.check(root, commit)

    def test_native_form_command_identifies_a_runnable_fixture_without_private_paths(self):
        import run
        import json
        import subprocess
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            work = Path(d)
            ctx = SimpleNamespace(work=work, profile=work / 'profile')
            fields = run.stdio_fields(ctx)
            self.assertNotIn(str(work), fields['stdio_command'])
            self.assertNotIn(str(run.ROOT), fields['stdio_command'])
            self.assertIn(fields['stdio_slug'], fields['stdio_command'])
            subprocess.run([fields['node'], *ctx.stdio_args], cwd=work, input='', text=True, check=True)
            marker = json.loads((work / 'stdio-starts.jsonl').read_text())
            self.assertEqual(marker['argv'], ctx.stdio_args[1:])

    def test_desktop_save_failure_reaches_filing_with_the_visible_reason_and_log(self):
        import json
        import ledger
        from tempfile import TemporaryDirectory
        case = 'desktop-user-confirms-stdio-connector-in-local-workspace'
        self.ctx.captures = {'save_at': '1', 'save_screen': ['Not saved: request validation failed']}
        self.ctx.stdio_events = [{'ts': '2', 'action': 'request.completed', 'method': 'POST',
                                  'path': '/v1/connectors', 'status': 400}]
        with TemporaryDirectory() as d:
            run = Path(d)
            folder = run / 'journeys' / case
            folder.mkdir(parents=True)
            result = {'id': case, 'status': 'failed', 'reason': 'assertion failed',
                      'assertions': journeys.check_stdio_command(self.ctx)}
            (folder / 'result.json').write_text(json.dumps(result))
            (folder / 'phase-0-wizard-command-save.png').touch()
            (folder / 'stdio-engine.jsonl').write_text(json.dumps(self.ctx.stdio_events[0]) + '\n')
            doc, _ = ledger.desktop_documents(run, [result], {'run_url': '', 'run_id': '0'})
            candidate, = doc['candidates']
            self.assertTrue(any('HTTP 400' in text and 'Not saved' in text for text in candidate['actual']))
            self.assertEqual(candidate['attachments'], {'runtime_log': f'journeys/{case}/stdio-engine.jsonl'})
            self.assertIn(candidate['attachments']['runtime_log'], candidate['evidence_files'])

    def test_local_log_uses_only_the_run_window_and_keeps_public_probe_fields(self):
        import run
        import json
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            work = Path(d)
            ctx = SimpleNamespace(work=work, profile=work / 'profile',
                                  stdio_args=['/qa/env.mjs', '--start-journal', str(work / 'stdio-starts.jsonl')])
            log = ctx.profile / 'local/default/logs/engine.log'
            log.parent.mkdir(parents=True)
            lines = [
                {'ts': '1', 'action': 'request.completed', 'method': 'POST', 'status': 201, 'path': '/v1/connectors'},
                {'ts': '2', 'action': 'request.completed', 'method': 'POST', 'status': 200,
                 'path': '/cockpit/i/installation/api/v1/connectors/c1/test', 'trace_id': 'trace-a', 'secret': 'unused'},
                {'ts': '3', 'action': 'connector.health_changed', 'resource_id': 'c1',
                 'metadata': {'error_code': 'mcp_local_command_unconfirmed', 'private': 'unused'}},
                {'ts': '5', 'action': 'connector.created', 'resource_id': 'c2'},
            ]
            log.write_text(''.join(json.dumps(e) + '\n' for e in lines))
            (work / 'stdio-starts.jsonl').write_text(json.dumps({
                'started_at': '3', 'pid': 81, 'argv': ctx.stdio_args[1:], 'env_names': ['PATH']}) + '\n')
            run.collect_stdio_evidence(ctx, '2', '4')
            saved = (work / 'stdio-engine.jsonl').read_text()
            self.assertEqual([e['ts'] for e in ctx.stdio_events], ['2', '3'])
            self.assertEqual(ctx.stdio_events[0]['path'], '/v1/connectors/c1/test')
            self.assertIn('trace-a', saved)
            self.assertIn('mcp_local_command_unconfirmed', saved)
            self.assertNotIn('unused', saved)
            self.assertEqual(ctx.stdio_starts, [{'ts': '3', 'pid': 81, 'matches_args': True}])
