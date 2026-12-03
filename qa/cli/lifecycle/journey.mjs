import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { Agent, get } from 'node:http';

const env = process.env;
const profile = env.QA_FIRST_CLI_HOME + '/.subkit/config.json';
const keys = '/v1/identity/api-keys';
const workflows = '/v1/workflows';
const status = '/v1/bootstrap/status';
const mock = randomBytes(20).toString('hex');
const secrets = [env.QA_FIRST_BOOTSTRAP, mock];
const report = {
  release: JSON.parse(env.QA_RELEASE).tag,
  engine_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_sha256: env.QA_FIRST_CLI_SHA,
  cases: [],
};
let admin;

function save() {
  writeFileSync(env.QA_FIRST_OUTPUT + '/result.json', JSON.stringify(report, null, 2) + '\n');
}

function redact(text) {
  for (const secret of secrets) text = text.replaceAll(secret, '[redacted]');
  return text.replace(/wf_live_[\w-]+/g, '[redacted]').replace(/[a-f0-9]{48,}/gi, '[redacted]');
}

function cli(row, args, { key, input } = {}) {
  const result = spawnSync(env.QA_FIRST_CLI, args, {
    input, encoding: 'utf8', timeout: 20000,
    env: { PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, NO_UPDATE_CHECK: '1', NO_COLOR: '1',
      ...(key ? { SUBKIT_API_KEY: key, SUBKIT_ENGINE_URL: env.QA_BASE } : {}) },
  });
  assert.ifError(result.error);
  const trace = { args: args.map(redact), exit: result.status,
    stdout: redact(result.stdout).slice(0, 500), stderr: redact(result.stderr).slice(0, 700) };
  row.cli.push(trace);
  return result;
}

async function http(row, path, { key = admin, method = 'GET', body, label } = {}) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(10000),
    headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body) });
  const data = await response.json().catch(() => null);
  row.http.push({ method, path, label, status: response.status, code: data?.code ?? data?.error?.code });
  return { status: response.status, data };
}

async function journey(id, expected, run, needsAdmin = true) {
  const row = { id, expected, cli: [], http: [], observed: {} };
  report.cases.push(row);
  if (needsAdmin && !admin) {
    row.status = 'blocked';
    row.reason = 'No authenticated setup profile was available.';
  } else {
    try {
      await run(row, row.observed);
      row.status = 'passed';
    } catch (error) {
      row.status = 'inconclusive';
      row.reason = redact(String(error.message)).slice(0, 600);
      process.exitCode = 1;
    }
  }
  save();
}

function setup(row, token) {
  return cli(row, ['init', '--token', token, '--engine-url', env.QA_BASE,
    '--profile', 'lifecycle', '--admin-email', 'lifecycle@example.test',
    '--tenant-name', 'Synthetic Lifecycle', '--llm-provider', 'mock', '--llm-api-key', mock]);
}

function issue(row, name, expires) {
  const args = ['apikeys', 'create', '--name', name, '--scopes', 'workflow:read'];
  if (expires) args.push('--expires', expires);
  const result = cli(row, args);
  assert.equal(result.status, 0, 'Key issuance exit');
  const key = JSON.parse(result.stdout);
  assert.ok(key.id && key.plaintext_key, 'Issue response has ID and one-time key');
  secrets.push(key.plaintext_key);
  row.cli.at(-1).stdout = '[one-time key response withheld]';
  return key;
}

async function poll(row, agent, credential, label) {
  return new Promise((resolve, reject) => {
    const request = get(env.QA_BASE + workflows, {
      agent, headers: { Authorization: 'Bearer ' + credential }, timeout: 5000,
    }, response => {
      response.resume();
      response.on('end', () => {
        row.http.push({ method: 'GET', path: workflows, label, status: response.statusCode,
          reused_socket: request.reusedSocket });
        resolve(response.statusCode);
      });
      response.on('error', reject);
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('Polling timed out')));
  });
}

