import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
  report.http.push({ at: now(), path: new URL(path,base).pathname, method, status: response.status, traceId: response.headers.get('x-trace-id'), code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status(), surface:'Cockpit document', traceId:(await response.allHeaders())['x-trace-id'] });
}
async function ready(page) {
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({timeout: 10000});
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
}
async function goal(id, expected, check) {
  const row = {id, expected, status: 'inconclusive'};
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
  await page.goto(base+prefix+'/settings?area=workspace');
  const editor=page.getByTestId('branding-settings');
  await editor.waitFor();
  const save=page.getByTestId('settings-save');
  page.setDefaultTimeout(10000);
  const memberUser=await ok(prefix+'/api/v1/identity/users','POST',
    {email:'reader@example.test',display_name:'Independent reader',role:'member',invite:{}},session,201);
  const memberInvite=await ok('/v1/identity/invites/redeem','POST',{token:memberUser.invite.plaintext_token});
  const readKey=memberInvite.api_key??(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:memberUser.id,name:'Independent readback'},session,201)).plaintext_key;
  const read=()=>ok(branding,'GET',undefined,{key:readKey});
  async function saveBranding() {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith(branding)),
      save.click(),
    ]);
    await browserResponse(response);
    return response;
  }

  const getTenant=async()=>(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).tenant;
  const workspaceWrite=r=>r.method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace');
  const zone=page.getByTestId('settings-workspace-timezone');
  const language=page.getByTestId('settings-workspace-language');
  await goal('cockpit-system-theme-follows-changing-browser',
    'apps/cockpit/src/app/shell.tsx:94-99,463-470; apps/cockpit/src/lib/theme.ts:18-54. System appearance follows the browser preference.',async row=>{
    const choose=async theme=>{
      if (!(await page.getByTestId('account-theme-menu').isVisible())) await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-theme-menu').focus();
    await page.keyboard.press('ArrowRight');
      await page.getByTestId('account-theme-'+theme).press('Enter');
    };
    await page.emulateMedia({colorScheme:'light'});
    await choose('dark');
    await page.locator('html.dark').waitFor();
    await choose('system');
    await page.locator('html:not(.dark)').waitFor();
    await page.screenshot({path:out+'/system-light.png'});
    await page.emulateMedia({colorScheme:'dark'});
    await page.locator('html.dark').waitFor();
    await page.screenshot({path:out+'/system-dark.png'});
    row.actual={lightMedia:await page.evaluate(()=>matchMedia('(prefers-color-scheme: dark)').matches),
      dark:await page.locator('html').evaluate(el=>el.classList.contains('dark'))};
    assert.deepEqual(row.actual,{lightMedia:true,dark:true});
  });
  await goal('cockpit-workspace-combined-name-and-zone-save',
    'apps/engine/src/api/workspace-schemas.ts:29-36; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60. A single workspace save persists the selected name and timezone.',async row=>{
    const before=await getTenant();
    const input=page.getByTestId('settings-workspace-name');
    const name='Zürich · 東京';
    const timezone=before.timezone==='Europe/Berlin'?'Europe/Paris':'Europe/Berlin';
    await input.fill(name);
    await zone.click();
    await page.getByTestId('settings-workspace-timezone-search').fill(timezone);
    await page.locator('[data-zone="'+timezone+'"]').click();
    const [reply]=await Promise.all([page.waitForResponse(r=>workspaceWrite(r.request())),save.click()]);
    await browserResponse(reply);
    const after=await getTenant();
    await browserResponse(await page.reload());
    await input.waitFor();
    row.actual={status:reply.status(),storedName:after.display_name,storedZone:after.timezone,
      shownName:await input.inputValue(),shownZone:await zone.innerText()};
    await page.getByTestId('settings-question-workspace-timezone').screenshot({path:out+'/combined-zone.png'});
    await input.screenshot({path:out+'/combined-name.png'});
    assert.notEqual(before.display_name,name);
    assert.deepEqual(row.actual,{status:200,storedName:name,storedZone:timezone,shownName:name,shownZone:timezone});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
