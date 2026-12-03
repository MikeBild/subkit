import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const report = { release: PIN.tag, started: new Date().toISOString(), status: 'inconclusive',
  expected: 'Recover the accepted execution ID after response loss, dispatch exactly one report per date and leave the next date runnable.',
  http: [], gateway: [], client: [], sink: [], history: [], controls: [] };
const digest = data => createHash('sha256').update(data).digest('hex');
let key, browser;
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  report.http.push({ method, route: path, expected: status, actual: result.status, code: result.data?.code });
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage({ locale:'en-US', viewport:{width:1500,height:900} });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({timeout:12000});
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor({timeout:12000});
  return { page, csrf };
}

const listen = async handler => {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
};
async function body(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}
const sink = await listen(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/reports') { res.writeHead(404).end(); return; }
  const value = JSON.parse(await body(req));
  const receipt = { dispatch: report.sink.length + 1, report: value };
  const committed = { at: new Date().toISOString(), ...receipt };
  report.sink.push(committed);
  appendFileSync(join(evidence,'sink-ledger.jsonl'), JSON.stringify(committed)+'\n');
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(receipt));
});
let dropped = false;
const gateway = await listen(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/executions') { res.writeHead(404).end(); return; }
  try {
    const raw = await body(req);
    const headers = Object.fromEntries(['authorization','content-type','idempotency-key']
      .filter(name => req.headers[name] !== undefined).map(name => [name, req.headers[name]]));
    const upstream = await fetch(base + req.url, { method: 'POST', headers, body: raw, signal: AbortSignal.timeout(12000) });
    const payload = await upstream.text();
    const value = JSON.parse(payload);
    const discard = !dropped && upstream.status === 202 && Boolean(value.execution_id);
    report.gateway.push({ at: new Date().toISOString(), key: headers['idempotency-key'], bodySha256: digest(raw),
      upstreamStatus: upstream.status, response: value, downstream: discard ? 'socket closed before response headers' : 'forwarded' });
    if (discard) {
      dropped = true;
      res.destroy();
      return;
    }
    res.writeHead(upstream.status, { 'content-type': 'application/json' }).end(payload);
  } catch (err) {
    report.gateway.push({ error: String(err.message) });
    if (!res.destroyed) res.writeHead(502).end();
  }
});

async function send(label, origin, idempotencyKey, raw) {
  const started = performance.now();
  const observation = { label, key: idempotencyKey, bodySha256: digest(raw), receivedHeaders: false };
  report.client.push(observation);
  try {
    const response = await fetch(origin + '/v1/executions', { method: 'POST', signal: AbortSignal.timeout(12000),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: raw });
    observation.receivedHeaders = true;
    observation.http = response.status;
    observation.response = await response.json();
  } catch (error) {
    observation.transport = error.cause?.code ?? error.name;
  } finally {
    observation.elapsedMs = Math.round(performance.now() - started);
  }
  return observation;
}

async function completed(execution) {
  for (let i = 0; i < 45; i++) {
    const run = await api('/v1/executions/' + execution);
    if (!['queued','running'].includes(run.status)) {
      assert.equal(run.status, 'succeeded');
      assert.equal(run.hold_writes, false);
      return run;
    }
    await delay(300);
  }
  throw new Error('Execution did not complete');
}

