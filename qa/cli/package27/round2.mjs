import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const nepalTime = milliseconds => new Date(milliseconds + 345 * 60_000).toISOString().replace('Z', '+05:45');

export async function runRound({ actor, reader, page, root, output, http, cli, check, draft, approve, captured }) {
  await check('cli-execution-window-partitions-offset-boundary',
    'apps/engine/src/api/operations/executions.ts:61-72,192-209',
    'A UTC+05:45 window includes an execution at the lower start instant and excludes one at the upper instant. The adjacent window contains only the second execution.',
    async (row, observed) => {
      const workflow = await draft('qa27-offset-history');
      await approve(page, workflow);
      const executions = '/v1/executions';
      async function startFixture() {
        const window = Date.now();
        const run = await http(executions, 200, { method: 'POST', key: actor, body: {
          source: 'saved', workflow_id: workflow.workflow_id, request_source: 'api',
        } });
        assert.equal(run.status, 'succeeded');
        const path = executions + '/' + run.execution_id;
        const detail = await http(path, 200);
        assert.equal(detail.workflow_id, workflow.workflow_id);
        captured(row, window, 'POST', executions, [200], 1, run.execution_id);
        captured(row, window, 'GET', path, [200], 1, run.execution_id);
        return { id: run.execution_id, start: detail.started_at };
      }
      const first = await startFixture();
      await delay(40);
      const second = await startFixture();
      assert.ok(Date.parse(second.start) > Date.parse(first.start));
      await page.goto('about:blank');
      await delay(50);
      const bounds = [Date.parse(first.start), Date.parse(second.start), Date.parse(second.start) + 1000];
      observed.executions = [first, second];
      observed.windows = [];
      for (let i = 0; i < 2; i++) {
        const [from, to] = bounds.slice(i, i + 2);
        const args = ['executions', 'list', '--from', nepalTime(from), '--to', nepalTime(to), '--json'];
        const started = Date.now();
        const result = await cli(row, args);
        const route = executions + '?' + new URLSearchParams({
          started_from: new Date(from).toISOString(), started_to: new Date(to).toISOString(),
        });
        const oracle = await http(route, 200);
        const matches = captured(row, started, 'GET', executions, [200, 400, 500], 2);
        observed.windows.push({ from: args[3], to: args[5], statuses: matches.map(item => item.status),
          cli: result.exit === 0 ? JSON.parse(result.stdout).map(item => item.id) : null,
          http: oracle.items.map(item => item.id), total: oracle.total });
      }
      return () => {
        for (const [index, window] of observed.windows.entries()) {
          const expected = [[first.id], [second.id]][index];
          assert.deepEqual(window.statuses, [200, 200]);
          assert.deepEqual(window.http, expected);
          assert.equal(window.total, 1);
          assert.deepEqual(window.cli, expected);
        }
      };
    });

  await check('cli-rename-file-at-openapi-unicode-length-limit',
    'apps/engine/src/api/files-schemas.ts:228-244; apps/engine/src/api/operations/files.ts:219-233; apps/engine/src/http/openapi.ts:30-39',
    'A filename of exactly 255 characters is saved, including multibyte characters. A 256-character attempt receives HTTP 400 bad_request and preserves the accepted name and bytes.',
    async (row, observed) => {
      const content = 'Synthetic file name boundary\n';
      writeFileSync('boundary-original.txt', content);
      const upload = await cli(row, ['files', 'upload', 'boundary-original.txt', '--json']);
      assert.equal(upload.exit, 0);
      const { id } = JSON.parse(upload.stdout);
      const file = '/v1/files/' + id;
      const longName = 'Ä'.repeat(251) + '.txt';
      const tooLong = 'Ä' + longName;
      assert.equal([...longName].length, 255);
      assert.equal([...tooLong].length, 256);
      async function readFile() {
        const metadata = await http(file, 200);
        const response = await fetch(root + file + '/content', { signal: AbortSignal.timeout(12000),
          headers: { authorization: 'Bearer ' + reader } });
        assert.equal(response.status, 200);
        return { id: metadata.id, filename: metadata.filename, sha256: hash(Buffer.from(await response.arrayBuffer())) };
      }
      const before = await readFile();
      assert.deepEqual(before, { id, filename: 'boundary-original.txt', sha256: hash(content) });
      await delay(5);
      const start = Date.now();
      const accepted = await cli(row, ['files', 'patch', id, '--filename', longName, '--json']);
      const afterAccepted = await readFile();
      const [acceptEvent] = captured(row, start, 'PATCH', file, [200, 400, 500]);
      captured(row, start, 'GET', file, [200]);
      captured(row, start, 'GET', file + '/content', [200]);
      await delay(5);
      const refusedStart = Date.now();
      const refused = await cli(row, ['files', 'patch', id, '--filename', tooLong, '--json']);
      const afterRefused = await readFile();
      const [refuseEvent] = captured(row, refusedStart, 'PATCH', file, [200, 400, 500]);
      captured(row, refusedStart, 'GET', file, [200]);
      captured(row, refusedStart, 'GET', file + '/content', [200]);
      const refusal = refused.exit === 0 ? null : JSON.parse(refused.stdout);
      Object.assign(observed, { before, afterAccepted, afterRefused,
        accepted: { exit: accepted.exit, status: acceptEvent.status },
        refused: { exit: refused.exit, status: refuseEvent.status, code: refusal?.code ?? null } });
      if (acceptEvent.status !== 200 || refuseEvent.status !== 400 || afterRefused.filename !== longName) {
        await page.goto(root + '/cockpit/files/' + id);
        const heading = page.getByRole('heading', { name: afterRefused.filename, exact: true });
        if (await heading.waitFor({ timeout: 7500 }).then(() => true, () => false)) {
          await page.screenshot({ path: output + '/filename-after-boundary.png', animations: 'disabled' });
          observed.screenshot = new Date().toISOString();
        }
      }
      return () => {
        assert.deepEqual(observed.accepted, { exit: 0, status: 200 });
        assert.deepEqual(afterAccepted, { ...before, filename: longName });
        assert.equal(observed.refused.status, 400);
        assert.equal(observed.refused.code, 'bad_request');
        assert.notEqual(observed.refused.exit, 0);
        assert.deepEqual(afterRefused, afterAccepted);
      };
    });
}
