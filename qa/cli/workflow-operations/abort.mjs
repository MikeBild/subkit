import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export async function runRunningAbort({ check, cli, http, root, transform, workflow, calls, outbound, until, releaseHold }) {
  await check('cli-abort-running-workflow-retains-completed-checkpoint',
    'Abort during an in-flight connector call preserves a completed step and prevents the next receiver checkpoint.',
    async (row, observed) => {
      const id = await workflow(row, 'interrupt-active-dispatch', [
        transform('completed-first', 'readied'), outbound('held-request', '/hold'),
        outbound('must-not-send', '/after-hold'),
      ]);
      const launching = cli(row, ['workflows', 'run', id, '--follow']);
      try {
        await until(() => calls.some(call => call.path === '/hold'), Boolean);
        const current = await http(row, root + '?limit=20');
        const active = current.items.find(item => item.workflow_id === id);
        observed.before = active?.status;
        assert.equal(observed.before, 'running');
        const beforeSteps = await http(row, root + '/' + active.id + '/steps');
        observed.checkpointBefore = beforeSteps.items.find(step => step.step_key === 'completed-first');
        assert.equal(observed.checkpointBefore?.status, 'succeeded');
        assert.deepEqual(observed.checkpointBefore.output_preview, { checkpoint: 'readied' });
        const aborted = await cli(row, ['executions', 'abort', active.id]);
        assert.equal(aborted.exit, 0);
        releaseHold();
        const final = await until(() => http(row, root + '/' + active.id), value => value.status === 'aborted');
        const steps = await http(row, root + '/' + active.id + '/steps');
        observed.final = final.status;
        observed.steps = steps.items.map(item => ({ key: item.step_key, status: item.status, output: item.output_preview }));
        await launching;
        await delay(600);
        observed.receiver = calls.filter(call => ['/hold', '/after-hold'].includes(call.path));
        const completed = observed.steps.find(step => step.key === 'completed-first');
        assert.equal(completed?.status, 'succeeded');
        assert.deepEqual(completed.output, observed.checkpointBefore.output_preview);
        assert.equal(observed.steps.find(step => step.key === 'held-request')?.status, 'aborted');
        assert.deepEqual(observed.receiver, [{ path: '/hold' }]);
      } finally {
        releaseHold();
        await launching;
      }
    });

}

export async function runTerminalAbort({ check, cli, executionId, http, root, transform, workflow }) {
  await check('cli-abort-terminal-run-preserves-final-output',
    'A cancellation arriving after successful completion cannot overwrite the persisted result or terminal state.',
    async (row, observed) => {
      const report = '### Final dispatch\n\nReceipt accepted.';
      const id = await workflow(row, 'dont-abort-final-dispatch', [transform('report', 'complete')],
        undefined, undefined, { output_transform: '{"result_markdown": ' + JSON.stringify(report) + '}' });
      const start = await cli(row, ['workflows', 'run', id]);
      assert.equal(start.exit, 0);
      const run = executionId(start);
      const path = root + '/' + run;
      const before = await http(row, path);
      assert.equal(before.status, 'succeeded');
      assert.equal(before.result_markdown, report);
      const stop = await cli(row, ['executions', 'abort', run]);
      observed.refusal = { exit: stop.exit, output: stop.stdout + stop.stderr };
      const after = await http(row, path);
      observed.before = { status: before.status, report: before.result_markdown, finished: before.finished_at };
      observed.after = { status: after.status, report: after.result_markdown, finished: after.finished_at };
      assert.deepEqual(observed.after, observed.before);
      assert.equal(typeof stop.exit, 'number', 'CLI must launch successfully');
      assert.notEqual(stop.exit, 0, 'A finished execution must reject the abort command');
      assert.match(observed.refusal.output, /already succeeded(?: \(finished [^\r\n]+\))? - nothing to abort/i);
      assert.doesNotMatch(observed.refusal.output, /(?:^|\n)\s*aborted\s*(?:$|\n)|abort requested[^\r\n]*is being aborted/im, 'CLI must not report a successful abort for the completed run');
    });
}

export async function abortCase(id, expected, run, safe) {
  const row = { id, expected, cli: [], http: [], observed: {} };
  try {
    await run(row, row.observed);
    row.status = 'passed';
  } catch (error) {
    row.status = error instanceof assert.AssertionError ? 'failed' : 'blocked';
    row.actual = safe(error.message);
    row.reason = row.actual;
  }
  row.evidence = [id + '.json'];
  return row;
}
