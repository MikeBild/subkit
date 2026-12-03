import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import { PIN } from '../release-pin.mjs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={release:PIN.tag,fixture:'Synthetic accounts and one real Effects approval item',cases:outcomes};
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
  tenant_name: 'Synthetic task QA', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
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
const owner = await account('qa-approval-owner','member');
const delegate = await account('qa-approval-delegate','enduser');
const admin = await account('qa-approval-admin','admin');
const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page,id) => page.getByTestId(id).filter({visible:true}).first();
const setup = '/v1/identity/me/setup';
const caseResult = {
  id:'saved-approval-delegate-becomes-eligible-after-admin-promotion',
  expected:'The unresolved approval remains with its owner while the selected teammate cannot approve. After an administrator changes the same teammate to Member, the saved setup and same approval resolve to that teammate without saving the preference again.',
  actual:{},status:'needs_review',
};
outcomes.push(caseResult);
const actual = caseResult.actual;
const snap = (page,name) => page.screenshot({
  path:'evidence/'+name+'.png',animations:'disabled',
  mask:[page.getByText(/@example\.test/).filter({visible:true}),page.locator('input[type=email]')],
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
let schedule;
try {
  const page=await login(owner);
  const adminPage=await login(admin);
  const workflow=(await api('/v1/workflows',owner.key,'POST',{
    name:'Synthetic inventory approval',slug:'synthetic-inventory-approval',
    steps:[{kind:'transform',id:'count',language:'javascript',expression:'return 17;'}],
  },201)).data;
  schedule=(await api('/v1/schedules',owner.key,'POST',{
    workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',execution_mode:'dev',input:{},
  },201)).data;
  await page.goto(new URL('/cockpit/settings?area=setup',base).href);
  await test(page,'settings-setup-change-approver').click();
  await test(page,'setup-approver-teammate').click();
  await test(page,'setup-approver-email').fill(delegate.email);
  const saved=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===setup),
    test(page,'setup-approver-apply').click(),
  ]);
  actual.ownerSaveHttp=saved[0].status();
  assert.equal(actual.ownerSaveHttp,200);
  const warning=test(page,'settings-setup-cannot-approve');
  await warning.waitFor();
  actual.before={
    settings:approverFacts(await prefs()),fallbackVisible:await warning.isVisible(),
    attention:await approval(owner,workflow.id),
  };
  await snap(page,'before-fallback');
  assert.equal(actual.before.settings.user_id,delegate.id);
  assert.equal(actual.before.settings.can_approve,false);
  assert.ok(actual.before.attention);
  assert.equal(actual.before.attention.waiting_on,null);

  await adminPage.goto(new URL('/cockpit/settings?area=people',base).href);
  await adminPage.getByText('qa-approval-delegate',{exact:true}).filter({visible:true}).first().click();
  await test(adminPage,'people-role').click();
  await test(adminPage,'people-role-member').click();
  const [changed]=await Promise.all([
    adminPage.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname==='/v1/identity/users/'+delegate.id),
    test(adminPage,'people-role-save').click(),
  ]);
  actual.adminRoleHttp=changed.status();
  assert.equal(actual.adminRoleHttp,200);
  actual.adminResponseRole=(await changed.json()).role;
  const delegateWho=(await api('/v1/identity/whoami',delegate.key)).data;
  actual.delegateRole=delegateWho.role_name;
  assert.equal(actual.delegateRole,'member');
  await snap(adminPage,'admin-role');

  await page.reload();
  await test(page,'settings-setup-approver-status').waitFor();
  const deadline=Date.now()+15000;
  do {
    actual.after={
      settings:approverFacts(await prefs()),fallbackVisible:await warning.isVisible(),
      attention:await approval(owner,workflow.id),delegateView:await approval(delegate,workflow.id),
    };
    if(actual.after.attention?.waiting_on?.user_id===delegate.id) break;
    await new Promise(resolve=>setTimeout(resolve,500));
  } while(Date.now()<deadline);
  await snap(page,'after-role-change');
  assert.equal(actual.after.settings.updated_at,actual.before.settings.updated_at);
  assert.equal(actual.after.settings.user_id,delegate.id);
  assert.equal(actual.after.settings.can_approve,true);
  assert.equal(actual.after.fallbackVisible,false);
  assert.equal(actual.after.attention?.id,actual.before.attention.id);
  assert.equal(actual.after.attention?.waiting_on?.user_id,delegate.id);
  assert.equal(actual.after.delegateView?.id,actual.before.attention.id);
  caseResult.status='passed';
} catch(error) {
  caseResult.diagnostic=String(error.message).replace(/https?:\/\/[^\s]+/g,'<local-url>').slice(0,800);
  process.exitCode=1;
} finally {
  if(schedule) actual.pauseHttp=(await api('/v1/schedules/'+schedule.id,owner.key,'PUT',{paused:true},null)).http;
  await browser.close();
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
}
