import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.QA_BASE;
const output = process.env.QA_BUDGET_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(process.env.QA_BUDGET_POSTGRES, /^subkit-caller-budget-[a-z0-9]+-postgres-1$/);
const record = (event, observation) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...observation}) + '\n');
let goalFailures = 0;
const goal = (id, expected, actual, passed) => {
  record('goal', {id, expected, actual, status: passed ? 'passed' : 'failed'});
  if (!passed) goalFailures++;
};
const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'P-256'});
const jwk = {...publicKey.export({format: 'jwk'}), kid: 'qa', alg: 'ES256', use: 'sig'};
let issuer;
let invocations = 0;
const fixture = createServer((req, res) => {
  const send = (body, status = 200) => {
    res.writeHead(status, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/issuer/jwks') return send({keys: [jwk]});
  if (req.method === 'GET' && req.url === '/issuer/.well-known/openid-configuration')
    return send({issuer, jwks_uri: issuer + '/jwks'});
  if (req.method === 'GET' && req.url === '/meter') {
    invocations++;
    record('provider-invocation', {invocations, synthetic: true});
    return send({answer: 'synthetic-budget-output', units: 1}, invocations <= 8 ? 200 : 429);
  }
  if (req.method === 'GET' && req.url === '/status') return send({ok: true});
  send({code: 'fixture_route_not_found'}, 404);
});
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const provider = 'http://127.0.0.1:' + fixture.address().port;
issuer = provider + '/issuer';
const encode = body => Buffer.from(JSON.stringify(body)).toString('base64url');
function mint() {
  const iat = Math.floor(Date.now() / 1000);
  const input = encode({alg: 'ES256', kid: 'qa'}) + '.' + encode({
    iss: issuer, aud: 'budget-qa', sub: randomUUID(), iat, exp: iat + 1800, tier: 'member',
  });
  return input + '.' + sign('sha256', Buffer.from(input), {
    key: privateKey, dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
}
const callers = {A: mint(), B: mint()};
const workflow = randomUUID();
const workflowPath = '/v1/workflows/' + workflow;

async function call(method, path, key, body, expected) {
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(25000),
    headers: {'content-type': 'application/json', ...(key && {authorization: 'Bearer ' + key})},
    ...(body !== undefined && {body: JSON.stringify(body)}),
  });
  const data = await response.json().catch(() => ({}));
  const code = typeof data.code === 'string' && /^[a-z_]+$/.test(data.code) ? data.code : undefined;
  record('http', {method, route: path.replaceAll(/[a-f0-9-]{36}/g, ':id').split('?')[0],
    status: response.status, code});
  if (expected) assert.ok(expected.includes(response.status), method + ' ' +
    path.replaceAll(/[a-f0-9-]{36}/g, ':id') + ' HTTP ' + response.status + ' ' + (code ?? ''));
  return {status: response.status, data};
}

function sql(query) {
  return execFileSync('docker', ['exec', '-i', process.env.QA_BUDGET_POSTGRES,
    'psql', '-X', '-U', 'subkit', '-d', 'subkit', '-At', '-v', 'ON_ERROR_STOP=1'],
  {input: 'BEGIN READ ONLY;\n' + query + '\nROLLBACK;', encoding: 'utf8'})
    .split('\n').find(line => line.startsWith('[') || /^\d+$/.test(line));
}
function ledger() {
  return JSON.parse(sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM
    (SELECT unit_key, state, metered, billable, day::text,
      dense_rank() OVER (ORDER BY principal_id) AS principal_group
    FROM caller_budget_units WHERE product_id='budget-qa' AND bucket='synthetic'
    ORDER BY unit_key) t;`));
}
function executionCount() {
  return Number(sql(`SELECT count(*) FROM executions WHERE workflow_id='${workflow}';`));
}
async function budget(who) {
  const {data} = await call('GET', '/v1/budget', callers[who], undefined, [200]);
  const {usedToday, dailyLimit, day, resetsAt} = data;
  return {usedToday, dailyLimit, day, resetsAt};
}
async function snapshot(label) {
  const state = {A: await budget('A'), B: await budget('B'),
    provider_invocations: invocations, executions: executionCount(), ledger: ledger()};
  record('snapshot', {label, ...state});
  return state;
}
async function launch(who, unit, idempotency = unit) {
  return call('POST', '/v1/executions', callers[who], {
    workflow_id: workflow, async: true, idempotency_key: idempotency, input: {unit},
  });
}
async function complete(who, response) {
  assert.ok([200, 201, 202].includes(response.status),
    'execution admission HTTP ' + response.status + ' ' + response.data.code);
  const id = response.data.execution_id ?? response.data.id;
  assert.match(id, /^[a-f0-9-]{36}$/);
  for (let i = 0; i < 45; i++) {
    const {data} = await call('GET', '/v1/executions/' + id, callers[who], undefined, [200]);
    if (['succeeded', 'success', 'completed'].includes(data.status)) {
      const {data: result} = await call('GET', '/v1/executions/' + id + '/result',
        callers[who], undefined, [200]);
      const hasOutput = JSON.stringify(result).includes('synthetic-budget-output');
      record('terminal', {caller: who, status: data.status, synthetic_output_observed: hasOutput});
      assert.ok(hasOutput, 'expected synthetic workflow output');
      return id;
    }
    assert.ok(!['failed', 'aborted', 'timed_out', 'cancelled'].includes(data.status),
      'execution ended ' + data.status + ' ' + (data.error?.code ?? ''));
    await delay(500);
  }
  throw new Error('Execution did not settle inside fixture deadline');
}
let browser;
try {
  const boot = (await call('POST', '/v1/bootstrap/complete', null, {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'budget@subkit-qa.example',
    tenant_name: 'Synthetic Budget QA', llm_provider: 'mock', llm_api_key: 'mock',
  }, [200, 201])).data;
  const personal = (await call('POST', '/v1/identity/api-keys', boot.api_key, {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Budget QA operator',
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, [200, 201])).data.plaintext_key;
  async function setting(path, value) {
    return (await call(value === undefined ? 'GET' : 'PUT',
      '/v1/settings/' + path, personal, value === undefined ? undefined : {value}, [200])).data.value;
  }
  await setting('egress.mode', 'permissive');
  const providers = await setting('auth.providers');
  await setting('auth.providers', [...providers, {
    protocol: 'oidc_bearer', id: 'qa-bearer', label: 'Synthetic App', issuer_url: issuer,
    jwks_uri: issuer + '/jwks', audience: 'budget-qa', algorithms: ['ES256'],
    required_claims: [{path: 'tier', equals: 'member'}], product_id: 'budget-qa',
    tenant_slug: 'synthetic-budget-qa', reject_anonymous: true,
  }]);
  await setting('products', {...(await setting('products')), 'budget-qa': {
    assistant_workflow_id: workflow, execution_environment: 'dev', budget_bucket: 'synthetic',
  }});
  const connector = (await call('POST', '/v1/connectors', personal, {
    slug: 'qa-meter', name: 'Synthetic metered provider', driver: 'http',
    base_url: provider, environment: 'dev', auth_type: 'none', config: {
      probe_endpoint: {method: 'GET', path: '/status', expected_status: [200, 200]},
    },
  }, [201])).data;
  const definition = limit => ({
    name: 'Synthetic caller budget', slug: 'synthetic-caller-budget', product_id: 'budget-qa',
    required_caller_kind: 'user', execution_privacy: 'sensitive',
    input_schema: {type: 'object', required: ['unit'], properties: {unit: {type: 'string'}}},
    execution_guards: {caller_daily_limit: {bucket: 'synthetic', limit, tz: 'Etc/UTC',
      unit: 'unit', billable_steps: ['meter'], max_metered: 1, commit_when: 'true'},
      input_bytes: {unit: 40}},
    steps: [
      {id: 'meter', kind: 'request', method: 'GET', connector_id: connector.id, path: '/meter'},
      {id: 'result', kind: 'transform', language: 'javascript',
        expression: "return { answer: 'synthetic-budget-output' };"},
    ],
  });
  const created = (await call('POST', '/v1/workflows', personal,
    {id: workflow, ...definition(1)}, [201])).data;
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const page = await browser.newPage();
  await page.goto(base, {waitUntil: 'domcontentloaded'});
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(personal);
  await field.locator('xpath=ancestor::form').locator('button[type="submit"]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const bootView = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    return {status: response.status, csrf: (await response.json()).csrf_token};
  });
  record('cockpit-session', {status: bootView.status, csrf_present: Boolean(bootView.csrf)});
  assert.equal(bootView.status, 200);
  assert.ok(bootView.csrf);
  async function grant(version) {
    assert.match(version, /^[a-f0-9-]{36}$/);
    const preview = (await call('GET',
      workflowPath + '/versions/' + version + '/authority-preview?environment=dev',
      personal, undefined, [200])).data;
    const approval = await page.evaluate(async ({path, csrf, data}) => {
      const response = await fetch(path, {
        method: 'POST', headers: {'x-subkit-csrf': csrf, 'content-type': 'application/json'},
        body: JSON.stringify(data),
      });
      return {status: response.status, code: (await response.json()).code};
    }, {path: workflowPath + '/execution-authorities', csrf: bootView.csrf, data: {
      workflow_version_id: version, execution_environment: 'dev',
      expected_manifest_digest: preview.digest, valid_from: preview.suggested_bounds.valid_from,
      valid_until: new Date(Date.now() + 1800000).toISOString(), max_runs: 8, start_run: false,
    }});
    record('approval', approval);
    assert.equal(approval.status, 201);
  }
  await grant(created.current_version_id);
  const start = await snapshot('before-use');
  assert.deepEqual([start.A.usedToday, start.B.usedToday, start.A.dailyLimit, start.B.dailyLimit,
    start.provider_invocations, start.executions], [0, 0, 1, 1, 0, 0]);
  const first = await complete('A', await launch('A', 'A-one'));
  const charged = await snapshot('A-at-threshold');
  const hold = await launch('A', 'A-two');
  const held = await snapshot('A-held');
  await complete('B', await launch('B', 'B-one'));
  const isolated = await snapshot('B-ran-while-A-held');
  goal('next-operator-caller-budget-caller-isolation', 'B can run with its own allowance while A is held',
    {status: isolated.B.usedToday, provider_delta: isolated.provider_invocations - held.provider_invocations,
      separate_principals: new Set(isolated.ledger.map(row => row.principal_group)).size},
    isolated.B.usedToday === 1 && isolated.A.usedToday === 1 &&
    isolated.provider_invocations === held.provider_invocations + 1 &&
    new Set(isolated.ledger.map(row => row.principal_group)).size === 2);
  const replay = await launch('A', 'A-one');
  const replayState = await snapshot('idempotent-replay');
  goal('next-operator-caller-budget-idempotent-replay',
    'The same operation key returns the existing execution with no new ledger unit or provider request',
    {http: replay.status, replay: replay.data.idempotent_replay ?? false,
      same_execution: first === (replay.data.execution_id ?? replay.data.id), unchanged: JSON.stringify(isolated) === JSON.stringify(replayState)},
    first === (replay.data.execution_id ?? replay.data.id) && replay.data.idempotent_replay === true &&
    JSON.stringify(isolated) === JSON.stringify(replayState));
  const meterHold = await launch('A', 'A-one', 'A-one-new-request');
  const meterState = await snapshot('same-unit-meter-limit');
  goal('next-operator-caller-budget-unit-meter-cap', 'A fresh request for a unit with 1/1 sent calls returns turn_limit with no dispatch',
    {http: meterHold.status, code: meterHold.data.code,
      unchanged: JSON.stringify(replayState) === JSON.stringify(meterState)},
    meterHold.status === 429 && meterHold.data.code === 'turn_limit' &&
    JSON.stringify(replayState) === JSON.stringify(meterState));
  const updated = (await call('PUT', workflowPath, personal, definition(2), [200])).data;
  const readback = (await call('GET', workflowPath, personal, undefined, [200])).data;
  assert.equal(readback.definition?.execution_guards?.caller_daily_limit?.limit, 2);
  assert.notEqual(readback.current_version_id, created.current_version_id);
  assert.equal(readback.current_version_id, updated.current_version_id);
  const health = (await call('GET', '/v1/health', callers.A, undefined, [200])).data;
  record('adjusted-workflow-readback', {dailyLimit: readback.definition.execution_guards.caller_daily_limit.limit,
    version_changed: true, live_readiness: health.ok});
  if (!health.ok) await grant(readback.current_version_id);
  const adjusted = await snapshot('limit-raised');
  const resumed = await launch('A', 'A-two');
  await complete('A', resumed);
  const recovered = await snapshot('A-recovered');
  goal('next-operator-caller-budget-hold-and-recover',
    'A stops at 1/1 with HTTP 429 and no new execution or provider call; approved limit 2 preserves prior usage and allows one new run',
    {hold_http: hold.status, hold_code: hold.data.code, hold_usage: {
      usedToday: hold.data.usage?.usedToday, dailyLimit: hold.data.usage?.dailyLimit},
      unchanged_on_hold: JSON.stringify(charged) === JSON.stringify(held),
      adjusted: adjusted.A, recovered: recovered.A,
      provider_delta: recovered.provider_invocations - adjusted.provider_invocations,
      execution_delta: recovered.executions - adjusted.executions,
      ledger: recovered.ledger},
    hold.status === 429 && hold.data.code === 'rate_limited' &&
    hold.data.usage?.usedToday === 1 && hold.data.usage?.dailyLimit === 1 &&
    JSON.stringify(charged) === JSON.stringify(held) &&
    adjusted.A.usedToday === 1 && adjusted.A.dailyLimit === 2 &&
    recovered.A.usedToday === 2 && recovered.B.usedToday === 1 &&
    recovered.provider_invocations === adjusted.provider_invocations + 1 &&
    recovered.executions === adjusted.executions + 1 && recovered.ledger.length === 3 &&
    recovered.ledger.every(row => row.state === 'committed' && row.billable && row.metered === 1));
} catch (error) {
  record('interrupted', {reason: error.message.replaceAll(/[a-f0-9-]{36}/g, ':id')});
  throw error;
} finally {
  await browser?.close();
  fixture.close();
}
if (goalFailures) process.exitCode = 1;
