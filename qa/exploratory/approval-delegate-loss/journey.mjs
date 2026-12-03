import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import { PIN } from '../../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
const output=process.env.QA_FIRST_OUTPUT;

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={release:PIN.tag,engine_sha256:process.env.QA_FIRST_ENGINE_SHA,machine_sha256:process.env.QA_FIRST_MACHINE_SHA,fixture:'Synthetic accounts and one real Effects approval item',cases:outcomes};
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
  token: process.env.QA_FIRST_BOOTSTRAP, admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'mock', llm_api_key: 'mock',
})).data;
async function account(name, role) {
  const user = (await api('/v1/identity/users', boot.api_key, 'POST', {
    email: name + '@example.test', display_name: name, role, invite: {},
  }, 201)).data;
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const key = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user.id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).data.plaintext_key;
  return {id: user.id, key, email:name + '@example.test'};
}
const owner = await account('qa-approval-owner','admin');
const delegate = await account('qa-approval-delegate','member');
const admin = await account('qa-approval-admin','admin');
const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page,id) => page.getByTestId(id).filter({visible:true}).first();
const setup = '/v1/identity/me/setup';
const caseResult = {
  id:'saved-approval-delegate-loses-eligibility-after-admin-demotion',
  expected:'When a saved eligible delegate loses approval permissions, the same live approval stays with the requester, the routing indication clears, and their saved Setup choice warns without needing another save.',
  actual:{},status:'needs_review',
};
outcomes.push(caseResult);
const actual = caseResult.actual;
report.chromium=browser.version();
const snap = (page,name) => page.screenshot({
  path:output+'/'+name+'.png',animations:'disabled',
  mask:[page.getByText(/@example\.test/).filter({visible:true}),page.locator('input[type=email],input[name=api_key]')],
});
async function login(actor) {
  const page = await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  page.setDefaultTimeout(12000);
  await page.goto(base.href);
  await test(page,'auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(actor.key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=test(page,'setup-skip');
  try {await skip.waitFor({timeout:3500}); await skip.click(); await skip.waitFor({state:'hidden'});}
  catch(error) {if(error.name!=='TimeoutError') throw error;}
  const principal=await page.evaluate(async()=> (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id);
  assert.equal(principal,actor.id,'signed-in person must match fixture');
  return page;
}
const prefs = async () => (await api(setup,owner.key)).data;
const approverFacts = ({approver,updated_at}) => ({
  user_id:approver.user_id,can_approve:approver.can_approve,invitation:approver.invitation,
  missing_permissions:approver.missing_permissions,updated_at,
});
async function approval(actor,workflowId) {
  const row=(await api('/v1/attention',actor.key)).data.items.find(item=>
    item.subject?.id===workflowId && item.reason==='version_awaiting_approval');
  return row ? {id:row.id,reason:row.reason,waiting_on:row.waiting_on ?? null} : null;
}
let schedule, stage='sign in as requester, delegate and role administrator';
const title='Synthetic inventory approval';
const setupRoute=new URL('/cockpit/settings?area=setup',base).href;
const warningId='settings-setup-cannot-approve';

async function overview(page, name, workflowId) {
  await test(page,'nav-overview').click();
  await page.waitForURL(url=>/^\/cockpit\/?$/.test(url.pathname));
  await page.reload();
  const result=await page.evaluate(async id=>{
    const response=await fetch('/v1/attention',{cache:'no-store'});
    const data=await response.json().catch(()=>null);
    const row=data?.items?.find(item=>item.subject?.id===id&&item.reason==='version_awaiting_approval');
    return {http:response.status, row:row ? {id:row.id,waiting_on:row.waiting_on??null} : null};
  },workflowId);
  const card=page.getByTestId(/^attention-item-\d+$/).filter({hasText:title}).filter({visible:true});
  if(result.row) await card.first().waitFor({timeout:12000});
  else await page.getByRole('heading',{name:'Overview',exact:true}).first().waitFor();
  result.visibleCards=await card.count();
  if(result.visibleCards) await card.first().scrollIntoViewIfNeeded();
  result.cardText=await card.allInnerTexts();
  result.waitingLines=await card.getByTestId(/waiting-on$/).allTextContents();
  const actions=await card.getByTestId(/-primary$/).all();
  result.actions=await Promise.all(actions.map(async action=>({text:await action.innerText(),enabled:await action.isEnabled()})));
  await snap(page,name);
  return result;
}
try {
  const requester=await login(owner);
  const teammate=await login(delegate);
  const roleAdmin=await login(admin);
  stage='create normal approval and save eligible delegate in Setup';
  const workflow=(await api('/v1/workflows',owner.key,'POST',{
    name:title,slug:'synthetic-inventory-approval',
    steps:[{kind:'transform',id:'count',language:'javascript',expression:'return 17;'}],
  },201)).data;
  schedule=(await api('/v1/schedules',owner.key,'POST',{
    workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',execution_mode:'dev',input:{},
  },201)).data;
  actual.fixture={owner:owner.id,delegate:delegate.id,roleAdmin:admin.id,workflow:workflow.id,schedule:schedule.id};
  await requester.goto(setupRoute);
  await test(requester,'settings-setup-change-approver').click();
  await test(requester,'setup-approver-teammate').click();
  await test(requester,'setup-approver-email').fill(delegate.email);
  const [saved]=await Promise.all([
    requester.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===setup),
    test(requester,'setup-approver-apply').click(),
  ]);
  actual.ownerSaveHttp=saved.status();
  assert.equal(actual.ownerSaveHttp,200);
  await test(requester,'settings-setup-approver-status').waitFor();
  const warning=test(requester,warningId);
  actual.eligible={
    settings:approverFacts(await prefs()),warning:await warning.isVisible(),
    ownerAttention:await approval(owner,workflow.id),delegateAttention:await approval(delegate,workflow.id),
  };
  await snap(requester,'eligible-setup');
  actual.eligible.ownerOverview=await overview(requester,'eligible-requester-overview',workflow.id);
  actual.eligible.delegateOverview=await overview(teammate,'eligible-delegate-overview',workflow.id);
  assert.equal(actual.eligible.settings.user_id,delegate.id);
  assert.equal(actual.eligible.settings.can_approve,true);
  assert.equal(actual.eligible.warning,false);
  assert.equal(actual.eligible.ownerAttention?.waiting_on?.user_id,delegate.id);
  assert.equal(actual.eligible.ownerAttention?.id,actual.eligible.delegateAttention?.id);
  assert.equal(actual.eligible.ownerOverview.row?.id,actual.eligible.ownerAttention.id);
  assert.equal(actual.eligible.delegateOverview.row?.id,actual.eligible.ownerAttention.id);
  assert.ok(actual.eligible.delegateOverview.actions.some(action=>action.enabled));

  stage='administrator demotes the selected member in People';
  await roleAdmin.goto(new URL('/cockpit/settings?area=people',base).href);
  await roleAdmin.getByText('qa-approval-delegate',{exact:true}).filter({visible:true}).first().click();
  await test(roleAdmin,'people-role').click();
  await test(roleAdmin,'people-role-enduser').click();
  const [changed]=await Promise.all([
    roleAdmin.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname==='/v1/identity/users/'+delegate.id),
    test(roleAdmin,'people-role-save').click(),
  ]);
  actual.roleChange={http:changed.status(),role:(await changed.json()).role};
  assert.equal(actual.roleChange.http,200);
  actual.delegateRole=(await api('/v1/identity/whoami',delegate.key)).data.role_name;
  assert.equal(actual.delegateRole,'enduser');
  await snap(roleAdmin,'admin-role-change');

  stage='read retained setup and same approval from fresh requester and former delegate sessions';
  await requester.context().close();
  await teammate.context().close();
  const freshRequester=await login(owner);
  const freshDelegate=await login(delegate);
  await freshRequester.goto(setupRoute);
  const fallback=test(freshRequester,warningId);
  await test(freshRequester,'settings-setup-approver-status').waitFor();
  actual.ineligible={
    settings:approverFacts(await prefs()),warning:await fallback.isVisible(),
    warningText:await fallback.isVisible()?await fallback.innerText():null,
    ownerAttention:await approval(owner,workflow.id),
  };
  await snap(freshRequester,'ineligible-setup');
  actual.ineligible.ownerOverview=await overview(freshRequester,'ineligible-requester-overview',workflow.id);
  actual.ineligible.delegateOverview=await overview(freshDelegate,'ineligible-delegate-overview',workflow.id);
  assert.equal(actual.ineligible.settings.updated_at,actual.eligible.settings.updated_at);
  assert.equal(actual.ineligible.settings.user_id,delegate.id);
  assert.equal(actual.ineligible.settings.can_approve,false);
  assert.equal(actual.ineligible.warning,true);
  assert.equal(actual.ineligible.ownerAttention?.id,actual.eligible.ownerAttention.id);
  assert.equal(actual.ineligible.ownerAttention?.waiting_on,null);
  assert.equal(actual.ineligible.ownerOverview.row?.waiting_on,null);
  assert.deepEqual(actual.ineligible.ownerOverview.waitingLines,[]);
  assert.equal(actual.ineligible.delegateOverview.row?.waiting_on??null,null);
  assert.ok(actual.ineligible.ownerOverview.actions.some(action=>action.enabled));
  assert.ok(!actual.ineligible.delegateOverview.actions.some(action=>action.enabled));
  caseResult.status='passed';
} catch(error) {
  caseResult.diagnostic={stage,message:String(error.message).replace(/https?:\/\/[^\s]+/g,'<local-url>').slice(0,800),
    location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  process.exitCode=1;
} finally {
  if(schedule) actual.pauseHttp=(await api('/v1/schedules/'+schedule.id,owner.key,'PUT',{paused:true},null)).http;
  await browser.close();
  writeFileSync(output+'/observations.json',JSON.stringify(report,null,2)+'\n');
}
