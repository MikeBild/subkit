import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const { QA_BASE: base, QA_USAGE_CLI: cli, QA_COMPOSE_PROJECT: project } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const window = { bucket: 'day', from: '2026-01-10T00:00:00Z', to: '2026-01-11T00:00:00Z' };
const expectations = [
  {
    id: 'usage-recover-cost-report-after-third-grouping-dimension',
    contract: 'apps/engine/src/http/reference/usage-and-costs.en.md:185-191',
    expected: 'Two dimensions return two cost groups. A third returns HTTP 400 with group_by_too_many. Removing it restores the same cost report.',
  },
  {
    id: 'usage-reconcile-result-filtered-cost-through-cli',
    contract: 'apps/engine/src/http/reference/usage-and-costs.en.md:185-193',
    expected: 'HTTP result=error selects only the persisted error cost. CLI selection of the model exclusive to that error reconciles to the same numbers.',
  },
];
const started = new Date().toISOString();
const operations = [];
const cases = [];
const cliSha = createHash('sha256').update(readFileSync(cli)).digest('hex');
const statsRoute = '/v1/stats/llm';

async function request(path, { key, body, method = 'GET' } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  operations.push({ method, path: path.split('?')[0], status: response.status, surface: 'HTTP' });
  return { status: response.status, data: await response.json() };
}

function sql(query) {
  return execFileSync('docker', ['exec', '-i', project + '-postgres-1', 'psql', '-U', 'subkit',
    '-d', 'subkit', '-At', '-v', 'ON_ERROR_STOP=1'], { input: query, encoding: 'utf8' }).trim();
}

function runCli(key, ...flags) {
  const run = spawnSync(cli, ['stats', 'llm', '--json', '--bucket', window.bucket, '--from', window.from,
    '--to', window.to, ...flags], {
    encoding: 'utf8', timeout: 25000,
    env: { PATH: process.env.PATH, HOME: process.cwd() + '/home', SUBKIT_ENGINE_URL: base,
      SUBKIT_API_KEY: key, NO_COLOR: '1', NO_UPDATE_CHECK: '1' },
  });
  if (run.error) throw run.error;
  return { exit: run.status, data: run.stdout.trim() ? JSON.parse(run.stdout) : null,
    error: run.stderr.trim().replaceAll(base, '<loopback>') };
}

function snapshot(report) {
  return { calls: report?.totals?.calls?.total, prompt: report?.totals?.tokens?.prompt,
    cost: report?.cost?.amount, currency: report?.cost?.currency };
}

function assertNumbers(report, calls, prompt, cost) {
  assert.deepEqual(snapshot(report), { calls, prompt, cost, currency: 'USD' });
}

async function check(expectation, execute) {
  const observed = {};
  try {
    await execute(observed);
    cases.push({ ...expectation, status: 'passed', observed });
  } catch (error) {
    cases.push({ ...expectation, status: 'failed', observed, assertion: error.message });
  }
}

function logEvents() {
  return readFileSync('engine.private.log', 'utf8').split('\n').flatMap(line => {
    let event;
    try { event = JSON.parse(line); } catch { return []; }
    if (event.ts < started || event.module !== 'http' ||
        !['request.started', 'request.completed'].includes(event.action)) return [];
    if (!['GET', 'POST', 'PUT'].includes(event.method) || typeof event.path !== 'string' ||
        !event.path.startsWith('/v1/') || !/^(?:[a-f0-9]{32}|cli-[a-z0-9]{16})$/.test(event.trace_id ?? '')) return [];
    return [{ ts: event.ts, action: event.action, method: event.method,
      path: event.path.split('?')[0], status: event.status, trace_id: event.trace_id,
      execution_id: event.execution_id ?? null }];
  });
}

