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
  await goal('cockpit-auto-language-uses-first-supported-browser-language',
    'apps/cockpit/src/lib/locale-store.ts:21-27,35-41. Automatic language skips unsupported entries and uses the first supported language.',async row=>{
    async function inspect(languages,screenshot) {
      const context=await browser.newContext({locale:languages[0]});
      try {
        await context.addInitScript(list=>Object.defineProperty(navigator,'languages',{get:()=>list}),languages);
        await context.addCookies([{name,value:value.join('='),url:base}]);
        const fresh=await context.newPage();
        const profile = {languages};
        (row.profiles ??= []).push(profile);
        const waitForStartup=observeBrowserStartup(fresh,base);
        await browserResponse(await fresh.goto(base+prefix+'/settings?area=workspace'));
        const nav=fresh.getByTestId('nav-settings');
        await waitForStartup(p=>p.getByTestId('nav-settings').waitFor({timeout:10000}),profile);
        const actual=await nav.evaluate(el=>({label:el.getAttribute('aria-label'),lang:document.documentElement.lang,languages:navigator.languages}));
        await nav.screenshot({path:out+'/'+screenshot});
        assert.deepEqual(actual.languages,languages);
        return actual;
      } finally {await context.close();}
    }
    const german=await inspect(['fr-FR','de-CH','en-US'],'automatic-german.png');
    const english=await inspect(['fr-FR','en-US','de-CH'],'automatic-english.png');
    row.actual={german,english};
    assert.equal(german.lang,'de');
    assert.match(german.label,/Einstellungen/);
    assert.equal(english.lang,'en');
    assert.match(english.label,/Settings/);
  });
  await goal('cockpit-timezone-dismissing-search-keeps-pending-selection',
    'apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:35-45,80-92; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:105-117. Closing a later search does not replace the pending selection.',async row=>{
    const zone=page.getByTestId('settings-workspace-timezone');
    const search=page.getByTestId('settings-workspace-timezone-search');
    const before=(await getTenant()).timezone;
    await zone.click();
    await search.fill('Berlin');
    await page.locator('[data-zone="Europe/Berlin"]').click();
    const selected=await zone.innerText();
    await zone.click();
    await search.fill('NEW YORK');
    await page.locator('[data-zone="America/New_York"]').waitFor();
    await search.press('Escape');
    await search.waitFor({state:'hidden'});
    const pending=await zone.innerText();
    const stillStored=(await getTenant()).timezone;
    const [reply]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace')),
      page.getByTestId('settings-save').click(),
    ]);
    await browserResponse(reply);
    row.actual={before,selected,pending,stillStored,status:reply.status(),after:(await getTenant()).timezone};
    await zone.screenshot({path:out+'/pending-zone-saved.png'});
    assert.notEqual(before,'Europe/Berlin');
    assert.deepEqual(row.actual,{before,selected:'Europe/Berlin',pending:'Europe/Berlin',stillStored:before,status:200,after:'Europe/Berlin'});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
