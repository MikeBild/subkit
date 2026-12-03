import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {appendFileSync, readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';

const base = process.env.QA_BASE;
const output = process.env.QA_SPEND_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(process.env.QA_SPEND_POSTGRES, /^subkit-monthly-spend-[a-z0-9]+-postgres-1$/);
const record = (event, value) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...value}) + '\n');
const counts = {model: 0, prepare: 0, finished: 0, control: 0};
const orders=[];
const model = 'gpt-4.1-mini';
const fixture = createServer(async (req, res) => {
  const send = (status, value) => {
    res.writeHead(status, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(value));
  };
  if (req.method === 'POST' && req.url === '/v1/responses') {
    let raw = '';
    for await (const data of req) {
      raw += data;
      if (raw.length > 2048) return send(413, {code: 'oversize'});
    }
    const input = JSON.parse(raw);
    if (input.model !== model) return send(400, {code: 'unexpected_model'});
    counts.model++;
    const completionTokens=counts.model===5||counts.model===6?500000:1000000;
    record('fixture-model', {ordinal: counts.model, model,prompt_tokens:0,completion_tokens:completionTokens});
    if (counts.model > 9) return send(429, {code: 'synthetic_invocation_bound'});
    return send(200, {
      model, output_text: 'synthetic priced result',
      usage: {prompt_tokens: 0, completion_tokens: completionTokens, total_tokens: completionTokens},
    });
  }
  const name = req.url?.slice(1);
  if (!(req.method==='POST'&&name==='prepare')&&!(req.method==='GET'&&['finished','control'].includes(name)))
    return send(404,{code:'unsupported_fixture_route'});
  counts[name === 'prepare' ? 'prepare' : name === 'finished' ? 'finished' : 'control']++;
  if(name==='prepare'){
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const {order}=JSON.parse(raw);
    assert.match(order,/^fixture-[1-9]$/);
    orders.push(order);
  }
  record('fixture-step', {name, ordinal: counts[name]});
  send(200, {ok: true, step: name});
});
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const receiver = 'http://127.0.0.1:' + fixture.address().port;
const ordinary = createServer(fixture.listeners('request')[0]);
await new Promise(resolve => ordinary.listen(0, '127.0.0.2', resolve));
const ordinaryReceiver = 'http://127.0.0.2:' + ordinary.address().port;
const budgetPath = '/v1/workspace/spend-limit';
let browser, admin, member;
const hide = value => String(value).replace(/\x1b\[[0-9;]*m/g, '').replaceAll(/[a-f0-9-]{36}/g, ':id').replaceAll(/127\.0\.0\.[12]:\d+/g, 'loopback').replaceAll(/\b[\w.-]+@subkit-qa\.example\b/g, '[synthetic email]');

async function api(method, path, {key = admin, body, want, environment} = {}) {
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: {'content-type': 'application/json', ...(key && {authorization: 'Bearer ' + key}),
      ...(environment && {'x-subkit-environment': environment})},
    ...(body !== undefined && {body: JSON.stringify(body)}),
  });
  const data = await response.json().catch(() => ({}));
  record('http', {method, route: hide(path), status: response.status, code: data.code, detail: response.ok ? undefined : hide(data.message ?? data.error ?? '').slice(0,500)});
  if (want !== undefined) assert.equal(response.status, want, method + ' ' + hide(path) + ' ' + data.code);
  return data;
}
async function waitFor(read, matches, description, timeout = 22000) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    const value = await read();
    if (matches(value)) return value;
    await sleep(400);
  }
  throw new Error('Timeout observing ' + description);
}
function sql(query) {
  return JSON.parse(execFileSync('docker', ['exec', '-i', process.env.QA_SPEND_POSTGRES,
    'psql', '-X', '-qAt', '-U', 'subkit', '-d', 'subkit', '-v', 'ON_ERROR_STOP=1'],
  {input: 'BEGIN READ ONLY;\n' + query + '\nROLLBACK;', encoding: 'utf8'}).trim());
}
function stepCounts(id) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  return sql(`SELECT coalesce(jsonb_object_agg(step_key,n),'{}') FROM
    (SELECT step_key,count(*) AS n FROM execution_steps WHERE execution_id='${id}' AND status='succeeded' GROUP BY step_key) t;`);
}
function usage() {
  return sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM
    (SELECT model, prompt_tokens, completion_tokens, total_tokens, result
     FROM llm_usage WHERE model='gpt-4.1-mini' ORDER BY created_at) t;`);
}
async function login(key) {
  const context = await browser.newContext({locale: 'en-US', timezoneId: 'UTC', viewport: {width: 1440, height: 960}});
  const page = await context.newPage();
  await page.route('**/*', route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.goto(base, {waitUntil: 'domcontentloaded'});
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type="submit"]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({visible: true}).first();
  const navigation = page.getByTestId('nav-settings').filter({visible: true}).first();
  await navigation.or(skip).first().waitFor({timeout: 12000});
  if (await skip.isVisible()) await skip.click();
  const session = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    return {status: response.status, csrf: (await response.json()).csrf_token};
  });
  assert.equal(session.status, 200);
  return {page, context, csrf: session.csrf};
}
async function approve(session, workflow) {
  const path = '/v1/workflows/' + workflow.id;
  const preview = await api('GET', path + '/versions/' + workflow.current_version_id +
    '/authority-preview?environment=dev', {want: 200});
  const receipt = await session.page.evaluate(async ({path, csrf, body}) => {
    const response = await fetch(path, {method: 'POST', headers: {'x-subkit-csrf': csrf,
      'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const value = await response.json();
    return {http: response.status, id: value.id, code: value.code};
  }, {path: path + '/execution-authorities', csrf: session.csrf, body: {
    workflow_version_id: workflow.current_version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from,
    valid_until: new Date(Date.now() + 1800000).toISOString(), max_runs: 10, start_run: false,
  }});
  record('approval', {workflow: workflow.slug, ...receipt});
  assert.equal(receipt.http, 201);
  return receipt.id;
}
async function budgetPage(page) {
  await page.getByTestId('nav-settings').filter({visible: true}).first().press('Enter');
  await page.getByTestId('settings-area-nav').filter({visible: true}).first().waitFor();
  const entry = page.getByTestId('settings-area-nav-usage').filter({visible: true}).first();
  if (await entry.isVisible()) await entry.click();
  else {
    await page.getByTestId('nav-usage').filter({visible: true}).first().click();
    await page.getByTestId('usage-settings-menu').filter({visible: true}).first().click();
    await page.getByTestId('usage-menu-budget').filter({visible: true}).first().click();
  }
  await page.getByTestId('us-spend').waitFor({timeout: 12000});
}
async function uiLimit(page, amount) {
  await page.getByTestId('us-spend-raise').click();
  const changed = page.waitForResponse(response => response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === budgetPath);
  await page.getByTestId('us-spend-choice-' + amount).click();
  const response = await changed;
  const data = await response.json();
  record('budget-ui-update', {http: response.status(), amount, spent: data.spent_usd, state: data.state});
  assert.equal(response.status(), 200);
  assert.equal(data.limit_usd, amount);
}
const readBudget = () => api('GET', budgetPath, {want: 200});
let requestNumber = 0;
async function run(workflow, authority) {
  const value = await api('POST', '/v1/executions', {key: member, environment: 'dev', want: 202,
    body: {source: 'saved', workflow_id: workflow.id, execution_authority_id: authority, input: {order:'fixture-'+(++requestNumber)}, request_source: 'api', idempotency_key: 'spend-fixture-' + requestNumber, async: true}});
  assert.match(value.execution_id, /^[a-f0-9-]{36}$/);
  return value.execution_id;
}
function detail(id) {
  return api('GET', '/v1/executions/' + id, {key: member, want: 200});
}
const state = value => ({status: value.status, waiting_reason: value.waiting_reason, error: value.error?.code,
  execution_id: value.execution_id ?? value.id});
try {
  const boot = await api('POST', '/v1/bootstrap/complete', {key: null, want: 200, body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'finance@subkit-qa.example',
    tenant_name: 'Synthetic workspace spend', llm_provider:process.env.QA_SPEND_TASK_CONTINUE?'openai':'mock',llm_api_key:'synthetic-offline',
    ...(process.env.QA_SPEND_TASK_CONTINUE?{llm_model:'qa-offline'}:{}),
  }});
  const issueKey = (owner, label, key) => api('POST', '/v1/identity/api-keys', {key, want: 201,
    body: {owner_kind: 'user', owner_id: owner, name: label, expires_at: new Date(Date.now() + 3600000).toISOString()}});
  admin = (await issueKey(boot.user_id, 'Finance owner', boot.api_key)).plaintext_key;
  const user = await api('POST', '/v1/identity/users', {want: 201, body: {
    email: 'operator@subkit-qa.example', display_name: 'Synthetic operator', role: 'member', invite: {},
  }});
  await api('POST', '/v1/identity/invites/redeem', {key: null, want: 200,
    body: {token: user.invite.plaintext_token}});
  member = (await issueKey(user.id, 'Ordinary workflow operator', admin)).plaintext_key;
  const identity = await api('GET', '/v1/identity/whoami', {key: member, want: 200});
  assert.equal(identity.id, user.id);
  assert.equal(identity.role_name, 'member');
  record('operator-role', {kind: identity.kind, role: identity.role_name});
  await api('PUT', '/v1/settings/egress.mode', {want: 200, body: {value: 'permissive'}});
  await api('PUT', '/v1/settings/egress.provider_hosts_extra', {want: 200, body: {value: ['127.0.0.1']}});
  await api('PUT', '/v1/settings/tokens.currency?tenant=' + boot.tenant_id, {want: 200, body: {value: 'USD'}});
  await api('PUT', '/v1/settings/tokens.prices?tenant=' + boot.tenant_id, {want: 200,
    body: {value: [{model, input_per_mtok: 0, output_per_mtok: 4},{model:'qa-offline',input_per_mtok:1,output_per_mtok:1}]}});
  const connector = await api('POST', '/v1/connectors', {want: 201, body: {
    name: 'Synthetic priced model', slug: 'monthly-spend-fixture', driver: 'http',
    environment: 'dev', base_url: receiver, auth_type: 'none',
  }});
  const ordinaryConnector = await api('POST', '/v1/connectors', {want: 201, body: {
    name: 'Synthetic non-model steps', slug: 'monthly-work-control', driver: 'http',
    environment: 'dev', base_url: ordinaryReceiver, auth_type: 'none',
  }});
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const setup = await login(admin);
  await budgetPage(setup.page);
  await uiLimit(setup.page, 20);
  const baseline = await readBudget();
  assert.deepEqual([baseline.limit_usd, baseline.currency, baseline.spent_usd], [20, 'USD', 0]);
  const request = (id, path, extra = {}) => ({id, kind: 'request', method: 'GET',
    connector_id: ordinaryConnector.id, path, ...extra});
  const workflow = await api('POST', '/v1/workflows', {want: 201, body: {
    name: 'Synthetic monthly model work', slug: 'monthly-model-work',
    input_schema:{type:'object',properties:{order:{type:'string'}},required:['order']},
    steps: [
      request('prepare', '/prepare',{method:'POST',body:{order:'${input.order}'},boundary:{variables:{},max_body_bytes:128,max_calls:1}}),
      request('ask', '/v1/responses', {connector_id: connector.id, method: 'POST', depends_on: ['prepare'],
        body: {model, input: 'Return a synthetic spend meter result'}}),
      request('finished', '/finished', {depends_on: ['ask']}),
    ],
  }});
  const control = await api('POST', '/v1/workflows', {want: 201, body: {
    name: 'Non-model budget control', slug: 'non-model-budget-control',
    steps: [request('control', '/control')],
  }});
  const authority = await approve(setup, workflow);
  const controlAuthority = await approve(setup, control);
  const attention=async()=> (await api('GET','/v1/attention',{want:200})).items
    .filter(item=>item.reason==='spend_warning').map(({id,reason})=>({id,reason}));
  const inbox=async()=> (await api('GET','/v1/notifications/inbox?limit=100',{want:200})).items
    .map(({id,event_type})=>({id,event_type}));
  const rule=(await api('GET','/v1/notifications/rules',{want:200})).items.find(row=>row.target_channel_id==='_inbox'&&row.active);
  assert.ok(rule,'Active in-app rule');
  const controlTitle='execution.failed';
  const probe=await api('POST','/v1/notifications/rules/'+rule.id+'/test',{body:{event_type:controlTitle,severity:'error',workflow_id:workflow.id,workflow_slug:workflow.slug}});
  const positive=await waitFor(inbox,rows=>rows.some(row=>row.event_type===controlTitle),'in-app positive control',12000)
    .catch(()=>null);
  record('notification-inbox-positive-control',{observed:Boolean(positive),matched:probe.matched,delivered:probe.delivered});
  const before=await inbox();
  const observed=[];
  for(const spent of [4,8,12,16,18]){
    const id=await run(workflow,authority);
    await waitFor(()=>detail(id),value=>value.status==='succeeded','priced execution');
    const budget=await waitFor(readBudget,value=>value.spent_usd===spent,'price '+spent);
    if(spent>=16){
      await waitFor(attention,value=>value.length>0,'warning attention item');
      await sleep(8000);
    }
    observed.push({budget,attention:await attention(),inbox:(await inbox()).filter(row=>!before.some(item=>item.id===row.id)),modelCalls:counts.model});
    record('budget-checkpoint',observed.at(-1));
  }
  await setup.page.getByTestId('nav-overview').filter({visible:true}).first().click();
  const needs=setup.page.getByTestId('attention-section');
  await needs.waitFor();
  const visible=await needs.innerText();
  await needs.screenshot({path:output+'/warning-needs-you.png',mask:[setup.page.getByText(/@subkit-qa\.example/).filter({visible:true})]});
  const warnings=observed.slice(-2);
  const sameWarning=warnings.every(s=>s.attention.length===1)&&warnings[0].attention[0].id===warnings[1].attention[0].id;
  const warningNotices=warnings.map(s=>s.inbox.filter(item=>/spend|budget/i.test(item.event_type)));
  // The released source routes attention notifications through Cockpit Push.
  // The ordinary in-app Inbox is measured separately from that device channel.
  const warningVerdict=sameWarning?'attention_passed_notification_unverified':'failed';
  record('warning-measurement',{verdict:warningVerdict,visible:hide(visible),checkpoints:observed,inboxPositive:Boolean(positive)});
  const threshold=await run(workflow,authority);
  await waitFor(()=>detail(threshold),value=>value.status==='succeeded','sixth priced execution');
  const reached=await waitFor(readBudget,value=>value.state==='reached','exact limit reached');
  assert.equal(reached.spent_usd,20);
  const pending=await run(workflow,authority);
  const parked=await waitFor(()=>detail(pending),value=>value.waiting_reason==='budget','parked workflow');
  const snapshot={...counts};
  assert.equal(orders.filter(order=>order==='fixture-7').length,1);
  await sleep(2000);
  assert.equal((await detail(pending)).waiting_reason,'budget');
  assert.equal(counts.model,snapshot.model);
  const noModel=await run(control,controlAuthority);
  await waitFor(()=>detail(noModel),value=>value.status==='succeeded','non-model control');
  assert.equal(counts.control,1);
  assert.equal(counts.model,snapshot.model);
  await budgetPage(setup.page);
  await setup.page.getByTestId('us-spend').screenshot({path: output + '/budget-reached.png'});
  await uiLimit(setup.page,50);
  const done=await waitFor(()=>detail(pending),value=>value.status==='succeeded','automatic continuation',30000);
  const after=await waitFor(readBudget,value=>value.spent_usd===24,'post-resume usage');
  const finalSteps=stepCounts(pending);
  assert.equal(orders.filter(order=>order==='fixture-7').length,1);
  assert.equal(counts.model,snapshot.model+1);
  assert.equal(counts.finished,snapshot.finished+1);
  const audits=sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM
    (SELECT action, actor_id='${boot.user_id}' AS admin_actor, actor_id='${user.id}' AS member_actor
     FROM audit_log WHERE action LIKE '%spend_limit%' OR action='execution.budget_parked' ORDER BY ts) t;`);
  assert.equal(audits.filter(x=>x.action==='workspace.spend_limit_changed'&&x.admin_actor).length,2);
  await setup.page.getByTestId('us-spend').screenshot({path:output+'/budget-raised.png'});
  const result={warning:{verdict:warningVerdict,observed,inboxPositive:Boolean(positive),warningNotices,visible:hide(visible)},
    workflow:{status:'passed',overlap:'workspace-monthly-spend-park-and-resume-model-work',
      reached,parked:state(parked),sameExecution:state(done).execution_id===pending,after,orders,counts,finalSteps,audits,usage:usage()}};
  writeFileSync(output+'/documented-observations.json',JSON.stringify(result,null,2)+'\n');
  if(process.env.QA_SPEND_TASK_CONTINUE){
    const taskEvidence={status:'blocked'};
    result.task=taskEvidence;
    try{
      await api("PUT", budgetPath, {want: 200, body: {limit_usd: 20}});
      await setup.page.reload();
      const taskBudget=await waitFor(readBudget,value=>value.state==='reached','reached again before member task');
      taskEvidence.budgetBefore=taskBudget;
      const owner=await login(member);
      await owner.page.getByTestId('nav-tasks').filter({visible:true}).first().click();
      await owner.page.getByTestId('tasks-new').filter({visible:true}).first().click();
      const text='Read synthetic lines A=2 and B=3. Add them and return the labeled total.';
      await owner.page.locator('#task-form-goal').fill(text);
      await owner.page.locator('#task-form-done-when').fill('The result contains QA_TOTAL=5 and the calculation 2+3.');
      const [created]=await Promise.all([
        owner.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/tasks'),
        owner.page.getByRole('dialog').locator('button[type=submit]').click(),
      ]);
      assert.equal(created.status(),201);
      const taskId=(await created.json()).id;
      await owner.page.getByText(text,{exact:true}).filter({visible:true}).first().click();
      const [started]=await Promise.all([
        owner.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/tasks/'+taskId+'/runs'),
        owner.page.getByTestId('task-start').click(),
      ]);
      assert.equal(started.status(),201);
      const runId=(await started.json()).id;
      const taskRead=async()=>{
        const response=await api('GET','/v1/task-runs/'+runId,{key:member,want:200});
        return response.run??response;
      };
      const held=await waitFor(taskRead,row=>row.waiting_reason==='budget','member task waits for budget',25000);
      taskEvidence.before={state:held.state,waiting_reason:held.waiting_reason,sameOwner:(await api('GET','/v1/tasks/'+taskId,{key:member,want:200})).owner_id===user.id};
      const calls=()=>JSON.parse(readFileSync('evidence/provider.json','utf8')).filter(event=>event.streaming).length;
      taskEvidence.providerCallsWhileHeld=calls();
      await owner.page.screenshot({path:output+'/member-task-held.png',mask:[owner.page.getByText(/@subkit-qa\.example/).filter({visible:true})]});
      const [continued]=await Promise.all([
        setup.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===budgetPath+'/continue'),
        setup.page.getByTestId('us-spend-continue').click(),
      ]);
      assert.equal(continued.status(),200);
      taskEvidence.continueHttp=continued.status();
      taskEvidence.continuedBudget=await readBudget();
      assert.equal(taskEvidence.continuedBudget.state,'continued');
      const resumed=await waitFor(taskRead,row=>['result_ready','completed','failed'].includes(row.state),'automatic task continuation',65000);
      const transcript=await api('GET','/v1/conversations/'+resumed.conversation_id,{key:member,want:200});
      const resultText=transcript.messages.filter(m=>m.role==='assistant').flatMap(m=>m.parts??[])
        .filter(part=>part.type==='text').map(part=>part.text).find(text=>text.includes('QA_TOTAL=5'));
      taskEvidence.after={state:resumed.state,waiting_reason:resumed.waiting_reason,sameRun:resumed.id===runId,
        providerCalls:calls(),resultText};
      taskEvidence.continueAudit=sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM
        (SELECT action,actor_id='${boot.user_id}' AS admin_actor FROM audit_log
         WHERE action='workspace.spend_continued' ORDER BY ts) t;`);
      assert.ok(['completed','result_ready'].includes(resumed.state) && resumed.id===runId && resultText);
      assert.ok(calls()>taskEvidence.providerCallsWhileHeld);
      assert.ok(taskEvidence.continueAudit.some(row=>row.admin_actor));
      await owner.page.reload();
      await owner.page.getByTestId('task-review-section').waitFor();
      await owner.page.screenshot({path:output+'/member-task-recovered.png',mask:[owner.page.getByText(/@subkit-qa\.example/).filter({visible:true})]});
      taskEvidence.status='passed';
    }catch(error){
      taskEvidence.diagnostic=hide(error.message).slice(0,1300);
      process.exitCode=1;
    }finally{
      writeFileSync(output+'/documented-observations.json',JSON.stringify(result,null,2)+'\n');
    }
  }
  if(warningVerdict==='failed')process.exitCode=1;
}catch(error){
  record('interrupted',{reason:hide(error.message)});
  process.exitCode=1;
}finally{
  await browser?.close();
  fixture.closeAllConnections();
  ordinary.closeAllConnections();
  fixture.close();
  ordinary.close();
}
