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
  await goal('cockpit-explicit-light-ignores-browser-dark-preference',
    'apps/cockpit/src/lib/theme-store.ts:21-25,31-51. Explicit light appearance overrides a dark browser preference.',async row=>{
    const root=page.locator('html');
    const read=()=>root.evaluate(el=>({dark:el.classList.contains('dark'),
      browserDark:matchMedia('(prefers-color-scheme: dark)').matches,stored:localStorage.getItem('sk-cockpit-theme')}));
    await page.emulateMedia({colorScheme:'dark'});
    await page.locator('html.dark').waitFor();
    const system=await read();
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-theme-menu').hover();
    await page.getByTestId('account-theme-light').click();
    const selected=await read();
    await page.emulateMedia({colorScheme:'light'});
    await read();
    await page.emulateMedia({colorScheme:'dark'});
    await browserResponse(await page.reload());
    await editor.waitFor();
    const reopened=await read();
    row.actual={system,selected,reopened};
    await page.screenshot({path:out+'/explicit-light.png'});
    assert.deepEqual(system,{dark:true,browserDark:true,stored:null});
    assert.deepEqual(selected,{dark:false,browserDark:true,stored:'light'});
    assert.deepEqual(reopened,selected);
  });
  await goal('cockpit-timezone-picker-reopens-with-fresh-search',
    'Dismissing the timezone picker clears its search when reopened, preserves the stored timezone (including null), and keeps the stored zone or, when unset, the browser timezone selected.',async row=>{
    const zone=page.getByTestId('settings-workspace-timezone');
    const query=page.getByTestId('settings-workspace-timezone-search');
    const options=page.getByTestId('settings-workspace-timezone-option');
    const before=(await getTenant()).timezone;
    const browserZone=await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone);
    const label=await zone.innerText();
    await zone.click();
    await options.first().waitFor();
    const initial=await options.count();
    await query.fill('NEW YORK');
    await page.locator('[data-zone="America/New_York"]').waitFor();
    const filtered=await options.count();
    await query.press('Escape');
    await query.waitFor({state:'hidden'});
    await zone.click();
    await options.first().waitFor();
    const final=await options.count();
    const checked=await options.locator('xpath=self::*[@data-checked="true"]').getAttribute('data-zone');
    const after=(await getTenant()).timezone;
    row.actual={initial,filtered,final,query:await query.inputValue(),before,after,checked,label,finalLabel:await zone.innerText()};
    await page.getByTestId('settings-workspace-timezone-list').screenshot({path:out+'/timezone-reset.png'});
    assert.ok(initial>1);
    assert.equal(filtered,1);
    assert.deepEqual(row.actual,{initial,filtered:1,final:initial,query:'',before,after:before,checked:before ?? browserZone,label,finalLabel:label});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
