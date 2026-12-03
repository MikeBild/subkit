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
  await goal('cockpit-appearance-updates-browser-theme-color',
    'apps/cockpit/src/lib/theme.ts:5-8,28-36. The theme applies matching browser theme-color metadata.',async row=>{
    const theme=()=>page.locator('html').evaluate(el=>({dark:el.classList.contains('dark'),
      color:document.querySelector('meta[name="theme-color"]')?.content}));
    await page.emulateMedia({colorScheme:'light'});
    const before=await theme();
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-theme-menu').hover();
    await page.getByTestId('account-theme-dark').click();
    const after=await theme();
    row.actual={before,after};
    await page.screenshot({path:out+'/dark-theme-color.png'});
    assert.deepEqual(before,{dark:false,color:'#ffffff'});
    assert.deepEqual(after,{dark:true,color:'#020817'});
  });
  await goal('cockpit-workspace-name-trims-outer-spaces-on-save',
    'apps/engine/src/api/workspace-schemas.ts:10-15; apps/cockpit/src/features/settings/model/settings-personal.ts:96. Workspace names are trimmed at the edges.',async row=>{
    const before=(await getTenant()).display_name;
    const name='Zürich  · 東京';
    const field=page.getByTestId('settings-workspace-name');
    await field.fill('  '+name+'  ');
    const entered=await field.inputValue();
    const [reply]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace')),
      page.getByTestId('settings-save').click(),
    ]);
    await browserResponse(reply);
    const stored=(await getTenant()).display_name;
    await browserResponse(await page.reload());
    await field.waitFor();
    row.actual={before,entered,status:reply.status(),stored,shown:await field.inputValue()};
    await field.screenshot({path:out+'/trimmed-workspace-name.png'});
    assert.notEqual(before,name);
    assert.deepEqual(row.actual,{before,entered:'  '+name+'  ',status:200,stored:name,shown:name});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
