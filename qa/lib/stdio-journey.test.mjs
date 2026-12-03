import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertionSource, auditConfirmedThenStarted, changeDeviation, decideIdleRestart, decideSecondPersonConfirms, decideCockpitDialog, decideConfirmationGate, envNamesIn, processesOf } from './stdio-journey.mjs';

test('an assertion in the shared harness uses its repository path at the recorded QA commit', () => {
  const results = mkdtempSync(join(tmpdir(), 'stdio-proof-'));
  try {
    writeFileSync(join(results, 'qa-commit.txt'), 'a'.repeat(40));
    const proof = assertionSource(new URL('./stdio-journey.mjs', import.meta.url), 'return gated && shown', results);
    assert.equal(proof.path, 'qa/lib/stdio-journey.mjs');
    assert.equal(proof.url, 'https://github.com/MikeBild/subkit-qa/blob/' + 'a'.repeat(40) + '/' + proof.path + '#L' + proof.line);
  } finally { rmSync(results, { recursive: true }); }
});

const LINE = '/usr/bin/node /repo/qa/lib/fixtures/env-dump-mcp.mjs qa-stdio-1';
test('processesOf counts only processes whose arguments are exactly the command line', () => {
  const ps = ['  PID ARGS', ' 11 ' + LINE, ' 12 /bin/bash -c grep ' + LINE, ' 13 ' + LINE + ' extra', ' 14 ' + LINE].join('\n');
  assert.deepEqual(processesOf(ps, LINE), [11, 14]);
});
test('envNamesIn finds env_names anywhere in a tool result, also inside a JSON text block', () => {
  assert.deepEqual(envNamesIn({ output: { structuredContent: { env_names: ['PATH'] } } }), ['PATH']);
  assert.deepEqual(envNamesIn({ content: [{ type: 'text', text: '{"pid":1,"env_names":["HOME","PATH"]}' }] }), ['HOME', 'PATH']);
  assert.equal(envNamesIn({ content: [] }), null);
});
const HASH = 'a'.repeat(64);
const audit = [{ action: 'connector.mcp_handshake_ok', ts: '2' }, { action: 'connector.local_command_confirmed', ts: '1', actor_id: 'u1' }];
test('auditConfirmedThenStarted needs the confirmation by the person before a handshake', () => {
  assert.equal(auditConfirmedThenStarted(audit, 'u1'), true);
  assert.equal(auditConfirmedThenStarted(audit, 'u2'), false);
  assert.equal(auditConfirmedThenStarted(audit.slice(1), 'u1'), false);
  assert.equal(auditConfirmedThenStarted([audit[1], { ...audit[0], ts: '0' }], 'u1'), false);
});
const gate = {
  before: { processes: [], starts: 0, health_error_code: 'mcp_local_command_unconfirmed', confirmed_command_hash: null, call_status: 502 },
  shown: { status: 409, code: 'mcp_local_command_changed', command_line: LINE, command_hash: HASH },
  expected_command_line: LINE,
  confirm: { status: 200, already_confirmed: false, command_hash: HASH },
  confirmer_id: 'u1',
  after: { confirmed_command_hash: HASH, call_status: 200, execution_status: 'succeeded', env_names: ['HOME', 'PATH', 'QA_STDIO_MARKER'], marker_env_names: ['HOME', 'PATH', 'QA_STDIO_MARKER'], starts: 1 },
  audit,
};
test('decideConfirmationGate passes the documented gate and fails each single deviation', () => {
  assert.equal(decideConfirmationGate(gate), 'passed');
  assert.equal(decideConfirmationGate(gate, 'starts_unconfirmed'), 'failed');
  const deviate = (path, value) => { const o = structuredClone(gate); const keys = path.split('.'); keys.slice(0, -1).reduce((x, k) => x[k], o)[keys.at(-1)] = value; return o; };
  for (const [path, value] of [['before.starts', 1], ['before.processes', [9]], ['before.call_status', 200], ['shown.command_line', 'node other'],
    ['confirm.status', 403], ['after.env_names', ['PATH', 'MASTER_KEY']], ['after.marker_env_names', ['DATABASE_URL', 'PATH']],
    ['after.env_names', null], ['after.starts', 0], ['after.execution_status', 'failed'], ['audit', []], ['after.confirmed_command_hash', null], ['confirmer_id', 'u9']]) {
    assert.equal(decideConfirmationGate(deviate(path, value)), 'failed', path);
  }
  assert.equal(decideConfirmationGate(deviate('before.starts', 1), 'starts_unconfirmed'), 'passed');
});
const editFields = ['args', 'env', 'cwd', 'command'];
const hashes = 'abcde'.split('').map(char => char.repeat(64));
const change = {
  first: { hash: HASH, confirm_status: 200, call_status: 200, starts: 1 },
  changes: editFields.map((field, i) => ({
    field, previous_hash: hashes[i], starts_before: i + 1, call_status: 502, starts_after: i + 1,
    readback: { confirmed_command_hash: null, health_error_code: 'mcp_local_command_unconfirmed' },
    old_hash_confirm: { status: 409, code: 'mcp_local_command_changed', command_hash: hashes[i + 1] },
    reconfirm: { status: 200, already_confirmed: false, hash: hashes[i + 1],
      readback_hash: hashes[i + 1], call_status: 200, starts: i + 2 },
  })),
};
test('AC-3: each field is edited on a freshly confirmed, runnable connector', () => {
  assert.equal(changeDeviation(change), null);
  assert.ok(changeDeviation(change, 'confirmation_carried'));
  const deviate = action => { const o = structuredClone(change); action(o); return o; };
  for (const action of [
    o => { o.first.confirm_status = 403; },
    o => { o.changes[1].previous_hash = HASH; },
    o => { o.changes[2].call_status = 200; },
    o => { o.changes[2].starts_after++; },
    o => { o.changes[1].old_hash_confirm.command_hash = o.changes[1].previous_hash; },
    o => { o.changes[2].readback.health_error_code = 'other'; },
    o => { o.changes[2].readback.confirmed_command_hash = hashes[2]; },
    o => { o.changes[1].reconfirm.call_status = 502; },
    o => { o.changes[2].reconfirm.readback_hash = hashes[1]; },
    o => { o.changes[3].reconfirm.starts = o.changes[3].starts_before; },
    o => { o.changes.pop(); },
  ]) assert.ok(changeDeviation(deviate(action)));
});
const multi = {
  auto: { create_status: 201, call_status: 502, call_code: 'mcp_handshake_failed', health_error_code: 'mcp_stdio_disabled', starts: 0 },
  on: { setting: 'on' },
  creator_confirm: { status: 403, code: 'mcp_local_command_self_confirmation' },
  member_confirm: { status: 403 },
  starts_before_second: 0,
  second_confirm: { status: 200, already_confirmed: false },
  readback: { confirmed_by: 'admin-b' }, second_admin_id: 'admin-b',
  call: { status: 200, starts: 1 },
};
test('decideSecondPersonConfirms: refused for the creator and a member, confirmed by a second admin, gated by the setting', () => {
  assert.equal(decideSecondPersonConfirms(multi), 'passed');
  assert.equal(decideSecondPersonConfirms(multi, 'creator_confirms'), 'failed');
  const deviate = (path, value) => { const o = structuredClone(multi); const keys = path.split('.'); keys.slice(0, -1).reduce((x, k) => x[k], o)[keys.at(-1)] = value; return o; };
  for (const [path, value] of [['auto.starts', 1], ['auto.call_status', 200], ['auto.health_error_code', 'mcp_local_command_unconfirmed'],
    ['creator_confirm.status', 200], ['creator_confirm.code', 'forbidden'], ['member_confirm.status', 200], ['starts_before_second', 1],
    ['second_confirm.status', 403], ['readback.confirmed_by', 'admin-a'], ['call.status', 502], ['call.starts', 0], ['on.setting', 'auto']]) {
    assert.equal(decideSecondPersonConfirms(deviate(path, value)), 'failed', path);
  }
  assert.equal(decideSecondPersonConfirms(deviate('creator_confirm.status', 200), 'creator_confirms'), 'passed');
});
const idle = {
  hash: HASH,
  first: { call_status: 200, execution_status: 'succeeded', starts: 1, pid: 41, alive_after_call: [41] },
  idle: { alive: [], waited_ms: 6000 },
  second: { call_status: 200, execution_status: 'succeeded', starts: 2, pid: 57 },
  readback: { confirmed_command_hash: HASH }, confirmations: 1,
};
test('decideIdleRestart: the idle process is gone, the next call starts a new one on the same confirmation', () => {
  assert.equal(decideIdleRestart(idle), 'passed');
  assert.equal(decideIdleRestart(idle, 'needs_reconfirm'), 'failed');
  const deviate = (path, value) => { const o = structuredClone(idle); const keys = path.split('.'); keys.slice(0, -1).reduce((x, k) => x[k], o)[keys.at(-1)] = value; return o; };
  for (const [path, value] of [['first.alive_after_call', []], ['idle.alive', [41]], ['second.call_status', 502], ['second.execution_status', 'failed'],
    ['second.starts', 1], ['second.pid', 41], ['readback.confirmed_command_hash', null], ['confirmations', 2]]) {
    assert.equal(decideIdleRestart(deviate(path, value)), 'failed', path);
  }
  assert.equal(decideIdleRestart(deviate('second.execution_status', 'failed'), 'needs_reconfirm'), 'passed');
});
const DIALOG_LINE = 'cd /run/qa && QA_STDIO_MARKER=… QA_STDIO_TOKEN=… ' + LINE;
const dialog = {
  shown: { status: 409, code: 'mcp_local_command_changed', command_line: LINE, command_hash: HASH },
  env: { QA_STDIO_MARKER: '/run/qa/starts.jsonl', QA_STDIO_TOKEN: 'qa-token-123' }, cwd: '/run/qa',
  banner: { line: DIALOG_LINE }, dialog: { line: DIALOG_LINE, starts: 0, processes: [] },
  before_allow: { starts: 0, processes: [] },
  after: { dialog_closed: true, confirmed_command_hash: HASH, starts: 1 },
  confirmer_id: 'u1', audit,
};
test('decideCockpitDialog: the dialog shows program, args, env names and folder, nothing starts before Allow', () => {
  assert.equal(decideCockpitDialog(dialog), 'passed');
  assert.equal(decideCockpitDialog(dialog, 'starts_on_open'), 'failed');
  const deviate = (path, value) => { const o = structuredClone(dialog); const keys = path.split('.'); keys.slice(0, -1).reduce((x, k) => x[k], o)[keys.at(-1)] = value; return o; };
  for (const [path, value] of [['dialog.line', 'cd /run/qa && QA_STDIO_MARKER=… QA_STDIO_TOKEN=… /usr/bin/node /repo/qa/lib/fixtures/env-dump-mcp.mjs'],
    ['dialog.line', 'QA_STDIO_MARKER=… QA_STDIO_TOKEN=… ' + LINE], ['dialog.line', 'cd /run/qa && QA_STDIO_MARKER=… ' + LINE],
    ['dialog.line', 'cd /run/qa && QA_STDIO_MARKER=… QA_STDIO_TOKEN=qa-token-123 ' + LINE], ['dialog.line', null],
    ['banner.line', null], ['dialog.starts', 1], ['dialog.processes', [7]], ['before_allow.starts', 1],
    ['after.dialog_closed', false], ['after.confirmed_command_hash', null], ['after.starts', 0], ['audit', []], ['shown.status', 200]]) {
    assert.equal(decideCockpitDialog(deviate(path, value)), 'failed', path + ' ' + value);
  }
  assert.equal(decideCockpitDialog(deviate('dialog.starts', 1), 'starts_on_open'), 'passed');
});
