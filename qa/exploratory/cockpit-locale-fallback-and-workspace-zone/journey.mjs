import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';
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
  report.http.push({ at: now(), path, method, status: response.status, traceId: response.headers.get('x-trace-id'), code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status(), surface:'Cockpit document', traceId: (await response.allHeaders())['x-trace-id'] });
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
  async function separatePage(row, options, check) {
    const context=await browser.newContext(options);
    try {
      await context.addCookies([{name,value:value.join('='),url:base}]);
      const fresh=await context.newPage();
      const profile = {locale:options.locale,timezone:options.timezoneId};
      (row.profiles ??= []).push(profile);
      const waitForStartup=observeBrowserStartup(fresh,base);
      await browserResponse(await fresh.goto(base+prefix+'/settings?area=workspace'));
      await waitForStartup(p=>p.getByTestId('branding-settings').waitFor({timeout:10000}),profile);
      return await check(fresh);
    } finally {await context.close();}
  }
  await goal('cockpit-automatic-language-falls-back-for-unsupported-browser',
    'apps/cockpit/src/lib/locale-store.ts:21-41. Automatic language uses English when no supported browser language is available.',async row=>{
    const inspect=async (locale,screenshot)=>separatePage(row,{locale},async fresh=>{
      const nav=fresh.getByTestId('nav-settings');
      const info=await nav.evaluate(el=>({nav:el.getAttribute('aria-label'),lang:document.documentElement.lang,
        languages:navigator.languages,stored:localStorage.getItem('sk-cockpit-locale')}));
      await nav.screenshot({path:out+'/'+screenshot});
      return info;
    });
    const french=await inspect('fr-FR','fallback-english.png');
    const german=await inspect('de-DE','supported-german.png');
    row.actual={french,german};
    assert.deepEqual(french.languages,['fr-FR']);
    assert.equal(french.lang,'en');
    assert.match(french.nav,/Settings/);
    assert.equal(french.stored,null);
    assert.equal(german.lang,'de');
    assert.match(german.nav,/Einstellungen/);
    assert.equal(german.stored,null);
  });
  await goal('cockpit-workspace-zone-shared-across-browser-timezones',
    'apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-62; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:105-117. The workspace timezone is a shared setting.',async row=>{
    const before=(await getTenant()).timezone;
    const zone=page.getByTestId('settings-workspace-timezone');
    await zone.click();
    await page.getByTestId('settings-workspace-timezone-search').fill('Berlin');
    await page.locator('[data-zone="Europe/Berlin"]').click();
    const [reply]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace')),
      page.getByTestId('settings-save').click(),
    ]);
    await browserResponse(reply);
    const rows=[];
    for(const timezoneId of ['Asia/Tokyo','America/New_York']){
      rows.push(await separatePage(row,{locale:'en-US',timezoneId},async fresh=>{
        const field=fresh.getByTestId('settings-workspace-timezone');
        await field.screenshot({path:out+'/'+timezoneId.split('/')[1]+'.png'});
        return {browser:await fresh.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),shown:await field.innerText()};
      }));
    }
    row.actual={before,status:reply.status(),saved:(await getTenant()).timezone,rows};
    assert.notEqual(before,'Europe/Berlin');
    assert.equal(reply.status(),200);
    assert.equal(row.actual.saved,'Europe/Berlin');
    assert.deepEqual(rows,[{browser:'Asia/Tokyo',shown:'Europe/Berlin'},{browser:'America/New_York',shown:'Europe/Berlin'}]);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
