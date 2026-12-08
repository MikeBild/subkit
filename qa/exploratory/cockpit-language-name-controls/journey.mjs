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
  await goal('cockpit-browser-language-survives-reload',
    'packages/ui/contract/TARGET.md Header; apps/cockpit/src/app/shell.tsx SettingsButton. Settings is an icon-only gear: its accessible name changes from Settings to Einstellungen and survives reload after selecting German in the account menu. The live document language is en before selection and de after reload; both readings are recorded separately from the unchanged workspace language.',async row=>{
    const before=await getTenant();
    const nav=page.getByTestId('nav-settings');
    const prior=await nav.getAttribute('aria-label');
    const documentBefore=await page.evaluate(()=>document.documentElement.lang);
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-language-menu').hover();
    await page.getByTestId('account-language-de').click();
    await browserResponse(await page.reload());
    await nav.waitFor();
    const rendered=await nav.getAttribute('aria-label');
    const documentAfter=await page.evaluate(()=>document.documentElement.lang);
    const after=await getTenant();
    row.actual={prior,rendered,before:before.language,after:after.language,documentBefore,documentAfter};
    await nav.screenshot({path:out+'/german-settings-label.png'});
    assert.match(prior,/Settings/);
    assert.match(rendered,/Einstellungen/);
    assert.equal(after.language,before.language);
    assert.equal(documentBefore,'en');
    assert.equal(documentAfter,'de');
  });
  await goal('cockpit-workspace-name-input-stops-at-limit',
    'apps/engine/src/api/workspace-schemas.ts:10-15; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-101. The name control accepts at most 120 characters and saves the visible value.',async row=>{
    const input=page.getByTestId('settings-workspace-name');
    const target='É'.repeat(119)+'界';
    await input.fill('');
    await page.keyboard.insertText(target+'Z');
    const entered=await input.inputValue();
    const [reply]=await Promise.all([page.waitForResponse(r=>workspaceWrite(r.request())),save.click()]);
    await browserResponse(reply);
    await browserResponse(await page.reload());
    await input.waitFor();
    const stored=(await getTenant()).display_name;
    row.actual={enteredLength:entered.length,exact:entered===target,status:reply.status(),storedExact:stored===target,reopenedExact:(await input.inputValue())===target};
    await input.screenshot({path:out+'/workspace-name-at-limit.png'});
    assert.deepEqual(row.actual,{enteredLength:120,exact:true,status:200,storedExact:true,reopenedExact:true});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
