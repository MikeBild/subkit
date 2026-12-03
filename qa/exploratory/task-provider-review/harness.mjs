import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={release:process.env.QA_RELEASE_TAG,engine:process.env.QA_FIRST_ENGINE_SHA,chromium:null,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'mock', llm_api_key: 'mock',
})).data;
for(const [setting,value] of [
  ...(['provider','stop-edit','provider-recovery'].includes(process.env.QA_REVIEW_MODE)?[['egress.mode','permissive']]:[]),
  ['llm.providers.openai.base_url',process.env.QA_OPENAI_URL],['llm.providers.openai.api_key','synthetic-offline'],
  ['llm.providers.openai.model','qa-offline'],['llm.provider','openai'],
  ['llm.model?tenant='+boot.tenant_id,'qa-offline'],['llm.provider?tenant='+boot.tenant_id,'openai'],
  ['llm.api_key?tenant='+boot.tenant_id,'synthetic-offline'],
])await api('/v1/settings/'+setting,boot.api_key,'PUT',{value});
async function account(name, role) {
  const user = (await api('/v1/identity/users', boot.api_key, 'POST', {
    email: name + '@example.test', display_name: name, role, invite: {},
  }, 201)).data;
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const key = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user.id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).data.plaintext_key;
  return {id: user.id, key, role};
}
const planner=await account('qa-round-operator','member');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
report.chromium=browser.version();
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
async function signIn(context, actor) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  async function login() {
    await page.goto(base.href);
    await test(page, 'auth-provider-api-key').click();
    const key = page.locator('input[name=api_key]').filter({visible:true}).first();
    await key.fill(actor.key);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method()==='POST' &&
        new URL(response.url()).pathname==='/v1/identity/login/start'),
      key.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let response = await login();
  if (response.status()===429) {
    const retryAfter = Number(response.headers()['retry-after']);
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
    assert.ok(seconds<=120,'login cooldown exceeds the bounded run budget');
    report.loginCooldowns ??= [];
    report.loginCooldowns.push({http:429,seconds});
    await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));
    response = await login();
  }
  assert.equal(response.status(),302,'browser login response');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = test(page,'setup-skip');
  const nav = test(page,'nav-tasks');
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  const session = await page.evaluate(async id => {
    const data = await (await fetch('/v1/cockpit/bootstrap')).json();
    return {match: data.principal?.id === id, permissions: (data.permissions ?? []).filter(p => /^task(?:_run)?:/.test(p)).sort()};
  }, actor.id);
  assert.equal(session.match, true, 'browser account must match provisioned actor');
  report.roles ??= {};
  report.roles[actor.role] = session.permissions;
  for (const permission of ['task:read','task:write','task:run','task_run:read','task_run:abort']) {
    assert.ok(session.permissions.includes(permission), actor.role+' lacks '+permission);
  }
  return page;
}
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true}),
]});
async function waitRun(path, different, timeout=50000) {
  const deadline=Date.now()+timeout;
  do {
    const {data}=await api(path+'/runs',planner.key);
    const current=data.items.find(row=>row.id!==different);
    if(current&&!['queued','running','sleeping'].includes(current.state))return current;
    await pause(750);
  } while(Date.now()<deadline);
  throw Error('No terminal or waiting task run within the observation window');
}
const brief=run=>({id:run.id,state:run.state,turns_used:run.turns_used,trigger:run.trigger,failure_code:run.failure_code,waiting_reason:run.waiting_reason});
async function start(page,path,control='task-start') {
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/runs'),
    test(page,control).click(),
  ]);
  assert.ok([200,201,202].includes(response.status()),'Start returned HTTP '+response.status());
  return response.status();
}
async function goal(id,work) {
  const row={id,status:'inconclusive'};
  outcomes.push(row);
  try {await work(row);if(row.status==='inconclusive')row.status='passed';}
  catch(error){
    row.diagnostic=String(error.message).replaceAll(base.origin,'[loopback]').replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,1100);
    process.exitCode=1;
  } finally {save();}
}
export {base,boot,planner,browser,test,api,save,pause,shot,waitRun,brief,start,signIn,goal};
