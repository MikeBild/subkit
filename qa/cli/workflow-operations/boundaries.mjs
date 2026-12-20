import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// QA-14472 receipt cases. `cli` runs the signed CLI as the operator; `readback`
// reads the effect over HTTP as a separate member identity (the independent
// channel), so no verdict rests on the CLI's own view of its work.

const files = '/v1/files';
const executions = '/v1/executions';
export const offsetTime = milliseconds =>
  new Date(milliseconds + 345 * 60_000).toISOString().replace('Z', '+05:45');
const json = text => { try { return JSON.parse(text); } catch { return null; } };
const rows = value => (Array.isArray(value) ? value : value?.items ?? []).map(item => item.id);

export async function runInventoryMaximumPage({ check, cli, http, readback }) {
  await check('cli-file-inventory-recovers-at-maximum-page-size',
    'Limit 101 returns HTTP 400 bad_request without a page. Limit 100 returns exactly 100 stored IDs and its continuation returns the one remaining file.',
    async (row, observed) => {
      const upload = index => http(row, files + '/inline', 201, { filename: 'inventory-' + index + '.txt',
        content_type: 'text/plain', content_base64: Buffer.from('Inventory boundary row ' + index).toString('base64') });
      const fixture = [];
      for (let offset = 0; offset < 101; offset += 8) {
        fixture.push(...await Promise.all(Array.from({ length: Math.min(8, 101 - offset) }, (_, index) => upload(offset + index))));
      }
      const ids = fixture.map(item => item.id).sort();
      assert.equal(new Set(ids).size, 101, 'The fixture must hold 101 distinct files');
      const args = ['files', 'list', '--json', '--limit'];
      const exceeded = await cli(row, [...args, '101']);
      const refusal = await readback(row, files + '?limit=101', 400);
      const accepted = await cli(row, [...args, '100']);
      const first = json(accepted.stdout) ?? {};
      const remaining = first.next_cursor ? await cli(row, [...args, '100', '--cursor', first.next_cursor]) : null;
      const second = json(remaining?.stdout) ?? {};
      const oracle = await readback(row, files + '?limit=100');
      const oracleEnd = oracle.next_cursor
        ? await readback(row, files + '?' + new URLSearchParams({ limit: '100', cursor: oracle.next_cursor })) : {};
      const cliError = json(exceeded.stdout) ?? json(exceeded.stderr) ?? {};
      observed.rejected = { cliExit: exceeded.exit, cliCode: cliError.code ?? cliError.error?.code ?? null,
        cliRows: rows(cliError), httpCode: refusal?.code ?? refusal?.error?.code ?? null, httpRows: rows(refusal) };
      observed.cli = { firstExit: accepted.exit, firstRows: rows(first), cursor: first.next_cursor ?? null,
        secondExit: remaining?.exit ?? null, secondRows: rows(second) };
      observed.http = { total: oracle.total, firstRows: rows(oracle), secondRows: rows(oracleEnd) };
      const listed = new Set([...observed.cli.firstRows, ...observed.cli.secondRows]);
      const stamp = id => ({ id, created_at: fixture.find(item => item.id === id)?.created_at ?? null });
      observed.missing = ids.filter(id => !listed.has(id)).map(stamp);
      observed.lastVisible = observed.cli.firstRows.length ? stamp(observed.cli.firstRows.at(-1)) : null;
      assert.notEqual(observed.rejected.cliExit, 0, 'The CLI accepted --limit 101');
      assert.match(exceeded.stdout + exceeded.stderr, /bad_request/, 'The CLI did not report bad_request for --limit 101');
      assert.deepEqual(observed.rejected.cliRows, [], 'The refused CLI request returned rows');
      assert.equal(observed.rejected.httpCode, 'bad_request');
      assert.deepEqual(observed.rejected.httpRows, [], 'The refused HTTP request returned rows');
      assert.equal(observed.cli.firstExit, 0);
      assert.equal(observed.cli.firstRows.length, 100, 'Limit 100 must return exactly 100 IDs');
      assert.ok(observed.cli.cursor, 'Limit 100 must return a continuation for the 101st file');
      assert.equal(observed.cli.secondExit, 0);
      assert.equal(observed.cli.secondRows.length, 1, 'The continuation must return the one remaining file');
      assert.equal(observed.http.total, 101);
      assert.deepEqual(observed.cli.firstRows, observed.http.firstRows);
      assert.deepEqual(observed.cli.secondRows, observed.http.secondRows);
      assert.deepEqual([...observed.cli.firstRows, ...observed.cli.secondRows].sort(), ids);
    });
}

