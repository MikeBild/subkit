import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {subjectEngineVersion} from '../exploratory/subject-version.mjs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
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
const report = {
  id: 'approval-owner-invite-and-activate-new-delegate',
  release: process.env.QA_RELEASE_TAG,
  expected: 'An unused invitation keeps the same pending decision with the administrator. Joining as Member makes that person eligible and routes the original item without resaving the preference.',
  actual: {},
  status: 'inconclusive',
};
const actual = report.actual;
const email = 'new-approval-teammate@example.test';
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'),
  admin_email: 'approval-owner@example.test', tenant_name: 'Synthetic approval invitation QA',
  llm_provider: 'mock', llm_api_key: 'mock',
})).data;
const ownerKey = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
  owner_kind:'user', owner_id:boot.user_id, name:'Approval QA owner browser',
  expires_at:new Date(Date.now() + 3600000).toISOString(),
}, 201)).data.plaintext_key;
const who = (await api('/v1/identity/whoami', ownerKey)).data;
assert.equal(who.role_name, 'admin');
const owner = {key:ownerKey, id:who.id};
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
const setup = '/v1/identity/me/setup';
async function shot(page, name) {
  await page.screenshot({path: 'evidence/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input, textarea'), page.getByTestId('setup-invitation-link')]});
}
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
  user_id:approver.user_id,can_approve:approver.can_approve,invitation_state:approver.invitation ?? null,
  missing_permissions:approver.missing_permissions,updated_at,
});
async function approval(actor,workflowId) {
  const row=(await api('/v1/attention',actor.key)).data.items.find(item=>
    item.subject?.id===workflowId && item.reason==='version_awaiting_approval');
  return row ? {id:row.id,reason:row.reason,waiting_on:row.waiting_on ?? null} : null;
}
let schedule;
let stage = 'create pending approval as the administrator';
try {
  const page = await login(owner);
  const author = (await api('/v1/identity/users', owner.key, 'POST', {
    email:'approval-fixture-author@example.test', display_name:'Approval fixture author', role:'member', invite:{},
  }, 201)).data;
  const authorKey = (await api('/v1/identity/invites/redeem', null, 'POST', {
    token:author.invite.plaintext_token,
  })).data.api_key;
  const workflow=(await api('/v1/workflows',authorKey,'POST',{
    name:'Synthetic inventory approval',slug:'synthetic-inventory-approval',
    steps:[{kind:'transform',id:'count',language:'javascript',expression:'return 17;'}],
  },201)).data;
  schedule=(await api('/v1/schedules',authorKey,'POST',{
    workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',execution_mode:'dev',input:{},
  },201)).data;
  await page.goto(new URL('/cockpit/settings?area=setup',base).href);
  const baselineDeadline = Date.now() + 10000;
  do {
    const rows = (await api('/v1/attention', owner.key)).data.items;
    actual.baselineReasons = rows.filter(row => row.subject?.id === workflow.id).map(row => row.reason);
    if (actual.baselineReasons.includes('version_awaiting_approval')) break;
    await new Promise(resolve => setTimeout(resolve, 400));
  } while (Date.now() < baselineDeadline);
  assert.ok(actual.baselineReasons.includes('version_awaiting_approval'));
  stage = 'prepare the invitation from approval setup';
  await test(page, 'settings-setup-change-approver').click();
  await test(page, 'setup-approver-teammate').click();
  await test(page, 'setup-approver-email').fill(email);
  const [save] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === setup),
    test(page, 'setup-approver-apply').click(),
  ]);
  actual.saveHttp = save.status();
  assert.equal(actual.saveHttp, 200);
  const linkField = page.getByTestId('setup-invitation-link');
  await linkField.waitFor();
  const invitation = new URL(await linkField.inputValue());
  assert.equal(invitation.origin, base.origin);
  assert.equal(invitation.pathname, '/cockpit/invite');
  await shot(page, 'invitation-prepared');
  const inviteToken = invitation.hash.slice(1);
  const preview = await api('/v1/identity/invites/preview', null, 'POST', {token:inviteToken});
  const invitedPage = await browser.newPage({locale:'en-US'});
  await invitedPage.goto(invitation.href);
  await invitedPage.getByTestId('invite-cli').waitFor();
  const pendingPrefs = await prefs();
  actual.before = {settings:approverFacts(pendingPrefs), attention:await approval(owner, workflow.id),
    oneTimeLinkVisible: true, hostedProviders:preview.data.providers.length};
  assert.ok(actual.before.attention);
  assert.equal(actual.before.attention.waiting_on, null);
  assert.equal(actual.before.settings.invitation_state, 'pending');

  stage = 'join via the signed CLI and reopen Cockpit';
  const joinHome = process.env.QA_RUNTIME + '/join-home';
  mkdirSync(joinHome, {recursive:true});
  const cli = process.env.QA_CLI;
  actual.cliVersion = execFileSync(cli, ['--version'], {encoding:'utf8', timeout:20000}).trim();
  assert.equal(actual.cliVersion, subjectEngineVersion(process.env));
  try {
    execFileSync(cli, ['join', '--invite', inviteToken, '--engine-url', base.origin], {
      stdio:['ignore','pipe','pipe'], timeout:20000,
      env:{...process.env, HOME:joinHome, SUBKIT_ENGINE_URL:base.origin, SUBKIT_API_KEY:'', NO_UPDATE_CHECK:'1'},
    });
  } catch (error) {
    throw new Error('Signed CLI join exited with status ' + error.status);
  }
  const key = JSON.parse(readFileSync(joinHome + '/.subkit/config.json', 'utf8')).profiles.default.api_key;
  const member = (await api('/v1/identity/whoami', key)).data;
  actual.member = {id:member.id, role:member.role_name, sameTenant:member.tenant_id === who.tenant_id};
  assert.equal(actual.member.role, 'member');
  assert.equal(actual.member.sameTenant, true);
  await login({key, id:member.id});
  const freshOwner = await login(owner);
  await freshOwner.goto(new URL('/cockpit/settings?area=setup', base).href);
  await test(freshOwner, 'settings-setup-approver-status').waitFor();
  await shot(freshOwner, 'delegate-after-reopen');

  stage = 'read the same approval independently as both people';
  const deadline = Date.now() + 15000;
  do {
    actual.after = {settings:approverFacts(await prefs()), attention:await approval(owner, workflow.id),
      delegateAttention:await approval({key}, workflow.id)};
    if (actual.after.attention?.waiting_on?.user_id === member.id) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  } while (Date.now() < deadline);
  assert.equal(actual.after.settings.updated_at, actual.before.settings.updated_at);
  assert.equal(actual.after.settings.user_id, member.id);
  assert.equal(actual.after.settings.can_approve, true);
  assert.equal(actual.after.settings.invitation_state, 'member');
  assert.equal(actual.after.attention?.id, actual.before.attention.id);
  assert.equal(actual.after.attention?.waiting_on?.user_id, member.id);
  assert.equal(actual.after.delegateAttention?.id, actual.before.attention.id);
  stage = 'reopen the consumed invitation';
  const replay = await browser.newPage({locale:'en-US'});
  const [reopened] = await Promise.all([
    replay.waitForResponse(r => new URL(r.url()).pathname === '/v1/identity/invites/preview'),
    replay.goto(invitation.href),
  ]);
  await replay.getByTestId('invite-gone').waitFor();
  actual.consumedInvite = {http:reopened.status(), code:(await reopened.json()).code};
  assert.equal(actual.consumedInvite.code, 'invite_already_redeemed');
  assert.equal((await approval(owner, workflow.id))?.waiting_on?.user_id, member.id);
  report.status = 'passed';
} catch (error) {
  report.stage = stage;
  report.diagnostic = String(error.message).replace(/https?:\/\/[^\s]+/g, '<local-url>').slice(0, 800);
  process.exitCode = 1;
} finally {
  if (schedule) actual.pauseHttp = (await api('/v1/schedules/' + schedule.id, owner.key, 'PUT', {paused:true}, null)).http;
  await browser.close();
  writeFileSync('evidence/result.json', JSON.stringify(report, null, 2) + '\n');
}
