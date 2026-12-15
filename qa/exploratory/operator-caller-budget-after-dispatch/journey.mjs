import { retryAfterMatches, requestEffectsMatch, budgetMatches, failedHistoryMatches, failedRefusalHistoryMatches, exhaustedBudgetUnchanged } from '../../http-budget/decisions.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.QA_BASE;
const output = process.env.QA_OPERATOR_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
const record = (event, observation) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...observation}) + '\n');
const outcomes = [];
const wire = [];
const goal = (id, expected, actual, passed) => {
  record('goal', {id, expected, actual, status: passed ? 'passed' : 'failed'});
  outcomes.push({id, expected, actual, status: passed ? 'passed' : 'failed'});
};
const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'P-256'});
const jwk = {...publicKey.export({format: 'jwk'}), kid: 'qa', alg: 'ES256', use: 'sig'};
let issuer;
let invocations = 0;
const fixture = createServer(async (req, res) => {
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
  const trace = response.headers.get('traceparent')?.split('-')[1] ?? null;
  const receipt = {method, route:path.split('?')[0], status:response.status, code, trace};
  if ((path.startsWith('/v1/executions') || path === '/v1/budget')) wire.push(receipt);
  if (expected) assert.ok(expected.includes(response.status), method + ' ' +
    path.replaceAll(/[a-f0-9-]{36}/g, ':id') + ' HTTP ' + response.status + ' ' + (code ?? ''));
  return {status: response.status, data, retryAfter: response.headers.get('retry-after')};
}

async function launch(who, unit, idempotency = unit) {
  return call('POST', '/v1/executions', callers[who], {
    workflow_id: workflow, async: true, idempotency_key: idempotency, input: {unit},
  });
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
      unit: 'unit', billable_steps: ['meter'], max_metered: 2, commit_when: 'true'},
      input_bytes: {unit: 40}},
    steps: [
      {id: 'before', kind: 'transform', language: 'javascript',
        expression: "if (input.input.unit === 'before-dispatch') throw new Error('Synthetic failure before provider dispatch'); return {};"},
      {id: 'meter', kind: 'request', method: 'GET', connector_id: connector.id, path: '/meter'},
      {id: 'result', kind: 'transform', language: 'javascript',
        expression: "if (input.input.unit === 'after-dispatch') throw new Error('Synthetic failure after provider dispatch'); return { answer: 'synthetic-budget-output' };"},
    ],
  });
  const created = (await call('POST', '/v1/workflows', personal,
    {id: workflow, ...definition(1)}, [201])).data;
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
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


  const readBudget = async who => {
    const {data} = await call('GET', '/v1/budget', callers[who], undefined, [200]);
    return {used:data.usedToday, limit:data.dailyLimit, raw:data};
  };
  const historyPath = '/v1/executions?workflow_id=' + workflow;
  const history = async who => (await call('GET',historyPath,callers[who],undefined,[200]))
    .data.items.map(item=>({id:item.id,status:item.status}));
  async function settle(who, receipt) {
    if (receipt.status !== 202) return {admission:receipt.status,code:receipt.data.code};
    const id=receipt.data.execution_id ?? receipt.data.id;
    assert.match(id,/^[a-f0-9-]{36}$/);
    for (let i=0;i<70;i++) {
      const value=await call('GET','/v1/executions/'+id,callers[who],undefined,[200]);
      if (['failed','succeeded','aborted','timed_out'].includes(value.data.status)) {
        return {admission:receipt.status,id,status:value.data.status,code:value.data.error?.code ?? null};
      }
      await delay(300);
    }
    return {admission:receipt.status,id,status:'unsettled'};
  }
  const initial = await readBudget('A');
  assert.ok(budgetMatches(initial,0));
  const before = await settle('A',await launch('A','before-dispatch'));
  const refunded = await readBudget('A');
  const earlyRequests = invocations;
  const refundedHistory = await history('A');
  const after = await settle('A',await launch('A','after-dispatch'));
  const charged = await readBudget('A');
  const lateRequests = invocations;
  const chargedHistory = await history('A');
  const reset = charged.raw.resetsAt;
  const beforeRefusal = {budget: charged, usage: charged.used, history: chargedHistory, receiver: invocations};
  const refusalStart = Date.now();
  const refusal = await launch('A','after-quota');
  const refusalEnd = Date.now();
  const refusalRequests = invocations;
  const listed = await history('A');
  const refusalBudget = await readBudget('A');
  const afterRefusal = {budget: refusalBudget, usage: refusalBudget.used, history: listed, receiver: invocations};
  const refusalUnchanged = requestEffectsMatch(beforeRefusal, afterRefusal, null) &&
    exhaustedBudgetUnchanged(beforeRefusal.budget, afterRefusal.budget) &&
    failedRefusalHistoryMatches(chargedHistory, listed, [before.id, after.id]);
  goal('api-caller-gets-retry-after-for-daily-budget-refusal',
    'Daily quota refusal returns 429 rate_limited with Retry-After seconds until the budget reset and no dispatch',
    {knownFailedExecutionIds: [before.id, after.id], status: refusal.status, code: refusal.data.code, retryAfter: refusal.retryAfter, resetsAt: reset, refusalRequests, lateRequests, beforeRefusal, afterRefusal},
    refusal.status === 429 && refusal.data.code === 'rate_limited' && refusalRequests === lateRequests &&
      retryAfterMatches(refusal.retryAfter, reset, refusalStart, refusalEnd) && refusalUnchanged);
  const controlInitial = await readBudget('B');
  const control = await settle('B',await launch('B','control'));
  const controlBudget = await readBudget('B');
  const controlHistory = await history('B');
  const controlResult = control.status === 'succeeded' ? await call('GET','/v1/executions/'+control.id+'/result',callers.B) : null;
  const resultRead = controlResult?.status === 200 && JSON.stringify(controlResult.data).includes('synthetic-budget-output');
  const fresh = await browser.newPage({extraHTTPHeaders:{authorization:'Bearer '+callers.A}});
  const pageResponse = await fresh.goto(base+'/v1/budget');
  assert.equal(pageResponse.status(),200);
  assert.equal((await pageResponse.json()).usedToday,charged.used);
  await fresh.screenshot({path:output+'/budget-after-dispatch-failure.png'});

  const actual={refundedHistory,chargedHistory,controlInitial,controlBudget,controlHistory,beforeRefusal,afterRefusal,initial,before,refunded,earlyRequests,after,charged,lateRequests,
    refusal:{status:refusal.status,code:refusal.data.code},listed,control,resultRead,finalRequests:invocations};
  const passed=before.status==='failed' && typeof before.code==='string' && budgetMatches(refunded,0) && earlyRequests===0 &&
    after.status==='failed' && typeof after.code==='string' && budgetMatches(charged,1) && lateRequests===1 &&
    refusal.status===429 && refusal.data.code==='rate_limited' && refusalUnchanged &&
    failedHistoryMatches(refundedHistory,[before.id]) && failedHistoryMatches(chargedHistory,[before.id,after.id]) &&
    failedHistoryMatches(listed,[before.id,after.id]) &&
    control.status==='succeeded' && resultRead && invocations===2 &&
    budgetMatches(controlInitial,0) && budgetMatches(controlBudget,1) &&
    controlHistory.length===1 && controlHistory[0].id===control.id && controlHistory[0].status==='succeeded';
  goal('api-caller-can-distinguish-budget-refund-before-dispatch-from-charge-after-dispatch',
    'A failure before billable dispatch refunds the unit. A failure after a billable request is sent retains the charge. A fresh unit at quota receives 429 rate_limited without causing a second dispatch.',actual,passed);
  await delay(200);
  const ids=[before.id,after.id,control.id].filter(Boolean);
  const log=readFileSync('engine.private.log','utf8').split('\n').flatMap(line=>{
    try {return [JSON.parse(line)];} catch {return [];}
  }).filter(row=>row.path?.startsWith('/v1/executions') || row.path==='/v1/budget' || ids.includes(row.execution_id))
    .map(row=>({at:row.ts,route:row.path ?? null,status:row.status_code ?? row.status ?? null,
      action:row.action,method:row.method ?? null,trace:row.trace_id ?? null,executionId:row.execution_id ?? null}));
  const missing=wire.filter(call=>!call.trace || !log.some(row=>row.trace===call.trace &&
    row.route===call.route && row.method===call.method && row.status===call.status));
  writeFileSync(output+'/engine-http.jsonl',log.map(row=>JSON.stringify(row)).join('\n')+'\n');
  writeFileSync(output+'/result.json',JSON.stringify({journeys:outcomes,wire,missing},null,2)+'\n');
  assert.equal(missing.length,0);
  assert.ok(ids.every(id=>log.some(row=>row.executionId===id)));
  if (!passed) process.exitCode=1;
} finally {
  await browser?.close();
  fixture.closeAllConnections();
  fixture.close();
}