await journey('cli-bootstrap-reject-wrong-token-and-retry',
  'Reject a wrong bootstrap token without saving a profile or completing setup. A valid token can then establish the sole intended administrator.',
  async (row, actual) => {
    const wrong = randomBytes(32).toString('hex');
    secrets.push(wrong);
    actual.pendingBefore = (await http(row, status)).data?.pending;
    const refused = setup(row, wrong);
    actual.pendingAfterRejection = (await http(row, status)).data?.pending;
    actual.profileAfterRejection = existsSync(profile);
    const correct = setup(row, env.QA_FIRST_BOOTSTRAP);
    actual.completed = (await http(row, status)).data?.completed;
    if (correct.status === 0 && existsSync(profile)) {
      admin = JSON.parse(readFileSync(profile, 'utf8')).profiles.lifecycle.api_key;
      secrets.push(admin);
      const users = await http(row, '/v1/identity/users');
      actual.intendedAdmins = users.data?.items?.filter(user => user.email === 'lifecycle@example.test' && user.role === 'admin').length;
      actual.adminCount = users.data?.items?.filter(user => user.role === 'admin').length;
    }
    assert.ok(actual.pendingBefore && actual.pendingAfterRejection && !actual.profileAfterRejection);
    assert.match(refused.stderr, /invalid_token/i);
    assert.notEqual(refused.status, 0);
    assert.ok(actual.completed);
    assert.equal(actual.intendedAdmins, 1);
    assert.equal(actual.adminCount, 1);
  }, false);

await journey('cli-issue-least-privilege-key-once',
  'A named key works for workflow reads and cannot change workflows. The key value is shown only at issuance.',
  async (row, actual) => {
    const issued = issue(row, 'inventory-reader');
    const inventory = await http(row, keys);
    const saved = inventory.data?.items?.find(item => item.id === issued.id);
    const read = await http(row, workflows, { key: issued.plaintext_key });
    const target = read.data?.items?.[0];
    assert.ok(target?.id, 'Expected a seeded workflow for the read and write control');
    const targetPath = workflows + '/' + target.id;
    const before = await http(row, targetPath);
    const denied = await http(row, targetPath + '/metadata', { key: issued.plaintext_key, method: 'PATCH',
      body: { name: 'Unexpected unauthorized edit' } });
    const after = await http(row, targetPath);
    actual.keyName = saved?.name;
    actual.scopes = saved?.scopes;
    actual.keyAbsentFromInventory = !JSON.stringify(inventory.data).includes(issued.plaintext_key);
    actual.workflowUnchanged = JSON.stringify(before.data) === JSON.stringify(after.data);
    const control = await http(row, targetPath + '/metadata', { method: 'PATCH',
      body: { name: 'Authorized lifecycle control' }, label: 'administrator write control' });
    const changed = await http(row, targetPath);
    actual.adminWritePersisted = control.status === 200 && changed.data?.name === 'Authorized lifecycle control';
    assert.equal(inventory.status, 200);
    assert.equal(actual.keyName, 'inventory-reader');
    assert.deepEqual(actual.scopes, ['workflow:read']);
    assert.equal(read.status, 200);
    assert.equal(before.status, 200);
    assert.equal(after.status, 200);
    assert.equal(denied.status, 403);
    assert.ok(actual.workflowUnchanged && actual.keyAbsentFromInventory && actual.adminWritePersisted);
  });

await journey('cli-revoke-one-key-during-continuous-calls',
  'Revocation stops the next requests from an already connected polling client while a sibling credential retains access.',
  async (row, actual) => {
    const current = issue(row, 'retiring-poller');
    const sibling = issue(row, 'surviving-poller');
    const client = new Agent({ keepAlive: true, maxSockets: 1 });
    try {
      const read = (key, label) => poll(row, client, key.plaintext_key, label);
      actual.before = [await read(current, 'target before'), await read(current, 'target repeat')];
      actual.revokeExit = cli(row, ['apikeys', 'revoke', current.id]).status;
      actual.after = [await read(current, 'target after'), await read(current, 'target repeat after')];
      actual.sibling = await read(sibling, 'sibling after');
      const inventory = await http(row, keys);
      const record = inventory.data?.items?.find(item => item.id === current.id);
      actual.targetInactive = inventory.status === 200 && (!record || Boolean(record.revoked_at));
      actual.reusedSocket = row.http.some(entry => entry.label === 'target after' && entry.reused_socket);
      assert.deepEqual(actual.before, [200, 200]);
      assert.equal(actual.revokeExit, 0);
      assert.deepEqual(actual.after, [401, 401]);
      assert.equal(actual.sibling, 200);
      assert.ok(actual.targetInactive && actual.reusedSocket);
    } finally {
      client.destroy();
    }
  });

