import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), http: [], attempts: [], surface: 'Cockpit Chromium plus independent HTTP reads' };
let browser, cookie, csrf, prefix;
const branding = '/v1/tenant/branding';
async function api(path, method = 'GET', body, options = {}) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(options.session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } :
        options.key ? { authorization: 'Bearer ' + options.key } : {}),
      ...options.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  report.http.push({ at: now(), path, method, status: response.status, code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status() });
}
async function ready(page) {
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({timeout: 10000});
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
}
async function goal(id, contract, expected, check) {
  const row = {id, contract, expected, status: 'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) { row.error = String(error.message); row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive'; }
}
try {
  const local = await api('/v1/identity/local-session','POST',{
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic branding audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US'});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const memberUser=await ok(prefix+'/api/v1/identity/users','POST',
    {email:'reader@example.test',display_name:'Independent reader',role:'member',invite:{}},session,201);
  const memberInvite=await ok('/v1/identity/invites/redeem','POST',{token:memberUser.invite.plaintext_token});
  const readKey=memberInvite.api_key??(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:memberUser.id,name:'Independent readback'},session,201)).plaintext_key;
  const title='Synthetic approval workflow';
  const auth={key:readKey};
  const owner=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const key=(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:owner.id,name:'Synthetic setup author'},session,201)).plaintext_key;
  const workflow=await ok('/v1/workflows','POST',{name:title,slug:'synthetic-approval-workflow',
    steps:[{kind:'transform',id:'result',language:'javascript',expression:'return 17;'}]},{key:readKey},201);
  await ok('/v1/schedules','POST',{workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',
    execution_mode:'dev',input:{}},{key:readKey},201);
  const attention=async()=> (await ok('/v1/attention','GET',undefined,auth)).items.find(x=>x.subject?.id===workflow.id);
  const list=page.getByTestId('attention-list');
  const link=list.getByRole('link').filter({hasText:title}).first();
  const watch=()=>page.waitForResponse(r=>r.request().method()==='GET' && new URL(r.url()).pathname.endsWith('/v1/attention'));
  const home=async()=>{const seen=watch(); await page.goto(base+prefix+'/'); await browserResponse(await seen);};
  await goal('cockpit-needs-you-opens-affected-workflow',
    'reports/operations/release-retest-priorities.md:14; overnight-notifications/journey.mjs:181-197',
    'The Needs you link opens the affected workflow identified by independent attention readback.',async row=>{
      const item=await attention();
      assert.equal(item?.reason,'version_awaiting_approval');
      await home();
      await link.waitFor();
      const target=new URL(await link.getAttribute('href'),base);
      await link.click();
      await page.waitForURL(url=>url.pathname===target.pathname);
      await page.screenshot({path:out+'/affected-workflow.png'});
      row.actual={reason:item.reason,workflow:workflow.id,path:new URL(page.url()).pathname};
      assert.ok(row.actual.path.includes(workflow.id));
    });
  await goal('cockpit-cancel-approval-review-retains-attention-item',
    'reports/operations/release-retest-priorities.md:14; overnight-notifications/journey.mjs:181-197',
    'Canceling approval review closes the dialog and leaves the same approval pending.',async row=>{
      const before=await attention();
      assert.equal(before?.reason,'version_awaiting_approval');
      await home();
      await link.waitFor();
      await list.locator('li').filter({hasText:title}).first().locator('[data-testid$="-primary"]').click();
      const review=page.getByTestId('authority-grant-dialog');
      await review.waitFor();
      await page.keyboard.press('Escape');
      await review.waitFor({state:'hidden'});
      const after=await attention();
      await list.screenshot({path:out+'/approval-still-pending.png'});
      row.actual={before:before.id,after:after?.id,reason:after?.reason};
      assert.equal(after?.id,before.id);
      assert.equal(after?.reason,before.reason);
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
