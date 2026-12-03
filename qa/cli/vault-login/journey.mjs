import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const output = env.QA_FIRST_OUTPUT;
const start = Date.now();
const vault = '/v1/vault';
const oldPassword = randomBytes(20).toString('hex');
const newPassword = randomBytes(20).toString('hex');
const username = 'synthetic-login';
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [] };
let owner;
let reader;
let current;
const safe = value => String(value).replaceAll(oldPassword, '[fixture-value]').replaceAll(newPassword, '[fixture-value]')
  .replaceAll(env.QA_FIRST_BOOTSTRAP, '[fixture-bootstrap]').replace(/wf_live_[\w-]+/g, '[fixture-key]')
  .replaceAll(process.cwd(), '[fixture-directory]');

async function request(path, method = 'GET', data, key = owner) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(15000), headers: {
    'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}),
  }, body: data === undefined ? undefined : JSON.stringify(data) });
  const body = await response.json();
  current?.http.push({ path, method, status: response.status, code: body.code ?? null });
  return { status: response.status, body };
}
async function fixture(path, body, wanted) {
  const response = await request(path, 'POST', body);
  assert.equal(response.status, wanted, path);
  return response.body;
}
function cli(args, input) {
  const result = spawnSync(env.QA_FIRST_CLI, ['vault', ...args], { input, encoding: 'utf8', timeout: 15000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
    SUBKIT_API_KEY: owner, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  assert.ifError(result.error);
  current.cli.push({ args: ['vault', ...args], exit: result.status, stdout: safe(result.stdout), stderr: safe(result.stderr) });
  let body;
  try { body = JSON.parse(result.stdout); } catch {}
  return { exit: result.status, body };
}
function prove(name, extra) {
  const requests = [...current.http.map(entry => ({ ...entry, execution: null }))];
  const raw = readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  for (const { method, path, count } of extra) {
    const visited = raw.filter(row => row.module === 'http' && row.action === 'request.completed' &&
      row.method === method && row.path === path && row.trace_id?.startsWith('cli-') && Date.parse(row.ts) >= start);
    assert.equal(visited.length, count, method + ' ' + path);
    for (const row of visited) requests.push({ method, path, status: row.status, traceId: row.trace_id, execution: null });
  }
  writeEngineRequestProof(output, start, requests, 'engine.log');
  writeFileSync(output + '/' + name + '-requests.jsonl', readFileSync(output + '/engine-requests.jsonl'));
  return requests.filter(row => row.traceId).map(row => ({ method: row.method, path: row.path, status: row.status }));
}
async function test(id, expected, basis, action) {
  current = { id, expected, basis, status: 'inconclusive', cli: [], http: [], observed: {} };
  report.cases.push(current);
  try {
    const assertResult = await action(current.observed);
    current.status = 'failed';
    assertResult();
    current.status = 'passed';
  } catch (error) {
    current.reason = safe(error.message).slice(0, 1000);
    process.exitCode = 1;
  }
}
try {
  const boot = await fixture('/v1/bootstrap/complete', {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'vault-owner@example.test', tenant_name: 'Synthetic Vault roles',
    llm_provider: 'mock', llm_api_key: 'mock',
  }, 200);
  owner = boot.api_key;
  const issue = id => fixture('/v1/identity/api-keys', {
    owner_kind: 'user', owner_id: id, name: 'Synthetic QA Vault operator',
  }, 201);
  owner = (await issue(boot.user_id)).plaintext_key;
  const peer = await fixture('/v1/identity/users', {
    email: 'vault-peer@example.test', display_name: 'Synthetic Vault peer', role: 'admin', invite: {},
  }, 201);
  await fixture('/v1/identity/invites/redeem', { token: peer.invite.plaintext_token }, 200);
  reader = (await issue(peer.id)).plaintext_key;

  await test('vault-login-rotates-password-without-reentering-username',
    'A password-only CLI rotation of an existing login preserves its username, stores the new password, and increments its version.',
    ['apps/engine/src/http/reference/reference-vault.en.md:19-23,74-81',
      'apps/engine/src/api/operations/vault.ts:230-259'],
    async o => {
      const initial = cli(['add', 'synthetic-login', '--kind', 'login', '--username', username, '--json'], oldPassword + '\n');
      assert.equal(initial.exit, 0);
      const path = vault + '/' + initial.body.id;
      const read = async () => {
        const metadata = await request(path, 'GET', undefined, reader);
        const values = await request(path + '/reveal', 'POST', undefined, reader);
        return { metadataStatus: metadata.status, revealStatus: values.status, version: metadata.body.version,
          usernameMatches: values.body.values?.username === username,
          originalPasswordMatches: values.body.values?.password === oldPassword,
          newPasswordMatches: values.body.values?.password === newPassword };
      };
      o.before = await read();
      assert.deepEqual(o.before, { metadataStatus: 200, revealStatus: 200, version: 1,
        usernameMatches: true, originalPasswordMatches: true, newPasswordMatches: false });
      o.passwordOnlyExit = cli(['rotate', initial.body.id], newPassword + '\n').exit;
      o.after = await read();
      o.explicitUsernameExit = cli(['rotate', initial.body.id, '--username', username], newPassword + '\n').exit;
      o.control = await read();
      o.engine = prove('rotation', [
        { method: 'POST', path: vault, count: 1 }, { method: 'GET', path, count: 2 },
        { method: 'PATCH', path, count: 2 },
      ]);
      return () => {
        assert.equal(o.explicitUsernameExit, 0);
        assert.equal(o.control.metadataStatus, 200);
        assert.equal(o.control.revealStatus, 200);
        assert.ok(o.control.usernameMatches && o.control.newPasswordMatches);
        assert.equal(o.passwordOnlyExit, 0);
        assert.deepEqual(o.after, { metadataStatus: 200, revealStatus: 200, version: 2,
          usernameMatches: true, originalPasswordMatches: false, newPasswordMatches: true });
      };
    });

  await test('vault-refuses-invalid-handle-and-keeps-inventory',
    'The Engine refuses a dotted handle with HTTP 400 bad_request. A separate identity sees unchanged inventory and the corrected handle persists in both HTTP and CLI.',
    ['apps/engine/src/http/reference/reference-vault.en.md:23-25,96-101',
      'apps/engine/src/api/operations/vault.ts:178-217', 'apps/engine/src/api/operations/index.ts:71-72'],
    async o => {
      const inventory = async () => {
        const r = await request(vault, 'GET', undefined, reader);
        assert.equal(r.status, 200);
        return r.body.items.map(item => ({ id: item.id, name: item.name })).sort((a,b) => a.id.localeCompare(b.id));
      };
      o.before = await inventory();
      const refused = cli(['add', 'inventory.dotted', '--json'], oldPassword + '\n');
      o.refusal = { exit: refused.exit, code: refused.body?.code ?? null };
      o.afterRefusal = await inventory();
      const saved = cli(['add', 'inventory-dotted', '--json'], oldPassword + '\n');
      const listed = cli(['list', '--json']);
      o.control = { exit: saved.exit, id: saved.body?.id, http: await inventory(),
        cli: listed.body?.map(item => ({ id: item.id, name: item.name })) };
      const trail = readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
        try { return [JSON.parse(line)]; } catch { return []; }
      });
      const ids = new Set(report.cases[0].observed.engine?.filter(i => i.path === vault && i.method === 'POST').map(i => i.path));
      const posts = trail.filter(row => row.module === 'http' && row.action === 'request.completed' &&
        row.method === 'POST' && row.path === vault && row.trace_id?.startsWith('cli-') && Date.parse(row.ts) >= start);
      assert.equal(posts.length, 2 + ids.size);
      const latest = posts.slice(-2);
      writeEngineRequestProof(output, start, [
        ...latest.map(row => ({ method: 'POST', path: vault, status: row.status, traceId: row.trace_id, execution: null })),
        ...current.http.map(row => ({ ...row, execution: null })),
        { method: 'GET', path: vault, status: 200, execution: null },
      ], 'engine.log');
      writeFileSync(output + '/handle-requests.jsonl', readFileSync(output + '/engine-requests.jsonl'));
      o.engineStatuses = latest.map(row => row.status);
      return () => {
        assert.deepEqual(o.engineStatuses, [400, 201]);
        assert.notEqual(o.refusal.exit, 0);
        assert.equal(o.refusal.code, 'bad_request');
        assert.deepEqual(o.afterRefusal, o.before);
        assert.equal(o.control.exit, 0);
        const intended = { id: o.control.id, name: 'inventory-dotted' };
        assert.equal(o.control.http.length, o.before.length + 1);
        assert.ok(o.control.http.some(item => JSON.stringify(item) === JSON.stringify(intended)));
        assert.ok(o.control.cli.some(item => JSON.stringify(item) === JSON.stringify(intended)));
      };
    });
} catch (error) {
  report.fixture_error = safe(error.message);
  process.exitCode = 1;
} finally {
  writeFileSync(output + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
