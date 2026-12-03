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
  await goal('cockpit-compact-account-menu-language-is-directly-selectable',
    'apps/cockpit/src/app/shell.tsx:453-462,496-512. The mobile account menu exposes language choices directly.',async row=>{
    const before=(await getTenant()).language;
    await page.setViewportSize({width:390,height:844});
    await page.getByTestId('sidebar-trigger').click();
    await page.getByTestId('account-menu-trigger').click();
    const direct=page.getByTestId('account-language-de');
    await direct.waitFor();
    await page.screenshot({path:out+'/compact-language-options.png'});
    await direct.click();
    const lang=await page.locator('html').getAttribute('lang');
    const saved=await page.evaluate(()=>localStorage.getItem('sk-cockpit-locale'));
    const after=(await getTenant()).language;
    row.actual={lang,saved,before,after};
    await page.screenshot({path:out+'/compact-german.png'});
    assert.equal(lang,'de');
    assert.equal(saved,'de');
    assert.equal(after,before);
    await page.setViewportSize({width:1280,height:720});
  });
  await goal('cockpit-workspace-returning-name-to-original-clears-dirty-state',
    'apps/cockpit/src/features/settings/ui/settings-rows.tsx:1052-1089. Returning the workspace name to its saved value leaves no change to save.',async row=>{
    const before=(await getTenant()).display_name;
    const input=page.getByTestId('settings-workspace-name');
    const save=page.getByTestId('settings-save');
    assert.equal(await input.inputValue(),before);
    const writes=[];
    const watch=request=>{
      if(request.method()==='PATCH'&&new URL(request.url()).pathname.endsWith('/v1/identity/workspace')) writes.push(true);
    };
    page.on('request',watch);
    try {
      await input.fill('Zürich · 東京');
      await save.waitFor();
      const dirty=await save.isEnabled();
      await input.fill(before);
      const canSave=(await save.isVisible())&&(await save.isEnabled());
      const after=(await getTenant()).display_name;
      row.actual={before,after,dirty,canSave,writes,field:await input.inputValue()};
      await page.screenshot({path:out+'/original-name-restored.png'});
      assert.deepEqual(row.actual,{before,after:before,dirty:true,canSave:false,writes:[],field:before});
    } finally {page.off('request',watch);}
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
