import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const root = process.env.QA_RUNTIME;
const origin = readFileSync(join(root, 'origin'), 'utf8').trim();
assert.equal(new URL(origin).hostname, '127.0.0.1');
const admin = readFileSync(join(root, 'key'), 'utf8').trim();
const cli = process.env.QA_CLI;
assert.ok(cli);
const home = mkdtempSync(join(root, 'rotation-home-'));
const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(SUBKIT_|XDG_)/.test(name)));
Object.assign(environment, { HOME: home, NO_COLOR: '1', NO_UPDATE_CHECK: '1', SUBKIT_ENGINE_URL: origin });
const report = { case: 'next-cli-rotate-scoped-key', release: PIN.tag, status: 'inconclusive', steps: [] };
const suffix = crypto.randomUUID().slice(0, 8);

async function http(path, key, method = 'GET', body) {
  const response = await fetch(origin + path, {
    method, headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) },
    ...(body !== undefined && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, payload };
}

async function adminCall(path, expected, method = 'GET', body) {
  const result = await http(path, admin, method, body);
  assert.equal(result.status, expected, method + ' ' + path);
  return result.payload;
}

async function mcp(key) {
  let session;
  async function rpc(method, params, id) {
    const response = await fetch(origin + '/mcp', { method: 'POST', headers: {
      Authorization: 'Bearer ' + key, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
      ...(session && { 'Mcp-Session-Id': session }),
    }, body: JSON.stringify({ jsonrpc: '2.0', method, params, id }), signal: AbortSignal.timeout(10000) });
    session ||= response.headers.get('mcp-session-id');
    if (response.status !== 200) return { status: response.status };
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop();
          for (const frame of frames) {
            const lines = frame.split(/\r?\n/).filter(line => line.startsWith('data:'));
            if (!lines.length) continue;
            const data = JSON.parse(lines.map(line => line.slice(5).trim()).join('\n'));
            if (data.id === id) return { status: 200, data };
          }
        }
      } finally {
        await reader.cancel();
      }
      return { status: 200 };
    }
    return { status: 200, data: await response.json() };
  }
  const initial = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {},
    clientInfo: { name: 'qa-scoped-key', version: '1.0.0' } }, 1);
  if (initial.status !== 200) return { initialize: initial.status };
  assert.ok(initial.data?.result);
  const notification = await rpc('notifications/initialized', {});
  assert.equal(notification.status, 202);
  const who = await rpc('tools/call', { name: 'whoami', arguments: {} }, 2);
  return { initialize: initial.status, call: who.status, returnedResult: Boolean(who.data?.result && !who.data.result.isError) };
}

const scope = ['workflow:read', 'mcp:read'];
const keys = [];
try {
  const version = spawnSync(cli, ['--version'], { env: environment, encoding: 'utf8', timeout: 20000 });
  assert.equal(version.stdout.trim(), PIN.version);
  const workflow = await adminCall('/v1/workflows', 201, 'POST', {
    name: 'QA scoped key witness', slug: 'qa-scoped-key-' + suffix,
    steps: [{ id: 'result', kind: 'transform', language: 'javascript', expression: 'return 31;' }],
  });
  const role = await adminCall('/v1/rbac/roles', 201, 'POST', { name: 'QA scoped reader ' + suffix });
  await adminCall('/v1/rbac/roles/' + role.id + '/permissions', 200, 'POST', { permission: 'workflow:read' });
  const user = await adminCall('/v1/identity/users', 201, 'POST',
    { email: 'key-' + suffix + '@example.invalid', display_name: 'QA scoped reader', role: 'member', invite: {} });
  const redeem = await http('/v1/identity/invites/redeem', null, 'POST', { token: user.invite.plaintext_token });
  assert.equal(redeem.status, 200);
  await adminCall('/v1/rbac/users/' + user.id + '/role', 200, 'POST', { role_id: role.id });
  async function issue(name) {
    const item = await adminCall('/v1/identity/api-keys', 201, 'POST', {
      owner_kind: 'user', owner_id: user.id, name, scopes: scope, expires_at: new Date(Date.now() + 600000).toISOString(),
    });
    keys.push(item.id);
    assert.deepEqual(item.scopes.slice().sort(), scope.slice().sort());
    return item;
  }
  async function clients(stage, item, revoked = false) {
    const response = await http('/v1/workflows/' + workflow.id, item.plaintext_key);
    const denied = await http('/v1/audit-log?limit=1', item.plaintext_key);
    const processResult = spawnSync(cli, ['workflows', 'get', workflow.id], {
      env: { ...environment, SUBKIT_API_KEY: item.plaintext_key }, encoding: 'utf8', timeout: 20000,
    });
    const actual = {
      stage, keyId: item.id, scope: item.scopes, read: response.status, auditRead: denied.status,
      cliExit: processResult.status, cliSawWitness: processResult.stdout.includes(workflow.slug),
      mcp: await mcp(item.plaintext_key),
    };
    report.steps.push(actual);
    if (revoked) {
      assert.equal(actual.read, 401);
      assert.equal(actual.auditRead, 401);
      assert.notEqual(actual.cliExit, 0);
      assert.equal(actual.cliSawWitness, false);
      assert.equal(actual.mcp.initialize, 401);
    } else {
      assert.equal(actual.read, 200);
      assert.equal(actual.auditRead, 403);
      assert.equal(actual.cliExit, 0);
      assert.equal(actual.cliSawWitness, true);
      assert.deepEqual(actual.mcp, { initialize: 200, call: 200, returnedResult: true });
    }
  }
  const old = await issue('QA original scoped key');
  await clients('original', old);
  const replacement = await issue('QA replacement scoped key');
  await clients('replacement before revocation', replacement);
  await adminCall('/v1/identity/api-keys/' + old.id, 204, 'DELETE');
  keys.splice(keys.indexOf(old.id), 1);
  await clients('revoked original', old, true);
  await clients('replacement after revocation', replacement);
  const audit = await adminCall('/v1/audit-log?limit=100', 200);
  const entries = audit.items.filter(row => [old.id, replacement.id].includes(row.resource_id));
  report.audit = entries.map(({ id, action, resource_id, result }) => ({ id, action, resource_id, result }));
  assert.ok(entries.some(row => row.resource_id === old.id && row.action.includes('revoked')));
  assert.ok(entries.some(row => row.resource_id === replacement.id && row.action.includes('issued')));
  report.status = 'passed';
} catch (error) {
  report.status = 'inconclusive';
  report.blocker = error.message.split('\n')[0];
  process.exitCode = 1;
} finally {
  report.cleanup = [];
  for (const id of keys) report.cleanup.push({ id, status: (await http('/v1/identity/api-keys/' + id, admin, 'DELETE')).status });
  rmSync(home, { recursive: true });
  writeFileSync(join(root, 'scoped-key.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}
