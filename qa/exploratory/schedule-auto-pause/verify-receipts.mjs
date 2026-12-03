import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const root = process.env.QA_RUNTIME;
const origin = readFileSync(join(root, 'origin'), 'utf8').trim();
assert.equal(new URL(origin).hostname, '127.0.0.1');
const key = readFileSync(join(root, 'key'), 'utf8').trim();
const journal = readFileSync(join(root, 'journey.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
const find = name => journal.find(row => row.event === name);
const created = find('created');
assert.ok(created);
const sid = created.schedule.id;
const wid = created.workflow.id;
const runs = [...new Map(journal.filter(row => row.event === 'execution-receipt')
  .map(row => [row.execution.id, row])).values()];
const failures = runs.filter(row => row.execution.status === 'failed');
const paused = find('auto-pause-readback');
const noLaunch = find('next-paused-due-readback');
const recovered = find('recovery-readback');
const result = journal.findLast(row => row.event === 'result');
const summary = {
  case: 'next-schedule-auto-pause-repeated-failure',
  release: PIN.tag,
  status: result?.status ?? 'inconclusive',
  workflowId: wid,
  scheduleId: sid,
  failureRuns: failures.map(row => ({
    id: row.execution.id, occurrenceId: row.receipt.id, streak: row.terminalStreak,
    due_at: row.receipt.due_at, last_due_at: row.receipt.last_due_at,
    started_at: row.detail.started_at, finished_at: row.detail.finished_at,
    outcome: row.receipt.run_outcome, error: row.detail.outcome.error_code,
  })),
  executionDeltaAfterPause: noLaunch?.executionDelta,
  recoveryExecutionDelta: recovered?.executionDelta,
};

async function read(path) {
  const response = await fetch(origin + path, {
    headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

try {
  const [audit, events, authority] = await Promise.all([
    read('/v1/audit-log?resource_id=' + sid + '&limit=100'),
    read('/v1/events?type=schedule.auto_paused&limit=100'),
    read('/v1/workflows/' + wid + '/execution-authorities/' + created.authorityId),
  ]);
  summary.audit = audit.items;
  summary.events = events.items.filter(row => (row.payload ?? row.data)?.schedule_id === sid);
  summary.authority = authority;
  if (result?.status === 'passed') {
    assert.equal(failures.length, 5);
    assert.deepEqual(failures.map(row => row.terminalStreak), [1, 2, 3, 4, 5]);
    for (const failed of failures) {
      assert.equal(failed.detail.outcome.error_code, 'transform_error');
      assert.equal(failed.steps.items[0].error.message, 'QA_ORDER_VALIDATION_DECLINED');
      assert.equal(failed.receipt.schedule_id, sid);
      assert.equal(failed.receipt.run_outcome, 'failed');
      assert.equal(failed.execution.execution_authority_id, created.authorityId);
    }
    for (const [index, milliseconds] of [[2, 120000], [3, 360000]]) {
      assert.ok(Date.parse(failures[index + 1].detail.started_at) -
        Date.parse(failures[index].detail.finished_at) >= milliseconds);
    }
    assert.equal(paused.state.auto_pause.consecutive_failures, 5);
    assert.equal(noLaunch.executionDelta, 0);
    assert.ok(Date.parse(noLaunch.at) > Date.parse(noLaunch.due));
    assert.equal(recovered.executionDelta, 1);
    assert.equal(audit.items.filter(row =>
      row.action === 'schedule.paused' && row.actor_type === 'system' && row.result === 'success').length, 1);
    assert.equal(summary.events.length, 1);
    assert.equal(summary.events[0].payload.paused_reason, 'repeated_failures');
    assert.equal(summary.events[0].payload.consecutive_failures, 5);
  }
} finally {
  writeFileSync(join(root, 'receipt-summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
}