await journey('cli-expiring-key-recover-scheduled-caller',
  'A working credential expires automatically, the CLI identifies an authentication failure and a fresh credential restores access.',
  async (row, actual) => {
    const expires = new Date(Date.now() + 12000).toISOString();
    const current = issue(row, 'expiring-report', expires);
    actual.expiresAt = expires;
    const args = ['workflows', 'list', '--json'];
    const use = key => cli(row, args, { key: key.plaintext_key });
    actual.cliBefore = use(current).status;
    actual.httpBefore = (await http(row, workflows, { key: current.plaintext_key, label: 'before expiry' })).status;
    await pause(Math.max(0, Date.parse(expires) - Date.now()) + 1200);
    const expired = use(current);
    actual.cliAfter = expired.status;
    actual.httpAfter = (await http(row, workflows, { key: current.plaintext_key, label: 'after expiry' })).status;
    actual.diagnostic = redact(expired.stderr || expired.stdout).slice(0, 700);
    actual.authenticationDiagnostic = /unauthori[sz]ed|authenticat|api.key|token|credential/i.test(actual.diagnostic);
    const replacement = issue(row, 'replacement-report');
    actual.cliReplacement = use(replacement).status;
    actual.httpReplacement = (await http(row, workflows, { key: replacement.plaintext_key, label: 'replacement' })).status;
    assert.equal(actual.cliBefore, 0);
    assert.equal(actual.httpBefore, 200);
    assert.equal(actual.httpAfter, 401);
    assert.notEqual(actual.cliAfter, 0);
    assert.ok(actual.authenticationDiagnostic);
    assert.equal(actual.cliReplacement, 0);
    assert.equal(actual.httpReplacement, 200);
  });

await journey('cli-vault-reveal-requires-confirmation-and-audits',
  'A secret is masked in metadata, reveal without confirmation discloses nothing and adds no reveal event, and the confirmed reveal records exactly one correlated event.',
  async (row, actual) => {
    const value = randomBytes(27).toString('hex');
    secrets.push(value);
    const added = cli(row, ['vault', 'add', 'lifecycle-fixture', '--json'], { input: value + '\n' });
    assert.equal(added.status, 0);
    const { id } = JSON.parse(added.stdout);
    const path = '/v1/vault/' + id;
    const metadata = await http(row, path);
    const activity = async () => {
      const response = await http(row, path + '/activity');
      assert.equal(response.status, 200);
      return response.data.items.filter(item => item.action === 'vault.item.revealed').length;
    };
    actual.metadataMasked = metadata.status === 200 && !JSON.stringify(metadata.data).includes(value);
    actual.before = await activity();
    const refused = cli(row, ['vault', 'reveal', id]);
    actual.refused = refused.status !== 0 && !(refused.stdout + refused.stderr).includes(value);
    actual.afterRefusal = await activity();
    const confirmed = cli(row, ['vault', 'reveal', id, '--field', 'token', '--yes']);
    actual.confirmedValueMatched = confirmed.status === 0 && confirmed.stdout.trim() === value;
    actual.afterConfirmation = await activity();
    const audit = await http(row, '/v1/audit-log?' + new URLSearchParams({
      action: 'vault.item.revealed', resource_id: id,
    }));
    actual.auditEntries = audit.status === 200 && audit.data?.items?.filter(
      event => event.action === 'vault.item.revealed' && event.resource_id === id).length;
    assert.equal(actual.auditEntries, 1);
    assert.ok(actual.metadataMasked && actual.refused && actual.confirmedValueMatched);
    assert.equal(actual.before, 0);
    assert.equal(actual.afterRefusal, 0);
    assert.equal(actual.afterConfirmation, 1);
  });

const profileHelp = { cli: [] };
const help = cli(profileHelp, ['profile', '--help']);
report.profile_help = { exit: help.status, output: redact(help.stdout + help.stderr).slice(0, 4000) };
save();
