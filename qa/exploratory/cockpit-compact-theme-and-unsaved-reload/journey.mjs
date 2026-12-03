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
  await goal('cockpit-compact-appearance-choice-is-directly-selectable',
    'apps/cockpit/src/app/shell.tsx:463-470,521-545; apps/cockpit/src/lib/theme-store.ts:21-25. Compact mode exposes the appearance controls directly.',async row=>{
    await page.emulateMedia({colorScheme:'light'});
    const root=page.locator('html');
    const before=await root.evaluate(el=>el.classList.contains('dark'));
    await page.setViewportSize({width:390,height:844});
    await page.getByTestId('sidebar-trigger').click();
    await page.getByTestId('account-menu-trigger').click();
    const choice=page.getByTestId('account-theme-dark');
    await choice.waitFor();
    await choice.click();
    const after=await root.evaluate(el=>({dark:el.classList.contains('dark'),
      stored:localStorage.getItem('sk-cockpit-theme')}));
    row.actual={before,after};
    await page.screenshot({path:out+'/compact-dark.png'});
    await page.setViewportSize({width:1280,height:720});
    assert.equal(before,false);
    assert.deepEqual(after,{dark:true,stored:'dark'});
  });
  await goal('cockpit-workspace-reload-discards-unsaved-name',
    'apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-101; apps/cockpit/src/features/settings/ui/settings-rows.tsx:1077-1089. The name edit is pending until Save.',async row=>{
    const before=(await getTenant()).display_name;
    const input=page.getByTestId('settings-workspace-name');
    await input.fill('Geänderter Name · 東京');
    await page.getByTestId('settings-save').waitFor();
    const pending=await input.inputValue();
    const storedBeforeReload=(await getTenant()).display_name;
    await browserResponse(await page.reload());
    await input.waitFor();
    const shown=await input.inputValue();
    const storedAfterReload=(await getTenant()).display_name;
    row.actual={before,pending,storedBeforeReload,shown,storedAfterReload};
    await page.screenshot({path:out+'/workspace-name-reloaded.png'});
    assert.equal(pending,'Geänderter Name · 東京');
    assert.notEqual(pending,before);
    assert.equal(shown,before);
    assert.equal(storedBeforeReload,before);
    assert.equal(storedAfterReload,before);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
