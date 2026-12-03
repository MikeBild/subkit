import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export async function runResultsAndRules({ check, cli, connector, executionId,
  http, root, transform, until, workflow }) {
  async function launch(row, id, extra = []) {
    const result = await cli(row, ['workflows', 'run', id, ...extra]);
    assert.equal(result.exit, 0);
    return executionId(result);
  }
  await check('cli-reopen-transformed-business-output',
    'A fresh executions result invocation returns the final transformed report that the Engine persisted for the chosen run.',
    async (row, observed) => {
      const final = '### Dispatch invoice\n\nNet: 43 units';
      const id = await workflow(row, 'close-dispatch-ledger', [transform('raw', 'unformatted-ledger')],
        undefined, undefined, { output_transform: '{"result_markdown": ' + JSON.stringify(final) + '}' });
      const run = await launch(row, id);
      const detail = await http(row, root + '/' + run);
      const steps = await http(row, root + '/' + run + '/steps');
      const result = await cli(row, ['executions', 'result', run, '--json']);
      observed.status = detail.status;
      observed.persistedReport = detail.result_markdown;
      observed.stepOutput = steps.items.at(-1)?.output_preview;
      observed.cliExit = result.exit;
      observed.cliOutput = JSON.parse(result.stdout);
      assert.equal(observed.status, 'succeeded');
      assert.equal(observed.persistedReport, final);
      assert.equal(observed.cliExit, 0);
      assert.equal(observed.cliOutput?.result_markdown, final);
    });

  await check('cli-rule-severity-filters-matching-workflow-events',
    'A wildcard execution rule delivers the failed workflow event at its error floor and omits the successful info event.',
    async (row, observed) => {
      const ruleResult = await cli(row, ['notifications', 'rules', 'create', '--event', 'execution.*',
        '--workspace-id', '_cli', '--channel-id', '_inbox', '--name', 'Dispatch failure threshold', '--severity', 'error']);
      assert.equal(ruleResult.exit, 0);
      const { id: rule } = JSON.parse(ruleResult.stdout);
      const rulePath = '/v1/notifications/rules';
      const saved = (await http(row, rulePath)).items.find(item => item.id === rule);
      observed.rule = saved && { id: saved.id, event: saved.event_pattern, severity: saved.severity };
      const ok = await workflow(row, 'severity-control-ok', [transform('report', 'ok')]);
      const failure = await workflow(row, 'severity-control-failed', [{ id: 'fail', kind: 'transform',
        language: 'javascript', expression: 'throw new Error("synthetic dispatch failure");' }]);
      const launchHttp = async workflowId => http(row, root, 200, {
        source: 'saved', workflow_id: workflowId, input: {}, request_source: 'api',
      });
      const good = await launchHttp(ok);
      const bad = await launchHttp(failure);
      observed.runs = [{ id: good.execution_id, status: good.status }, { id: bad.execution_id, status: bad.status }];
      const deliveries = async () => (await http(row, '/v1/notifications/deliveries?limit=100')).items
        .filter(item => item.rule_id === rule);
      await until(deliveries, items => items.some(item => item.event_type === 'execution.failed'));
      await delay(1400);
      observed.deliveries = (await deliveries()).map(item => ({ event: item.event_type, status: item.status }));
      assert.equal(saved.event_pattern, 'execution.*');
      assert.equal(saved.severity, 'error');
      assert.equal(good.status, 'succeeded');
      assert.equal(bad.status, 'failed');
      assert.deepEqual(observed.deliveries.map(item => item.event), ['execution.failed']);
    });

  await check('cli-reject-missing-workflow-document-without-start',
    'Reject an unreadable named local input before starting a run. A corrected document starts exactly one completed saved run.',
    async (row, observed) => {
      const id = await workflow(row, 'validate-document-before-dispatch', [transform('report', 'started')]);
      const records = async () => (await http(row, root + '?limit=100')).items
        .filter(item => item.workflow_id === id).map(item => ({ id: item.id, status: item.status }));
      observed.before = await records();
      const file = 'approved-local-dispatch.txt';
      const extra = ['--input-file', 'document=' + file];
      const missing = await cli(row, ['workflows', 'run', id, ...extra]);
      observed.missingExit = missing.exit;
      observed.missingDiagnostic = missing.stderr.trim();
      observed.afterRefusal = await records();
      writeFileSync(file, 'Synthetic dispatch manifest\n');
      const execution = await launch(row, id, extra);
      const state = await http(row, root + '/' + execution);
      observed.afterRecovery = await records();
      observed.documentRefPresent = typeof state.input?.document?.$file === 'string';
      assert.deepEqual(observed.before, []);
      assert.notEqual(observed.missingExit, 0);
      assert.match(observed.missingDiagnostic, /document|ENOENT/i);
      assert.deepEqual(observed.afterRefusal, []);
      assert.deepEqual(observed.afterRecovery, [{ id: execution, status: 'succeeded' }]);
      assert.ok(observed.documentRefPresent);
    });

  await check('cli-retry-identical-file-link-without-duplicate-owner-reference',
    'Retrying an identical file link keeps one relation on the existing owner and returns the same relation identity.',
    async (row, observed) => {
      const file = 'warehouse-link-retry.txt';
      writeFileSync(file, 'Synthetic duplicate-free attachment\n');
      const upload = await cli(row, ['files', 'upload', file, '--json']);
      assert.equal(upload.exit, 0);
      const { id } = JSON.parse(upload.stdout);
      const owner = 'connector:' + connector;
      const path = '/v1/files/' + id + '/usage';
      const usage = async () => (await http(row, path)).other_links;
      observed.before = await usage();
      const link = async () => {
        const result = await cli(row, ['files', 'link', id, '--to', owner, '--slug', 'dispatch-retry']);
        assert.equal(result.exit, 0);
        return JSON.parse(result.stdout);
      };
      const first = await link();
      observed.first = await usage();
      const second = await link();
      observed.afterRetry = await usage();
      observed.sameRelation = first.id === second.id;
      assert.deepEqual(observed.before, []);
      assert.equal(observed.first.length, 1);
      assert.deepEqual(observed.afterRetry, observed.first);
      assert.ok(observed.sameRelation);
    });
}
