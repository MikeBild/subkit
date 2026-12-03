import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, request as forward } from 'node:http';
import { promisify } from 'node:util';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const exec = promisify(execFile);
const out = env.QA_FIRST_OUTPUT;
const start = Date.now();
const files = '/v1/files';
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [] };
let admin;
let member;
let running;
const safe = text => String(text).replaceAll(env.QA_FIRST_BOOTSTRAP, '[fixture-token]')
  .replace(/wf_live_[\w-]+/g, '[fixture-key]').replaceAll(process.cwd(), '[fixture]');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function http(path, { key = admin, method = 'GET', body, base = env.QA_BASE } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000), headers: {
    ...(key ? { authorization: 'Bearer ' + key } : {}), 'content-type': 'application/json',
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const bytes = Buffer.from(await response.arrayBuffer());
  let data;
  try { data = JSON.parse(bytes); } catch {}
  running?.http.push({ method, path, status: response.status, code: data?.code ?? null });
  return { status: response.status, data, bytes };
}
async function fixture(path, status, body) {
  const response = await http(path, { method: 'POST', body });
  assert.equal(response.status, status, path);
  return response.data;
}
async function cli(args, key = admin, base = env.QA_BASE) {
  const result = await exec(env.QA_FIRST_CLI, args, { timeout: 17000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: base,
    SUBKIT_API_KEY: key, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } }).then(value => ({ ...value, exit: 0 }), error => ({
    stdout: error.stdout ?? '', stderr: error.stderr ?? '', exit: error.code,
  }));
  running.cli.push({ args, exit: result.exit, stdout: safe(result.stdout), stderr: safe(result.stderr) });
  let data;
  try { data = JSON.parse(result.stdout); } catch {}
  return { exit: result.exit, data };
}
async function upload(name, contents) {
  writeFileSync(name, contents);
  const result = await cli(['files', 'upload', name, '--json']);
  assert.equal(result.exit, 0);
  assert.match(result.data.id, /^fid_/);
  return result.data.id;
}
async function check(id, expected, basis, exercise) {
  const row = { id, expected, basis, status: 'blocked', cli: [], http: [], observed: {} };
  report.cases.push(row);
  running = row;
  try {
    const assertOutcome = await exercise(row.observed);
    row.status = 'failed';
    assertOutcome();
    row.status = 'passed';
  } catch (error) {
    row.reason = safe(error.message).slice(0, 1100);
    process.exitCode = 1;
  }
}

function journal() {
  return readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  }).filter(event => Date.parse(event.ts) >= start);
}
function requestsFor(method, path, tracePrefix) {
  return journal().filter(event => event.module === 'http' && event.action === 'request.completed' &&
    event.method === method && event.path === path && (!tracePrefix || event.trace_id?.startsWith(tracePrefix)));
}
const keyFor = principal => fixture('/v1/identity/api-keys', 201, {
  owner_kind: 'user', owner_id: principal, name: 'Synthetic QA file operator',
});