export async function runOffsetWindows({ check, cli, executionId, readback, transform, workflow }) {
  await check('cli-execution-window-partitions-offset-boundary',
    'A UTC+05:45 window includes an execution at the lower start instant and excludes one at the upper instant. The adjacent window contains only the second execution.',
    async (row, observed) => {
      const id = await workflow(row, 'offset-history', [transform('report', 'history')]);
      const start = async () => {
        const run = await cli(row, ['workflows', 'run', id]);
        assert.equal(run.exit, 0, 'The saved workflow did not run through the CLI');
        const detail = await readback(row, executions + '/' + executionId(run));
        assert.equal(detail.workflow_id, id);
        return { id: detail.id, start: detail.started_at };
      };
      const first = await start();
      await delay(40);
      const second = await start();
      assert.ok(Date.parse(second.start) > Date.parse(first.start), 'The two runs share a start instant');
      observed.executions = [first, second];
      const bounds = [Date.parse(first.start), Date.parse(second.start), Date.parse(second.start) + 1000];
      observed.windows = [];
      for (let index = 0; index < 2; index++) {
        const [from, to] = bounds.slice(index, index + 2);
        const result = await cli(row, ['executions', 'list', '--from', offsetTime(from), '--to', offsetTime(to), '--json']);
        const oracle = await readback(row, executions + '?' + new URLSearchParams({
          started_from: new Date(from).toISOString(), started_to: new Date(to).toISOString() }));
        observed.windows.push({ from: offsetTime(from), to: offsetTime(to), exit: result.exit,
          cli: result.exit === 0 ? rows(json(result.stdout)) : null, http: rows(oracle), total: oracle.total });
      }
      for (const [index, window] of observed.windows.entries()) {
        const expected = [[first.id], [second.id]][index];
        assert.equal(window.exit, 0, 'CLI window ' + (index + 1) + ' failed');
        assert.deepEqual(window.cli, expected, 'CLI window ' + (index + 1) + ' holds the wrong executions');
        assert.deepEqual(window.http, expected, 'HTTP window ' + (index + 1) + ' holds the wrong executions');
        assert.equal(window.total, 1);
      }
    });
}

export async function runExpiringKey({ check, cli, now = Date.now, pause = delay, probe }) {
  await check('cli-expiring-key-recover-scheduled-caller',
    'A working credential expires automatically, the CLI identifies an authentication failure and a fresh credential restores access.',
    async (row, observed) => {
      const issue = async (name, expires) => {
        const created = await cli(row, ['apikeys', 'create', '--name', name, '--scopes', 'workflow:read',
          ...(expires ? ['--expires', expires] : [])]);
        assert.equal(created.exit, 0, 'The CLI did not issue ' + name);
        const key = JSON.parse(created.stdout);
        assert.ok(key.plaintext_key, 'The issue response holds no one-time key');
        row.cli.at(-1).stdout = '[one-time key response withheld]';
        return key.plaintext_key;
      };
      const expires = new Date(now() + 12_000).toISOString();
      const current = await issue('expiring-report', expires);
      const use = key => cli(row, ['workflows', 'list', '--json'], key);
      const before = await use(current);
      const httpBefore = await probe(row, current, 'before expiry');
      await pause(Math.max(0, Date.parse(expires) - now()) + 1200);
      const expired = await use(current);
      const httpAfter = await probe(row, current, 'after expiry');
      const fresh = await issue('replacement-report');
      const restored = await use(fresh);
      const httpRestored = await probe(row, fresh, 'replacement');
      const diagnostic = (expired.stderr + '\n' + expired.stdout).slice(0, 700);
      observed.expiresAt = expires;
      observed.cliExits = [before.exit, expired.exit, restored.exit];
      observed.httpStatuses = [httpBefore.status, httpAfter.status, httpRestored.status];
      observed.httpCodeAfter = httpAfter.code;
      observed.diagnostic = diagnostic;
      assert.equal(before.exit, 0, 'The time-limited key did not work before its expiry');
      assert.equal(httpBefore.status, 200);
      assert.equal(httpAfter.status, 401, 'The expired key still authenticates over HTTP');
      assert.notEqual(expired.exit, 0, 'The CLI succeeded with an expired key');
      assert.match(diagnostic, /unauthori[sz]ed|authenticat|credential|api[ _-]?key/i,
        'The CLI did not identify an authentication failure');
      assert.equal(restored.exit, 0, 'A fresh key did not restore CLI access');
      assert.equal(httpRestored.status, 200);
    });
}

export async function runUnicodeDefaultDownload({ check, cli, digest, readback }) {
  await check('cli-download-uses-original-unicode-filename-by-default',
    'Default CLI download preserves the exact independent HTTP filename, including literal percent text and Unicode.',
    async (row, observed) => {
      const name = 'Réception 50%25_日本語.csv';
      const bytes = Buffer.from('position,quantity\nÉ,50\n');
      mkdirSync('upload-source', { recursive: true });
      writeFileSync('upload-source/' + name, bytes);
      const upload = await cli(row, ['files', 'upload', 'upload-source/' + name, '--json']);
      assert.equal(upload.exit, 0);
      const { id } = JSON.parse(upload.stdout);
      const route = files + '/' + id;
      const metadata = await readback(row, route);
      const content = await readback(row, route + '/content', 200, { raw: true });
      observed.http = { filename: metadata.filename, disposition: content.headers.get('content-disposition'),
        sha256: digest(content.bytes) };
      const before = new Set(readdirSync('.'));
      const download = await cli(row, ['files', 'download', id]);
      observed.exit = download.exit;
      observed.added = readdirSync('.').filter(item => !before.has(item)).map(item =>
        ({ filename: item, sha256: digest(readFileSync(item)) }));
      assert.equal(observed.http.filename, name, 'HTTP does not hold the exact uploaded filename');
      assert.equal(observed.http.sha256, digest(bytes));
      assert.equal(observed.exit, 0);
      assert.deepEqual(observed.added, [{ filename: observed.http.filename, sha256: observed.http.sha256 }]);
    });
}