try {
  const boot = await request('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'usage-query@subkit-qa.example',
    tenant_name: 'Synthetic usage query QA', llm_provider: 'mock', llm_api_key: 'synthetic',
  } });
  assert.ok(boot.status >= 200 && boot.status < 300, 'Bootstrap rejected: ' + boot.status);
  const { tenant_id: tenant, api_key: administrator, user_id: user } = boot.data;
  assert.match(tenant, /^[a-f0-9-]{36}$/);
  const identity = await request('/v1/identity/api-keys', { key: administrator, method: 'POST',
    body: { owner_kind: 'user', owner_id: user, name: 'Synthetic usage reader',
      expires_at: new Date(Date.now() + 3600000).toISOString() } });
  assert.ok(identity.status >= 200 && identity.status < 300);
  const reader = identity.data.plaintext_key;
  const prices = ['qa-query-success', 'qa-query-error'].map(model => ({
    model, input_per_mtok: 10, output_per_mtok: 0,
  }));
  const rates = await request('/v1/settings/tokens.prices?tenant=' + tenant, {
    key: reader, method: 'PUT', body: { value: prices },
  });
  assert.equal(rates.status, 200);
  const usd = await request('/v1/settings/tokens.currency?tenant=' + tenant, {
    key: reader, method: 'PUT', body: { value: 'USD' },
  });
  assert.equal(usd.status, 200);
  const readLedger = () => JSON.parse(sql(
    "BEGIN READ ONLY; SELECT json_agg(row_to_json(t) ORDER BY model) FROM " +
    "(SELECT flow,model,result,prompt_tokens FROM llm_usage WHERE tenant_id='" + tenant + "') t; COMMIT;"
  ).split('\n').find(line => line.startsWith('[')));
  sql("INSERT INTO llm_usage (tenant_id,flow,model,prompt_tokens,completion_tokens,total_tokens,result,created_at,month_bucket) VALUES " +
    "('" + tenant + "','conversation','qa-query-success',75000,0,75000,'success','2026-01-10T08:00:00Z',202601)," +
    "('" + tenant + "','conversation','qa-query-error',25000,0,25000,'error','2026-01-10T10:00:00Z',202601);");
  const ledger = readLedger();
  writeFileSync('evidence/fixture.json', JSON.stringify(ledger, null, 2) + '\n');
  const stats = (key, query = {}) => request(statsRoute + '?' + new URLSearchParams({ ...window, ...query }), { key });
  const retry = ms => new Promise(resolve => setTimeout(resolve, ms));
  await retry(1800);

  await check(expectations[0], async observed => {
    const group_by = 'model,flow';
    const before = await stats(reader, { group_by });
    const rejected = await stats(reader, { group_by: group_by + ',workflow' });
    const cliRejected = runCli(reader, '--group-by', group_by + ',workflow');
    operations.push({ method: 'GET', path: statsRoute, status: 400, surface: 'CLI rejected grouping' });
    const recovered = runCli(reader, '--group-by', group_by);
    operations.push({ method: 'GET', path: statsRoute, status: 200, surface: 'CLI corrected grouping' });
    const independent = await stats(administrator, { group_by });
    Object.assign(observed, { before, rejected, cliRejected, recovered, independent });
    assert.equal(before.status, 200);
    assertNumbers(before.data, 2, 100000, 1);
    assert.deepEqual(before.data.groups.map(row => [row.key.model, row.key.flow]).sort(),
      [['qa-query-error', 'conversation'], ['qa-query-success', 'conversation']]);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.code, 'bad_request');
    assert.equal(rejected.data.details?.reason, 'group_by_too_many');
    assert.notEqual(cliRejected.exit, 0);
    assert.equal(recovered.exit, 0);
    assert.equal(independent.status, 200);
    assert.deepEqual(recovered.data, independent.data);
    assert.deepEqual(independent.data, before.data);
    assert.deepEqual(readLedger(), ledger);
  });

  await check(expectations[1], async observed => {
    const errors = await stats(reader, { result: 'error' });
    const success = await stats(administrator, { result: 'success' });
    const all = await stats(administrator);
    const independent = runCli(reader, '--model', 'qa-query-error');
    operations.push({ method: 'GET', path: statsRoute, status: 200, surface: 'CLI error-only fixture model' });
    Object.assign(observed, { errors, success, all, independent });
    assert.deepEqual([errors.status, success.status, all.status, independent.exit], [200, 200, 200, 0]);
    assertNumbers(errors.data, 1, 25000, 0.25);
    assertNumbers(success.data, 1, 75000, 0.75);
    assertNumbers(all.data, 2, 100000, 1);
    assert.deepEqual(snapshot(independent.data), snapshot(errors.data));
    assert.deepEqual(readLedger(), ledger);
  });
} finally {
  const events = logEvents();
  writeFileSync('evidence/engine-requests.jsonl', events.map(event => JSON.stringify(event)).join('\n') + '\n');
  const completions = events.filter(event => event.action === 'request.completed');
  let evidenceError = null;
  try {
    assert.deepEqual(completions.map(event => [event.method, event.path, event.status, event.trace_id.startsWith('cli-')]),
      operations.map(operation => [operation.method, operation.path, operation.status, operation.surface.startsWith('CLI ')]));
    for (const [index, event] of completions.entries()) {
      assert.ok(events.some(start => start.action === 'request.started' && start.trace_id === event.trace_id &&
        start.path === event.path && start.method === event.method && start.ts <= event.ts));
      operations[index].trace_id = event.trace_id;
    }
  } catch (error) {
    evidenceError = error.message;
  }
  writeFileSync('evidence/result.json', JSON.stringify({
    release: process.env.QA_RELEASE_TAG, started, ended: new Date().toISOString(),
    cli_sha256: cliSha, engine_sha256: process.env.QA_SIGNED_ENGINE_SHA,
    operations, evidence_error: evidenceError, cases,
  }, null, 2) + '\n');
  if (evidenceError || cases.length !== expectations.length || cases.some(row => row.status !== 'passed')) {
    process.exitCode = 1;
  }
}
