import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  browser=await chromium.launch({...(existsSync('/usr/bin/chromium')?{executablePath:'/usr/bin/chromium'}:{}),args:['--no-sandbox']});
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
  const getTenant=async()=>(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).tenant;
  await goal('cockpit-system-theme-follows-changing-browser',
    'apps/cockpit/src/lib/theme-store.ts:21-25,31-51. System appearance tracks the browser preference after an explicit choice is cleared.',async row=>{
    async function choose(theme) {
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-theme-menu').hover();
      await page.getByTestId('account-theme-'+theme).click();
    }
    await page.emulateMedia({colorScheme:'light'});
    await choose('dark');
    const explicit=await page.locator('html').evaluate(el=>({dark:el.classList.contains('dark'),stored:localStorage.getItem('sk-cockpit-theme')}));
    await browserResponse(await page.reload());
    await editor.waitFor();
    await choose('system');
    const read=async()=>page.locator('html').evaluate(el=>({
      dark:el.classList.contains('dark'),mediaDark:matchMedia('(prefers-color-scheme: dark)').matches,
      stored:localStorage.getItem('sk-cockpit-theme'),
    }));
    await page.locator('html:not(.dark)').waitFor({timeout:4000}).catch(()=>{});
    const light=await read();
    await page.screenshot({path:out+'/system-light.png'});
    await page.emulateMedia({colorScheme:'dark'});
    await page.locator('html.dark').waitFor({timeout:4000}).catch(()=>{});
    const dark=await read();
    await page.screenshot({path:out+'/system-dark.png'});
    row.actual={explicit,light,dark};
    assert.deepEqual(explicit,{dark:true,stored:'dark'});
    assert.deepEqual(light,{dark:false,mediaDark:false,stored:null});
    assert.deepEqual(dark,{dark:true,mediaDark:true,stored:null});
  });
  await goal('cockpit-timezone-search-matches-multitoken-city',
    'apps/cockpit/src/lib/timezones.ts:17-24; apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-94. A case-insensitive city search with spaces finds the matching IANA timezone and saves it.',async row=>{
    const before=await getTenant();
    const zone=page.getByTestId('settings-workspace-timezone');
    await zone.click();
    const options=page.getByTestId('settings-workspace-timezone-option');
    const initial=await options.count();
    await page.getByTestId('settings-workspace-timezone-search').fill('NEW YORK');
    const wanted=page.locator('[data-zone="America/New_York"]');
    await wanted.waitFor();
    const matches=await options.evaluateAll(items=>items.map(item=>item.dataset.zone));
    await page.getByTestId('settings-workspace-timezone-list').screenshot({path:out+'/city-search.png'});
    await wanted.click();
    const [reply]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace')),
      save.click(),
    ]);
    await browserResponse(reply);
    const after=await getTenant();
    await browserResponse(await page.reload());
    await zone.waitFor();
    row.actual={initial,matches,status:reply.status(),saved:after.timezone,shown:await zone.innerText()};
    await zone.screenshot({path:out+'/saved-city-zone.png'});
    assert.ok(initial>1);
    assert.deepEqual(matches,['America/New_York']);
    assert.notEqual(before.timezone,'America/New_York');
    assert.equal(reply.status(),200);
    assert.equal(after.timezone,'America/New_York');
    assert.equal(row.actual.shown,'America/New York');
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
