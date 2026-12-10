import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), http: [], attempts: [], surface: 'Cockpit Chromium plus independent HTTP reads' };
let browser, cookie, csrf, prefix;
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
  page.setDefaultTimeout(10000);
  const getTenant=async()=>(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).tenant;
  await goal('cockpit-workspace-timezone-keyboard-selection',
    'apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-92. Selecting the matching command option applies the zone.',async row=>{
    const zone=page.getByTestId('settings-workspace-timezone');
    const before=(await getTenant()).timezone;
    await zone.click();
    const query=page.getByTestId('settings-workspace-timezone-search');
    await query.fill('NEW YORK');
    await page.locator('[data-zone="America/New_York"]').waitFor();
    await query.press('Enter');
    const [reply]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace')),
      page.getByTestId('settings-save').click(),
    ]);
    await browserResponse(reply);
    row.actual={before,status:reply.status(),saved:(await getTenant()).timezone,shown:await zone.innerText()};
    await zone.screenshot({path:out+'/keyboard-timezone.png'});
    assert.notEqual(before,'America/New_York');
    assert.deepEqual(row.actual,{before,status:200,saved:'America/New_York',shown:'America/New York'});
  });
  await goal('cockpit-language-override-is-isolated-between-browser-contexts',
    'apps/cockpit/src/lib/locale-store.ts:21-41,64-69. An explicit browser language does not change another browser profile.',async row=>{
    const nav=page.getByTestId('nav-settings');
    const before=await nav.getAttribute('aria-label');
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-language-de').click();
    const isolated=await browser.newContext({locale:'en-US'});
    try {
      await isolated.addCookies(await c.cookies(base));
      const identity=await isolated.request.get(base+prefix+'/api/v1/identity/whoami');
      const original=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
      if (identity.status() !== 200 || (await identity.json()).id !== original.id) {
        throw new Error('Independent browser could not establish the workspace member session (HTTP '+identity.status()+')');
      }
      const other=await isolated.newPage();
      await browserResponse(await other.goto(base+prefix+'/'));
      const otherNav=other.getByTestId('nav-settings');
      try {
        await ready(other);
      } catch (error) {
        row.independentPage = await other.evaluate(() => ({
          path:location.pathname.replace(/\/i\/[^/]+/,'/i/installation'),
          controls:['nav-settings','setup-skip','auth-provider-api-key','auth-heading'].filter(
            id=>Boolean(document.querySelector('[data-testid="'+id+'"]'))),
          documentState:document.readyState,
        }));
        throw error;
      }
      row.actual={before,chosen:await nav.getAttribute('aria-label'),independent:await otherNav.getAttribute('aria-label'),
        independentOverride:await other.evaluate(()=>localStorage.getItem('sk-cockpit-locale'))};
      await nav.screenshot({path:out+'/profile-german.png'});
      await otherNav.screenshot({path:out+'/separate-profile-english.png'});
      assert.match(before,/Settings/);
      assert.match(row.actual.chosen,/Einstellungen/);
      assert.equal(row.actual.independent,before);
      assert.equal(row.actual.independentOverride,null);
    } finally {await isolated.close();}
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