try {
  const boot = await fixture('/v1/bootstrap/complete', 200, { token: env.QA_FIRST_BOOTSTRAP,
    admin_email: 'file-owner@example.test', tenant_name: 'Synthetic file workspace',
    llm_provider: 'mock', llm_api_key: 'mock' });
  admin = boot.api_key;
  admin = (await keyFor(boot.user_id)).plaintext_key;
  const person = await fixture('/v1/identity/users', 201, {
    email: 'file-peer@example.test', display_name: 'Synthetic file peer', role: 'member', invite: {},
  });
  await fixture('/v1/identity/invites/redeem', 200, { token: person.invite.plaintext_token });
  member = (await keyFor(person.id)).plaintext_key;

  await check('file-retirement-reconciles-cli-stats-with-live-inventory',
    'Retiring one file removes it from live inventory and the CLI aggregate total and ready count, leaving the sibling file readable.',
    ['apps/engine/src/api/operations/files.ts:89-100,129-150', 'apps/engine/src/api/files-schemas.ts:182-190'],
    async o => {
      const target = await upload('retired.txt', 'Synthetic retired specimen.\n');
      const sibling = await upload('retained.txt', 'Synthetic retained specimen.\n');
      const state = async () => {
        const result = await cli(['files', 'stats', '--json']);
        const list = await http(files + '?limit=100', { key: member });
        return { exit: result.exit, counters: result.data, http: list.status, total: list.data?.total,
          ids: list.data?.items?.map(item => item.id) };
      };
      o.before = await state();
      o.removed = (await http(files + '/' + target, { method: 'DELETE' })).status;
      o.after = await state();
      const retired = await http(files + '/' + target, { key: member });
      const retained = await http(files + '/' + sibling, { key: member });
      o.lookups = { retired: retired.status, reason: retired.data?.code ?? null,
        sibling: retained.status, siblingId: retained.data?.id };
      const traces = requestsFor('GET', files + '/stats', 'cli-');
      assert.equal(traces.length, 2);
      writeEngineRequestProof(out, start, [
        ...traces.map(entry => ({ method: 'GET', path: entry.path, status: entry.status, traceId: entry.trace_id, execution: null })),
        ...running.http.map(entry => ({ ...entry, path: entry.path.split('?')[0], execution: null })),
      ], 'engine.log');
      writeFileSync(out + '/stats-engine-proof.jsonl', readFileSync(out + '/engine-requests.jsonl'));
      return () => {
        assert.deepEqual(traces.map(entry => entry.status), [200, 200]);
        assert.deepEqual([o.before.exit, o.after.exit, o.before.http, o.after.http], [0, 0, 200, 200]);
        assert.equal(o.removed, 204);
        assert.deepEqual(o.lookups, { retired: 404, reason: 'not_found', sibling: 200, siblingId: sibling });
        assert.ok(o.before.ids.includes(target) && o.before.ids.includes(sibling));
        assert.ok(!o.after.ids.includes(target) && o.after.ids.includes(sibling));
        assert.equal(o.after.total, o.before.total - 1);
        assert.equal(o.before.counters.total, o.before.total);
        assert.equal(o.after.counters.total, o.after.total);
        assert.equal(o.after.counters.by_status.ready ?? 0, o.before.counters.by_status.ready - 1);
      };
    });

  await check('file-disjoint-metadata-edits-survive-cross-surface-concurrency',
    'Two accepted overlapping PATCH requests for different metadata fields preserve both changes on a single file. Its original content is unchanged.',
    ['apps/engine/src/api/operations/files.ts:208-232', 'apps/engine/src/api/files-schemas.ts:228-240'],
    async o => {
      const bytes = 'Synthetic metadata content.\n';
      const id = await upload('metadata-original.txt', bytes);
      const path = files + '/' + id;
      const initial = await http(path, { key: member });
      assert.equal(initial.status, 200);
      const queued = [];
      const relay = createServer(async (incoming, client) => {
        try {
          const chunks = [];
          for await (const chunk of incoming) chunks.push(chunk);
          queued.push(() => {
            const request = forward(env.QA_BASE + incoming.url, { method: incoming.method,
              headers: incoming.headers }, response => {
              client.writeHead(response.statusCode, response.headers);
              response.pipe(client);
            });
            request.once('error', () => client.destroy());
            request.end(Buffer.concat(chunks));
          });
          if (queued.length === 2) queued.splice(0).forEach(send => send());
        } catch {
          client.destroy();
        }
      });
      await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
      try {
        const base = 'http://127.0.0.1:' + relay.address().port;
        const [edited, renamed] = await Promise.all([
          http(path, { key: member, method: 'PATCH', body: { description: 'Reviewed delivery details.' }, base }),
          cli(['files', 'patch', id, '--filename', 'Übergabe-final.txt', '--json'], admin, base),
        ]);
        o.patch = { http: edited.status, cliExit: renamed.exit };
      } finally {
        relay.closeAllConnections();
        relay.close();
      }
      const metadata = await http(path, { key: member });
      const content = await http(path + '/content', { key: member });
      const reopened = await cli(['files', 'get', id, '--json']);
      o.after = { status: metadata.status, filename: metadata.data?.filename, description: metadata.data?.description,
        id: metadata.data?.id, contentStatus: content.status, hash: hash(content.bytes),
        cliFilename: reopened.data?.filename, cliDescription: reopened.data?.description };
      const complete = requestsFor('PATCH', path);
      const started = journal().filter(event => event.module === 'http' && event.action === 'request.started' &&
        event.method === 'PATCH' && event.path === path);
      assert.equal(started.length, 2);
      assert.equal(complete.length, 2);
      o.overlap = Math.max(...started.map(entry => Date.parse(entry.ts))) <= Math.min(...complete.map(entry => Date.parse(entry.ts)));
      writeEngineRequestProof(out, start, [
        ...complete.map(entry => ({ method: 'PATCH', path, status: entry.status, traceId: entry.trace_id, execution: null })),
        ...running.http.filter(entry => entry.method === 'GET').map(entry => ({ ...entry, execution: null })),
      ], 'engine.log');
      writeFileSync(out + '/metadata-engine-proof.jsonl', readFileSync(out + '/engine-requests.jsonl'));
      assert.ok(o.overlap, 'The Engine did not observe overlapping requests');
      return () => {
        assert.deepEqual(complete.map(entry => entry.status), [200, 200]);
        assert.deepEqual(o.patch, { http: 200, cliExit: 0 });
        assert.deepEqual(o.after, { status: 200, filename: 'Übergabe-final.txt', description: 'Reviewed delivery details.',
          id, contentStatus: 200, hash: hash(bytes), cliFilename: 'Übergabe-final.txt', cliDescription: 'Reviewed delivery details.' });
      };
    });
} catch (error) {
  report.fixture_error = safe(error.message);
  process.exitCode = 1;
} finally {
  writeFileSync(out + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