try {
  const initialized = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token','utf8'), admin_email: 'report-operator@example.test',
    tenant_name: 'Synthetic Day Close QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  key = initialized.api_key;
  key = (await api('/v1/identity/api-keys', { method:'POST',status:201,body:{
    owner_kind:'user',owner_id:initialized.user_id,name:'Synthetic report operator',
  } })).plaintext_key;
  await api('/v1/settings/egress.mode', { method:'PUT',body:{value:'permissive'} });
  const session = await signIn();
  const connector = await api('/v1/connectors', {method:'POST',status:201,body:{
    name:'Synthetic report ledger',slug:'qa-report-ledger',driver:'http',auth_type:'none',environment:'dev',base_url:sink.origin,
  }});
  const definition = { name:'Synthetic End of Day Report', slug:'qa-synthetic-end-of-day',
    input_schema:{type:'object',required:['date','total_cents'],properties:{date:{type:'string'},total_cents:{type:'integer'}}},
    steps:[{id:'deliver',kind:'request',method:'POST',connector_id:connector.id,path:'/reports',
      headers:{'Content-Type':'application/json'}, body:{date:'${input.date}',total_cents:'${input.total_cents}'},
      boundary:{variables:{},max_body_bytes:1024,max_calls:1}}] };
  const draft = await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
  const workflowPath = '/v1/workflows/' + draft.workflow_id;
  const review = await api(workflowPath+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const authority = await api(workflowPath+'/execution-authorities',{...session,method:'POST',status:201,body:{
    workflow_version_id:draft.version_id,expected_manifest_digest:review.digest,execution_environment:'dev',
    ...review.suggested_bounds,max_runs:6,activation:{expected_current_version_id:null},
  }});
  report.workflow = { id:draft.workflow_id, version:draft.version_id, approval:authority.id, digest:review.digest };
  assert.equal(report.sink.length,0);
  const request = (date,total_cents) => JSON.stringify({source:'saved',workflow_id:draft.workflow_id,
    input:{date,total_cents},async:true,execution_authority_id:authority.id});
  const first = request('2026-11-23',6025);
  const dayOneKey = 'daily-report-2026-11-23';
  const lost = await send('first reply lost',gateway.origin,dayOneKey,first);
  assert.equal(lost.receivedHeaders,false);
  assert.equal(lost.response,undefined);
  const accepted = report.gateway[0];
  assert.equal(accepted.upstreamStatus,202);
  assert.equal(accepted.response.hold_writes,false);
  assert.match(accepted.downstream,/before response headers/);

  const retry = await send('sequential recovery',gateway.origin,dayOneKey,first);
  assert.equal(retry.response?.execution_id,accepted.response.execution_id);
  assert.equal(retry.response?.idempotent_replay,true);
  assert.equal(report.gateway[1].bodySha256,accepted.bodySha256);
  const recovered = await completed(retry.response.execution_id);
  assert.deepEqual(report.sink.map(r=>r.report),[{date:'2026-11-23',total_cents:6025}]);

  const next = await send('next business date',base,'daily-report-2026-11-24',request('2026-11-24',7450));
  assert.equal(next.http,202);
  assert.notEqual(next.response.execution_id,recovered.id);
  const nextRun = await completed(next.response.execution_id);
  assert.deepEqual(report.sink.map(r=>r.report),[{date:'2026-11-23',total_cents:6025},{date:'2026-11-24',total_cents:7450}]);

  const raceKey = 'daily-report-concurrent-control';
  const raceBody = request('2026-11-25',8835);
  const pair = await Promise.all(['control request A','control request B'].map(label=>send(label,base,raceKey,raceBody)));
  assert.equal(new Set(pair.map(r=>r.response?.execution_id)).size,1);
  assert.equal(pair.filter(r=>r.response?.idempotent_replay === true).length,1);
  const raceRun = await completed(pair[0].response.execution_id);
  report.controls.push({kind:'two simultaneous supported requests',ids:pair.map(r=>r.response.execution_id),businessGoal:false});
  const expected = [recovered,nextRun,raceRun].map(r=>r.id ?? r.execution_id);
  const list = await api('/v1/executions?workflow_id='+draft.workflow_id);
  assert.deepEqual((list.items ?? list).map(r=>r.id).sort(),[...expected].sort());
  assert.deepEqual(report.sink.map(r=>r.report),[{date:'2026-11-23',total_cents:6025},
    {date:'2026-11-24',total_cents:7450},{date:'2026-11-25',total_cents:8835}]);

  const page = session.page;
  const workflowHistory = base+'/cockpit/workflows/'+draft.workflow_id+'#workflow-section-history';
  for (let index = 0; index < expected.length; index++) {
    await page.goto(workflowHistory);
    const buttons = page.getByTestId('workflow-history').locator('button[data-testid^="workflow-run-"]:visible');
    await buttons.nth(expected.length-1).waitFor({timeout:12000});
    assert.equal(await buttons.count(),expected.length);
    if (!index) await page.getByTestId('workflow-history').screenshot({path:join(evidence,'history-list.png'),animations:'disabled'});
    await buttons.nth(index).click();
    await page.waitForURL(/\/runs\//,{timeout:12000});
    const id = new URL(page.url()).pathname.split('/').at(-1);
    assert.ok(expected.includes(id),'history opens only expected execution IDs');
    const ledgerRow = report.sink[expected.indexOf(id)];
    await page.getByTestId('run-detail-body').waitFor({timeout:12000});
    await page.getByTestId('run-detail-step-0').click();
    const technical = page.getByTestId('run-step-technical');
    await technical.getByText('Technical details',{exact:true}).first().click();
    const output = technical.getByTestId('run-step-output');
    await output.waitFor({timeout:7000});
    const visible = await output.innerText();
    assert.ok(visible.includes(ledgerRow.report.date));
    assert.ok(visible.includes(String(ledgerRow.report.total_cents)));
    report.history.push({id,runStatus:'succeeded',visible});
    await output.screenshot({path:join(evidence,'history-result-'+(index+1)+'.png'),animations:'disabled'});
  }
  assert.deepEqual(report.history.map(r=>r.id).sort(),[...expected].sort());
  const ledger = readFileSync(join(evidence,'sink-ledger.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(ledger,report.sink);
  report.status = 'passed';
} catch (error) {
  const last = browser?.contexts().flatMap(context=>context.pages()).at(-1);
  if (last) {
    report.cockpitFailure = { path:new URL(last.url()).pathname, text:(await last.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(0,1200) };
  }
  report.error = String(error.message).split('\n').slice(0,9).join('\n');
  process.exitCode = 1;
} finally {
  report.finished = new Date().toISOString();
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  await Promise.all([sink,gateway].map(x=>new Promise(resolve=>x.server.close(resolve))));
}
