import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const output = env.QA_FIRST_OUTPUT;
const start = Date.now();
const channels = '/v1/notifications/channels';
const execute = promisify(execFile);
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
async function cli(args) {
  const result = await execute(env.QA_FIRST_CLI, ['notifications', 'channels', ...args], { encoding: 'utf8', timeout: 15000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
    SUBKIT_API_KEY: owner, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } }).then(value => ({ ...value, status: 0 }), error => {
    if (typeof error.code !== 'number') throw error;
    return { ...error, status: error.code };
  });
  current.cli.push({ args: ['notifications', 'channels', ...args], exit: result.status, stdout: safe(result.stdout), stderr: safe(result.stderr) });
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
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'channels-owner@example.test', tenant_name: 'Synthetic notification channels',
    llm_provider: 'mock', llm_api_key: 'mock',
  }, 200);
  owner = boot.api_key;
  const issue = id => fixture('/v1/identity/api-keys', {
    owner_kind: 'user', owner_id: id, name: 'Synthetic channel operator',
  }, 201);
  owner = (await issue(boot.user_id)).plaintext_key;
  const peer = await fixture('/v1/identity/users', {
    email: 'channels-peer@example.test', display_name: 'Synthetic notification peer', role: 'admin', invite: {},
  }, 201);
  await fixture('/v1/identity/invites/redeem', { token: peer.invite.plaintext_token }, 200);
  reader = (await issue(peer.id)).plaintext_key;

  const create = id => fixture(channels, {
    workspace_id: 'synthetic-workspace', channel_id: id, platform: 'slack',
    rate_limit_per_minute: 60, default_severity: 'info', active: false,
  }, 201);
  const readChannel = async id => {
    const response = await request(channels, 'GET', undefined, reader);
    assert.equal(response.status, 200);
    const record = response.body.items.find(item => item.id === id);
    assert.ok(record);
    return record;
  };
  const cliPatch = (id, patch) => cli(['update', id, '--config', JSON.stringify(patch)]);
  const stable = ({ updated_at, ...state }) => state;
  const channelBasis = 'apps/engine/src/api/operations/notification-channels.ts:48-54,135-160';

  await test('notification-channel-disjoint-concurrent-patches-preserve-both-edits',
    'Partial updates to different fields preserve both changes and the other channel fields, independently read over HTTP and CLI.',
    [channelBasis, 'apps/engine/src/api/operations/notification-channels.ts:91-107'],
    async observed => {
      const channel = await create('concurrent-edits');
      const path = channels + '/' + channel.id;
      observed.before = await readChannel(channel.id);
      const [cliEdit, httpEdit] = await Promise.all([
        cliPatch(channel.id, { rate_limit_per_minute: 17 }),
        request(path, 'PATCH', { default_severity: 'critical' }, reader),
      ]);
      const reopened = await cli(['get', channel.id]);
      observed.after = await readChannel(channel.id);
      observed.cliExit = cliEdit.exit;
      observed.httpStatus = httpEdit.status;
      observed.cliReadback = reopened.body;
      observed.engine = prove('disjoint-patches', [
        { method: 'PATCH', path, count: 1 },
        { method: 'GET', path: channels, count: 1 },
      ]);
      return () => {
        assert.equal(cliEdit.exit, 0);
        assert.equal(httpEdit.status, 200);
        assert.equal(reopened.exit, 0);
        assert.deepEqual(observed.engine.map(row => row.status), [200, 200]);
        assert.deepEqual(stable(observed.after), {
          ...stable(observed.before), rate_limit_per_minute: 17, default_severity: 'critical',
        });
        assert.deepEqual(reopened.body, observed.after);
      };
    });

  await test('notification-channel-fractional-rate-rejects-entire-update',
    'A mixed-field patch with a fractional rate returns 400 bad_request and leaves the whole record as it was after an accepted integer-rate patch.',
    [channelBasis, 'apps/engine/src/http/openapi.ts:28-39'],
    async observed => {
      const channel = await create('fractional-rate');
      const path = channels + '/' + channel.id;
      observed.before = await readChannel(channel.id);
      const accepted = await cliPatch(channel.id, { rate_limit_per_minute: 1, default_severity: 'warn' });
      observed.afterControl = await readChannel(channel.id);
      const rejected = await request(path, 'PATCH', { rate_limit_per_minute: 1.5, default_severity: 'error' });
      observed.rejected = { status: rejected.status, code: rejected.body.code,
        details: rejected.body.details ?? null };
      observed.afterRejection = await readChannel(channel.id);
      observed.engine = prove('fractional-rate', [{ method: 'PATCH', path, count: 1 }]);
      return () => {
        assert.equal(accepted.exit, 0);
        assert.deepEqual(observed.engine.map(row => row.status), [200]);
        assert.deepEqual(stable(observed.afterControl), {
          ...stable(observed.before), rate_limit_per_minute: 1, default_severity: 'warn',
        });
        assert.equal(observed.rejected.status, 400);
        assert.equal(observed.rejected.code, 'bad_request');
        assert.deepEqual(observed.afterRejection, observed.afterControl);
      };
    });
} catch (error) {
  report.fixture_error = safe(error.message).slice(0, 900);
  process.exitCode = 1;
} finally {
  writeFileSync(output + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
