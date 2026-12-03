import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const executions = '/v1/executions';
const checksum = value => createHash('sha256').update(value).digest('hex');
const transform = (expression = 'return { status: "ready" };') => ({
  id: 'transform', kind: 'transform', language: 'javascript', expression,
});

export async function runRound({ actor, reader, page, root, output, http, cli, check, approve, captured }) {
  const workflowDraft = definition => http('/v1/workflows/drafts', 201, {
    method: 'POST', key: actor, body: { definition },
  });
  const range = (id, input) => ['workflows', 'run', id, '--environment', 'dev',
    ...(input === undefined ? [] : ['--input', JSON.stringify(input)])];
  async function screenshot(row, route, text, name) {
    await page.goto(root + route);
    if (await page.getByText(text, { exact: true }).first().waitFor({ timeout: 7500 }).then(() => true, () => false)) {
      await page.screenshot({ path: output + '/' + name, animations: 'disabled' });
      row.observed.screenshot = { name, captured_at: new Date().toISOString() };
    }
  }
  await page.goto('about:blank');
  await delay(50);

  await check('cli-concurrent-file-replacements-retain-three-readable-versions',
    'apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md:57-76,88-95; apps/engine/src/api/operations/files.ts:288-304',
    'Two successful concurrent replacements preserve the original and both replacements as separate, readable versions under one file ID.',
    async (row, observed) => {
      const original = 'Original warehouse file\n';
      const alpha = 'Change from warehouse Álpha\n';
      const bravo = 'Change from warehouse 東京\n';
      for (const [name, bytes] of [['original.txt', original], ['alpha.txt', alpha], ['bravo.txt', bravo]]) {
        writeFileSync(name, bytes);
      }
      const uploaded = await cli(row, ['files', 'upload', 'original.txt', '--json']);
      assert.equal(uploaded.exit, 0);
      const { id } = JSON.parse(uploaded.stdout);
      const path = '/v1/files/' + id;
      const versions = async () => (await http(path + '/versions', 200)).items.map(({ version, current }) => ({
        version, current,
      }));
      assert.deepEqual(await versions(), [{ version: 1, current: true }]);
      async function read(route) {
        const response = await fetch(root + route, { headers: { authorization: 'Bearer ' + reader },
          signal: AbortSignal.timeout(12000) });
        return { status: response.status, sha256: checksum(Buffer.from(await response.arrayBuffer())) };
      }
      await delay(5);
      const start = Date.now();
      const results = await Promise.all([
        cli(row, ['files', 'replace', id, 'alpha.txt', '--json']),
        cli(row, ['files', 'replace', id, 'bravo.txt', '--json'], reader),
      ]);
      observed.versions = await versions();
      const current = await read(path + '/content');
      captured(row, start, 'GET', path + '/versions', [200]);
      captured(row, start, 'GET', path + '/content', [200]);
      observed.statuses = captured(row, start, 'POST', path + '/replace', [200, 400, 403, 409, 500], 2)
        .map(event => event.status);
      observed.content = [];
      for (const version of [1, 2, 3]) {
        const route = path + '/versions/' + version + '/content';
        observed.content.push(await read(route));
        captured(row, start, 'GET', route, [200, 404]);
      }
      observed.current = current;
      observed.id = id;
      const expectedVersions = [{ version: 3, current: true }, { version: 2, current: false },
        { version: 1, current: false }];
      if (observed.versions.length !== 3 || observed.content.some(item => item.status !== 200)) {
        await screenshot(row, '/cockpit/files/' + id, (await http(path, 200)).filename, 'concurrent-file-readback.png');
      }
      return () => {
        assert.deepEqual(observed.statuses, [200, 200]);
        assert.deepEqual(results.map(result => result.exit), [0, 0]);
        assert.deepEqual(results.map(result => JSON.parse(result.stdout).id), [id, id]);
        assert.deepEqual(observed.versions, expectedVersions);
        assert.deepEqual(observed.content.map(item => item.status), [200, 200, 200]);
        assert.equal(observed.content[0].sha256, checksum(original));
        assert.deepEqual(observed.content.slice(1).map(item => item.sha256).sort(),
          [checksum(alpha), checksum(bravo)].sort());
        assert.deepEqual(current, observed.content[2]);
      };
    });

  await page.goto(root + '/cockpit');

  await check('cli-workflow-result-prefers-declared-markdown-over-fallback',
    'apps/engine/src/http/reference/reference-files-results-signals.en.md:65-85',
    'When a successful run emits both a declared text/markdown field and result_markdown, the stored report is the declared field.',
    async (row, observed) => {
      const report = '## Übergabe\n\nÉquipe 東京';
      const fallback = '## Fallback receipt';
      const response = { summary: report, result_markdown: fallback };
      const workflow = await workflowDraft({
        slug: 'qa27-declared-report', name: 'Declared report', steps: [transform()],
        output_transform: JSON.stringify(response),
        output_schema: { type: 'object', properties: {
          summary: { type: 'string', contentMediaType: 'text/markdown' }, result_markdown: { type: 'string' },
        } },
      });
      await approve(page, workflow);
      const start = Date.now();
      const result = await cli(row, range(workflow.workflow_id));
      const responseBody = result.stdout ? JSON.parse(result.stdout) : {};
      const id = responseBody.execution_id;
      assert.ok(id, 'No execution ID to reopen independently');
      const path = executions + '/' + id;
      const detail = await http(path, 200);
      captured(row, start, 'POST', executions, [200], 1, id);
      captured(row, start, 'GET', path, [200], 1, id);
      observed.persisted = { id, status: detail.status, result_markdown: detail.result_markdown,
        truncated: detail.result_markdown_truncated };
      observed.output = responseBody.output;
      if (detail.result_markdown !== report && detail.result_markdown) {
        const heading = detail.result_markdown.replace(/^##\s*/, '').split('\n')[0];
        await screenshot(row, '/cockpit/runs/' + id, heading, 'declared-report-readback.png');
      }
      return () => {
        assert.equal(result.exit, 0);
        assert.equal(detail.status, 'succeeded');
        assert.deepEqual(responseBody.output, response);
        assert.equal(detail.result_markdown, report);
        assert.equal(detail.result_markdown_truncated, false);
      };
    });

  await check('cli-trial-reads-live-but-holds-workflow-write-until-approved',
    'apps/engine/src/http/reference/first-workflow.en.md:52-55,82-86; apps/engine/src/api/operations/executions.ts:290-293; apps/engine/src/execution/types.ts:93',
    'A trial contacts the real read receiver once, reports held_preview_no_writes, and makes no write. The same approved workflow then reads once and writes once.',
    async (row, observed) => {
      const calls = [];
      const listener = createServer((request, response) => {
        calls.push(request.method + ' ' + request.url);
        request.resume();
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ retained: 'synthetic receipt' }));
      });
      await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
      try {
        const egress = '/v1/settings/egress.mode';
        assert.equal((await http(egress, 200, { key: actor })).value, 'permissive');
        const connector = await http('/v1/connectors', 201, { method: 'POST', key: actor, body: {
          name: 'Temporary warehouse receiver', slug: 'qa27-trial-receiver', driver: 'http',
          environment: 'dev', base_url: 'http://127.0.0.1:' + listener.address().port, auth_type: 'none',
        } });
        const request = (id, method, path) => ({
          id, kind: 'request', connector_id: connector.id, method, path,
          boundary: { variables: {}, max_body_bytes: method === 'POST' ? 4096 : 0, max_calls: 1 },
        });
        const body = { slug: 'qa27-trial-then-live', name: 'Trial then live',
          steps: [request('read', 'GET', '/inventory'), request('write', 'POST', '/receipt')],
        };
        writeFileSync('trial-workflow.json', JSON.stringify(body));
        await delay(2000);
        const start = Date.now();
        const trial = await cli(row, ['workflows', 'run', '--draft', 'trial-workflow.json', '--environment', 'dev']);
        const trialBody = trial.stdout ? JSON.parse(trial.stdout) : {};
        observed.afterTrial = calls.slice();
        const trialId = trialBody.execution_id;
        const trialPath = executions + '/' + trialId;
        assert.ok(trialId, 'No trial execution ID');
        const trialDetail = await http(trialPath, 200);
        captured(row, start, 'POST', executions, [200], 1, trialId);
        captured(row, start, 'GET', trialPath, [200], 1, trialId);
        observed.trial = { id: trialId, hold_writes: trialBody.hold_writes, outcome: trialDetail.outcome?.kind,
          warnings: trialBody.warnings?.map(item => item.code) ?? [],
          held_steps: trialBody.steps?.filter(item => item.held).map(item => item.step_key) ?? [] };
        const workflow = await workflowDraft(body);
        await approve(page, workflow);
        assert.deepEqual(calls, observed.afterTrial, 'Approving unexpectedly contacted receiver');
        const liveStart = Date.now();
        const live = await cli(row, range(workflow.workflow_id));
        const liveId = live.stdout ? JSON.parse(live.stdout).execution_id : null;
        assert.ok(liveId, 'No live execution ID');
        const livePath = executions + '/' + liveId;
        const liveDetail = await http(livePath, 200);
        captured(row, liveStart, 'POST', executions, [200], 1, liveId);
        captured(row, liveStart, 'GET', livePath, [200], 1, liveId);
        observed.live = { id: liveId, status: liveDetail.status, hold_writes: liveDetail.hold_writes,
          calls: calls.slice(observed.afterTrial.length) };
        return () => {
          assert.equal(trialBody.hold_writes, true);
          assert.equal(trialDetail.outcome?.kind, 'held');
          assert.ok(observed.trial.warnings.includes('held_preview_no_writes'));
          assert.deepEqual(observed.trial.held_steps, ['write']);
          assert.deepEqual(observed.afterTrial, ['GET /inventory']);
          assert.equal(live.exit, 0);
          assert.equal(liveDetail.status, 'succeeded');
          assert.equal(liveDetail.hold_writes, false);
          assert.deepEqual(observed.live.calls, ['GET /inventory', 'POST /receipt']);
        };
      } finally {
        await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
      }
    });

  await check('cli-recover-from-wrong-workflow-input-type',
    'apps/engine/src/http/reference/http-api.en.md:114-128; apps/engine/src/api/operations/execution-admission.ts:53-57',
    'An invalid input type returns HTTP 400 input_schema_violation and leaves no new execution. The corrected input succeeds and leaves exactly one execution.',
    async (row, observed) => {
      const valid = { code: '0017-東京' };
      const item = await workflowDraft({ name: 'Typed workflow input', slug: 'qa27-typed-input',
        input_schema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
        steps: [transform()], output_transform: '$input' });
      await approve(page, item, valid);
      await page.goto('about:blank');
      await delay(50);
      const catalog = executions + '?' + new URLSearchParams({ workflow_id: item.workflow_id });
      const history = async () => (await http(catalog, 200)).items.map(entry => entry.id);
      assert.deepEqual(await history(), []);
      await delay(5);
      const start = Date.now();
      const invalid = await cli(row, range(item.workflow_id, { code: 17 }));
      const afterInvalid = await history();
      const [refusal] = captured(row, start, 'POST', executions, [200, 400, 409, 500]);
      captured(row, start, 'GET', executions, [200]);
      const controlStart = Date.now();
      const control = await cli(row, range(item.workflow_id, valid));
      const body = control.stdout ? JSON.parse(control.stdout) : {};
      const id = body.execution_id;
      assert.ok(id, 'No execution ID for the valid retry');
      const path = executions + '/' + id;
      const detail = await http(path, 200);
      const final = await history();
      captured(row, controlStart, 'POST', executions, [200], 1, id);
      captured(row, controlStart, 'GET', path, [200], 1, id);
      captured(row, controlStart, 'GET', executions, [200], 1, id);
      observed.invalid = { status: refusal.status, exit: invalid.exit, afterInvalid };
      observed.retry = { status: detail.status, id, input: detail.input, output: body.output, final };
      return () => {
        assert.equal(refusal.status, 400);
        assert.notEqual(invalid.exit, 0);
        assert.match(invalid.stdout + invalid.stderr, /input_schema_violation/);
        assert.deepEqual(afterInvalid, []);
        assert.equal(control.exit, 0);
        assert.equal(detail.status, 'succeeded');
        assert.deepEqual(body.output, valid);
        assert.deepEqual(final, [id]);
      };
    });
}
