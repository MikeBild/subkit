import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const output = env.QA_FIRST_OUTPUT;
const start = Date.now();
const rules = '/v1/notifications/rules';
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [] };
let owner;
let reader;
let current;
const safe = value => String(value).replaceAll(env.QA_FIRST_BOOTSTRAP, '[fixture-bootstrap]')
  .replace(/wf_live_[\w-]+/g, '[fixture-key]').replaceAll(process.cwd(), '[fixture-directory]');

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
function cli(args) {
  const result = spawnSync(env.QA_FIRST_CLI, ['notifications', 'rules', ...args], { encoding: 'utf8', timeout: 15000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
    SUBKIT_API_KEY: owner, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  assert.ifError(result.error);
  current.cli.push({ args: ['notifications', 'rules', ...args], exit: result.status, stdout: safe(result.stdout), stderr: safe(result.stderr) });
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
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'rules-owner@example.test', tenant_name: 'Synthetic notification roles',
    llm_provider: 'mock', llm_api_key: 'mock',
  }, 200);
  owner = boot.api_key;
  const issue = id => fixture('/v1/identity/api-keys', {
    owner_kind: 'user', owner_id: id, name: 'Synthetic QA Vault operator',
  }, 201);
  owner = (await issue(boot.user_id)).plaintext_key;
  const peer = await fixture('/v1/identity/users', {
    email: 'rules-peer@example.test', display_name: 'Synthetic notification peer', role: 'admin', invite: {},
  }, 201);
  await fixture('/v1/identity/invites/redeem', { token: peer.invite.plaintext_token }, 200);
  reader = (await issue(peer.id)).plaintext_key;

  const create = name => fixture(rules, { name, event_pattern: 'execution.failed',
    workflow_pattern: 'synthetic-*', severity: 'error', request_source_filter: ['scheduler'],
    target_workspace_id: '_cli', target_channel_id: '_inbox', active: false }, 201);
  const inventory = async () => {
    const response = await request(rules, 'GET', undefined, reader);
    assert.equal(response.status, 200);
    return response.body.items.sort((a,b) => a.id.localeCompare(b.id));
  };
  const stable = value => {
    const { updated_at, ...rest } = value;
    return rest;
  };

  const patch = (id, fields) => cli(['update', id, '--body', JSON.stringify(fields)]);
  const readRule = async id => {
    const rule = (await inventory()).find(item => item.id === id);
    assert.ok(rule);
    return rule;
  };
  const schema = 'apps/engine/src/api/operations/notification-rules.ts:18-33,52-63,173-195';

  await test('notification-rule-cli-create-preserves-comma-separated-selector',
    'The CLI accepts a comma-separated selector and stores its complete value with the requested destination.',
    ['apps/subkit/src/commands/notifications.ts:250-273',
      'apps/engine/src/api/operations/notification-rules.ts:39-50,151-170'],
    async observed => {
      const selector = 'synthetic.qa.alpha,synthetic.qa.beta';
      const destination = { target_workspace_id: '_cli', target_channel_id: 'synthetic-list' };
      observed.before = (await inventory()).filter(row => row.event_pattern === selector);
      const created = cli(['create', '--event', selector, '--name', 'Synthetic list selector',
        '--workspace-id', destination.target_workspace_id, '--channel-id', destination.target_channel_id]);
      observed.after = (await inventory()).filter(row => row.name === 'Synthetic list selector');
      observed.engine = prove('comma-selector', [{ method: 'POST', path: rules, count: 1 }]);
      return () => {
        assert.deepEqual(observed.before, []);
        assert.equal(created.exit, 0);
        assert.deepEqual(observed.engine.map(row => row.status), [201]);
        assert.equal(observed.after.length, 1);
        const row = observed.after[0];
        assert.equal(row.event_pattern, selector);
        assert.equal(row.target_workspace_id, destination.target_workspace_id);
        assert.equal(row.target_channel_id, destination.target_channel_id);
        assert.deepEqual(row, created.body);
      };
    });

  await test('notification-rule-empty-channel-preserves-destination',
    'A valid reroute is persisted and a later empty channel value returns 400 bad_request without changing the saved destination.',
    [schema, 'apps/engine/src/http/openapi.ts:28-39'],
    async observed => {
      const rule = await create('Synthetic reroute');
      const path = rules + '/' + rule.id;
      observed.before = await readRule(rule.id);
      const target_channel_id = 'synthetic-reroute';
      const control = patch(rule.id, { target_channel_id });
      observed.control = await readRule(rule.id);
      const rejected = await request(path, 'PATCH', { target_channel_id: '' });
      observed.rejection = { status: rejected.status, code: rejected.body.code, details: rejected.body.details };
      observed.after = await readRule(rule.id);
      observed.engine = prove('empty-destination', [{ method: 'PATCH', path, count: 1 }]);
      return () => {
        assert.equal(control.exit, 0);
        assert.deepEqual(observed.engine.map(row => row.status), [200]);
        assert.notEqual(observed.before.target_channel_id, target_channel_id);
        assert.deepEqual(stable(observed.control), { ...stable(observed.before), target_channel_id });
        assert.equal(observed.rejection.status, 400);
        assert.equal(observed.rejection.code, 'bad_request');
        assert.deepEqual(observed.after, observed.control);
      };
    });
} catch (error) {
  report.fixture_error = safe(error.message).slice(0, 900);
  process.exitCode = 1;
} finally {
  writeFileSync(output + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
