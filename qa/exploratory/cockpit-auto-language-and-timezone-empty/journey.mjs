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
  await goal('cockpit-auto-language-restores-browser-locale',
    'apps/cockpit/src/lib/locale-store.ts:21-27,35-41,64-69. Choosing automatic language clears the override and uses the browser locale.',async row=>{
    const nav=page.getByTestId('nav-settings');
    const read=()=>nav.evaluate(el=>({label:el.getAttribute('aria-label'),lang:document.documentElement.lang,
      browser:navigator.language,stored:localStorage.getItem('sk-cockpit-locale')}));
    async function choose(locale) {
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-language-menu').hover();
      await page.getByTestId('account-language-'+locale).click();
    }
    const before=(await getTenant()).language;
    await choose('de');
    const explicit=await read();
    await browserResponse(await page.reload());
    await editor.waitFor();
    await choose('auto');
    const automatic=await read();
    await browserResponse(await page.reload());
    await editor.waitFor();
    const reopened=await read();
    const after=(await getTenant()).language;
    row.actual={explicit,automatic,reopened,before,after};
    await nav.screenshot({path:out+'/automatic-language.png'});
    assert.match(explicit.label,/Einstellungen/);
    assert.equal(explicit.stored,'de');
    assert.match(automatic.label,/Settings/);
    assert.equal(automatic.browser,'en-US');
    assert.equal(automatic.stored,null);
    assert.deepEqual(reopened,automatic);
    assert.equal(after,before);
  });
  await goal('cockpit-timezone-empty-search-recovers-in-place',
    'apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-95; apps/cockpit/src/lib/timezones.ts:17-20. An unmatched search shows the empty state and a matching replacement restores options without reopening.',async row=>{
    const zone=page.getByTestId('settings-workspace-timezone');
    const query=page.getByTestId('settings-workspace-timezone-search');
    const options=page.getByTestId('settings-workspace-timezone-option');
    const empty=page.getByTestId('settings-workspace-timezone-empty');
    const before=(await getTenant()).timezone;
    await zone.click();
    await options.first().waitFor();
    await query.fill('qa nonexistent city');
    const absent={matches:await options.count(),message:await empty.isVisible()};
    await page.getByTestId('settings-workspace-timezone-list').screenshot({path:out+'/timezone-no-results.png'});
    await query.fill('NEW YORK');
    await page.locator('[data-zone="America/New_York"]').waitFor();
    const recovered={matches:await options.evaluateAll(items=>items.map(item=>item.dataset.zone)),message:await empty.isVisible()};
    const after=(await getTenant()).timezone;
    row.actual={absent,recovered,before,after};
    await page.getByTestId('settings-workspace-timezone-list').screenshot({path:out+'/timezone-recovered.png'});
    assert.deepEqual(absent,{matches:0,message:true});
    assert.deepEqual(recovered,{matches:['America/New_York'],message:false});
    assert.equal(after,before);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
