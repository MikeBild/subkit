import { createHash } from 'node:crypto';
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
async function goal(id, contract, expected, check) {
  const row = {id, contract, expected, status: 'inconclusive'};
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
  const c=await browser.newContext({locale:'en-US',viewport:{width:1600,height:1000}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const article=page.getByTestId('docs-article').first();
  async function navigate(path) {
    const response=await page.goto(base+prefix+path);
    if(response) await browserResponse(response);
  }
  const editor=page.getByTestId('branding-settings');
  await goal('cockpit-help-branding-guide-reaches-editor',
    'apps/engine/src/http/reference/cockpit-branding.en.md:12-20',
    'The released guide points to Workspace settings and the visible Workspace navigation opens the branding editor.',async row=>{
    await navigate('/docs/cockpit-branding');
    await article.getByText('Change it in the Cockpit',{exact:true}).waitFor();
    const text=await article.innerText();
    await article.screenshot({path:out+'/branding-guide.png'});
    await page.getByTestId('nav-settings').click();
    const workspace=page.getByTestId('settings-area-nav-workspace');
    await workspace.click();
    await editor.waitFor();
    const independent=await ok(prefix+'/api'+branding,'GET',undefined,session);
    row.actual={guideMentionsWorkspace:/Settings[^\n]+Workspace/.test(text),route:new URL(page.url()).search,revision:independent.revision};
    await editor.screenshot({path:out+'/branding-editor-from-navigation.png'});
    assert.equal(row.actual.guideMentionsWorkspace,true);
    assert.equal(await workspace.getAttribute('aria-current'),'page');
    assert.equal(typeof independent.revision,'number');
  });
  await goal('cockpit-branding-form-separates-workspace-name',
    'apps/engine/src/http/reference/cockpit-branding.en.md:14-26',
    'Workspace naming is separate from appearance controls, which offer a subtitle, light and dark logos and three palette pairs.',async row=>{
    await navigate('/settings?area=workspace');
    await editor.waitFor();
    const name=page.getByTestId('settings-workspace-name');
    const palettes=editor.locator('[data-testid^=branding-palette-]');
    row.actual={nameOutsideEditor:await name.isVisible()&&(await editor.getByTestId('settings-workspace-name').count())===0,
      subtitle:await editor.getByTestId('branding-subtitle').isVisible(),palettes:await palettes.count(),
      light:await editor.getByTestId('branding-upload-light').isVisible(),dark:await editor.getByTestId('branding-upload-dark').isVisible()};
    await editor.screenshot({path:out+'/branding-appearance-controls.png'});
    assert.deepEqual(row.actual,{nameOutsideEditor:true,subtitle:true,palettes:3,light:true,dark:true});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
