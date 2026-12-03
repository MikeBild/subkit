import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.QA_BASE;
const output = process.env.QA_RECOVERY_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
const {QA_RECOVERY_PROJECT: project, QA_RECOVERY_RUNTIME: runtime, QA_RECOVERY_CLI: cli} = process.env;
assert.match(project, /^subkit-recovery-operations-[a-z0-9]+$/);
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
const receipts = [];
const fixture = createServer((req, res) => {
  const send = (body, status = 200) => {
    res.writeHead(status, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/issuer/jwks') return send({keys: [jwk]});
  if (req.method === 'GET' && req.url === '/issuer/.well-known/openid-configuration')
    return send({issuer, jwks_uri: issuer + '/jwks'});
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname === '/meter') {
    const unit = url.searchParams.get('unit');
    if (!['A-one', 'B-one'].includes(unit)) return send({code: 'unknown_unit'}, 400);
    receipts.push(unit);
    record('receiver', {unit, invocation: receipts.length});
    return send({accepted: unit}, receipts.length <= 2 ? 200 : 429);
  }
  if (req.method === 'GET' && req.url === '/status') return send({ok: true});
  send({code: 'fixture_route_not_found'}, 404);
});
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const provider = 'http://127.0.0.1:' + fixture.address().port;
issuer = provider + '/issuer';
const encode = body => Buffer.from(JSON.stringify(body)).toString('base64url');
function mint(subject) {
  const iat = Math.floor(Date.now() / 1000);
  const input = encode({alg: 'ES256', kid: 'qa'}) + '.' + encode({
    iss: issuer, aud: 'budget-qa', sub: subject, jti: randomUUID(), iat, exp: iat + 1800, tier: 'member',
  });
  return input + '.' + sign('sha256', Buffer.from(input), {
    key: privateKey, dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
}
const subjects = {A: randomUUID(), B: randomUUID()};
const callers = {A: mint(subjects.A), B: mint(subjects.B)};
const workflow = randomUUID();
const workflowPath = '/v1/workflows/' + workflow;

async function call(method, path, key, body, expected, headers = {}) {
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(25000),
    headers: {...headers, 'content-type': 'application/json', ...(key && {authorization: 'Bearer ' + key})},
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

async function launch(who, unit, headers) {
  return call('POST', '/v1/executions', callers[who], {
    workflow_id: workflow, async: true, idempotency_key: unit, input: {unit},
  }, undefined, headers);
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
function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function compose(...args) {
  execFileSync('docker', ['compose', '-p', project, '-f', runtime + '/evidence/docker-compose.yml',
    '-f', runtime + '/ports.yml', ...args], {stdio: 'ignore', timeout: 90000});
}

async function exerciseObjectStore(operator) {
  function files(...args) {
    return execFileSync(cli, ['files', ...args], {
      env: {...process.env, HOME: runtime + '/home', SUBKIT_ENGINE_URL: base,
        SUBKIT_API_KEY: operator, NO_UPDATE_CHECK: '1'},
      stdio: ['ignore', 'pipe', 'pipe'], timeout: 25000,
    });
  }
  const bytes = Buffer.from('Synthetic stock count: 31 sealed totes.\n');
  const path = runtime + '/stock.txt';
  writeFileSync(path, bytes);
  const file = JSON.parse(files('upload', path, '--json'));
  assert.match(file.id, /^fid_[a-f0-9-]{36}$/);
  const route = '/v1/files/' + file.id + '/content';
  function read(path) {
    const content = runtime + '/audit-http-content';
    const response = spawnSync('curl', ['--noproxy', '*', '--http1.1', '--max-time', '15',
      '--silent', '--show-error', '--output', content, '--write-out', '%{http_code}',
      '--config', '-', base + path], {
      input: 'header = "Authorization: Bearer ' + operator + '"\n', encoding: 'utf8', timeout: 18000,
    });
    const status = Number(response.stdout);
    const result = {at: new Date().toISOString(), route: path, transport_exit: response.status};
    if (!Number.isInteger(status) || status < 100) return result;
    result.http = status;
    if (response.status !== 0) return result;
    const raw = readFileSync(content);
    if (status === 200 && path === route) result.hash = digest(raw);
    else {
      try {
        const body = JSON.parse(raw);
        result.code = body.code;
        result.file_id = body.id;
      } catch {
        result.body_not_json = true;
      }
    }
    return result;
  }
  const filePath = '/v1/files/' + file.id;
  const before = read(route);
  assert.equal(before.http, 200);
  assert.equal(before.hash, digest(bytes));
  let during;
  let stopped;
  try {
    compose('stop', 'object-store');
    const running = execFileSync('docker', ['compose', '-p', project,
      '-f', runtime + '/evidence/docker-compose.yml', '-f', runtime + '/ports.yml',
      'ps', '--status', 'running', '-q', 'object-store'], {encoding: 'utf8'});
    stopped = running.trim() === '';
    assert.ok(stopped, 'Object store must be stopped');
    const metadataDuring = read(filePath);
    record('outage-metadata-control', metadataDuring);
    during = read(route);
    during.metadata_control = metadataDuring;
    record('outage-engine-read', {file_id: file.id, ...during});
  } finally {
    compose('up', '-d', '--wait', '--wait-timeout', '60', 'object-store');
  }
  const after = read(route);
  const metadata = read(filePath);
  const cliHash = digest(files('download', file.id, '--output', '-'));
  const expected = 'HTTP 500 with internal_error during the confirmed outage (http-api.en.md:261), then the original file ID and bytes after recovery.';
  const actual = {before, during, after, cliHash, storeStopped: stopped, sameFile: metadata.file_id === file.id};
  if (!Number.isInteger(during.http)) {
    record('goal', {id: 'operator-recover-file-bytes-after-object-store-outage', expected, actual, status: 'inconclusive'});
    process.exitCode = 1;
  } else {
    goal('operator-recover-file-bytes-after-object-store-outage', expected, actual,
      during.http === 500 && during.code === 'internal_error' && after.http === 200 &&
      after.hash === before.hash && cliHash === before.hash && metadata.file_id === file.id &&
      during.metadata_control.http === 200 && during.metadata_control.file_id === file.id);
  }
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
  await exerciseObjectStore(personal);
  if (process.env.QA_AUDIT_OBJECT_STORE_ONLY !== '1') {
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
  const definition = () => ({
    name: 'Synthetic caller budget', slug: 'synthetic-caller-budget', product_id: 'budget-qa',
    required_caller_kind: 'user', execution_privacy: 'sensitive',
    input_schema: {type: 'object', required: ['unit'], properties: {unit: {type: 'string'}}},
    steps: [
      {id: 'meter', kind: 'request', method: 'GET', connector_id: connector.id,
        path: '/meter', query: {unit: '${input.unit}'} },
      {id: 'result', kind: 'transform', language: 'javascript',
        expression: "return { answer: 'synthetic-budget-output' };"},
    ],
  });
  const created = (await call('POST', '/v1/workflows', personal,
    {id: workflow, ...definition()}, [201])).data;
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

  const first = await complete('A', await launch('A', 'A-one'));
  const second = await complete('B', await launch('B', 'B-one', {'x-subkit-environment': 'prod'}));
  const reopened = [];
  for (const [who, own, peer] of [['A', first, second], ['B', second, first]]) {
    const key = mint(subjects[who]);
    const mine = await call('GET', '/v1/executions/' + own + '/result', key);
    const head = await call('GET', '/v1/executions/' + own, key);
    const other = await call('GET', '/v1/executions/' + peer, key);
    reopened.push({who, own: mine.status, ownOutput: JSON.stringify(mine.data).includes('synthetic-budget-output'),
      sameExecution: head.data.execution_id === own, environment: head.data.execution_environment,
      peer: other.status, peerCode: other.data.code});
  }
  const exactlyOneReceiptEach = receipts.length === 2 && receipts.includes('A-one') && receipts.includes('B-one');
  goal('product-caller-retains-bound-environment-against-client-override',
    'An explicit prod header keeps the run in the product’s dev environment and reaches the approved fixture once.',
    {environments: reopened.map(item => item.environment), receipts, distinctExecutions: first !== second},
    reopened.every(item => item.sameExecution && item.environment === 'dev') && exactlyOneReceiptEach && first !== second);
  goal('product-caller-reopen-own-execution-without-peer-access',
    'Both fresh caller tokens retrieve their own saved result and are refused the peer execution.',
    {reopened, receipts},
    exactlyOneReceiptEach && first !== second &&
      reopened.every(item => item.own === 200 && item.ownOutput && item.sameExecution && [403, 404].includes(item.peer)));
  }
} catch (error) {
  record('interrupted', {reason: error.message.replaceAll(/[a-f0-9-]{36}/g, ':id')});
  throw error;
} finally {
  await browser?.close();
  fixture.close();
}
if (goalFailures) process.exitCode = 1;
