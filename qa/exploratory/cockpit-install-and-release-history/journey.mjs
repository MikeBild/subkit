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
  const menu=page.getByTestId('account-menu-trigger');
  await goal('cockpit-account-install-offers-platform-guidance',
    'apps/engine/src/http/reference/cockpit-app.en.md:33-46. In a browser profile without an installation, Install SubKit opens installation guidance.',async row=>{
    const dialogs=page.getByTestId('installation-dialog').or(page.getByTestId('installation-unavailable-dialog'));
    const before=page.url();
    assert.equal(await dialogs.count(),0);
    await menu.click();
    await page.getByTestId('account-install').click({timeout:10000});
    const shown=dialogs.first();
    await shown.waitFor({timeout:10000});
    const guidance=await shown.innerText();
    await shown.screenshot({path:out+'/installation-guidance.png'});
    await page.keyboard.press('Escape');
    await shown.waitFor({state:'hidden',timeout:10000});
    const response=await page.reload();
    await browserResponse(response);
    await ready(page);
    row.actual={guidance:guidance.slice(0,650),sameRoute:page.url()===before,status:response.status()};
    assert.match(guidance,/install|browser/i);
    assert.equal(row.actual.status,200);
    assert.equal(row.actual.sameRoute,true);
  });
  await goal('cockpit-release-history-expands-older-versions',
    'apps/engine/src/http/reference/execution-identity-and-permission.en.md:52 and apps/cockpit/src/features/pwa/ui/release-notes-dialog.tsx:20-23,39-56. Changes can show older releases while preserving the currently visible release notes.',async row=>{
    await menu.click();
    await page.getByTestId('account-release-notes').click({timeout:10000});
    const dialog=page.getByTestId('release-notes');
    await dialog.waitFor({timeout:10000});
    const versionLabels=async()=>(await dialog.getByRole('heading').allTextContents())
      .map(label=>label.trim()).filter(label=>/^v?\d+\.\d+\.\d+$/.test(label));
    const before=await versionLabels();
    await page.getByTestId('release-notes-show-all').click({timeout:10000});
    const after=await versionLabels();
    row.actual={before,after};
    await dialog.screenshot({path:out+'/release-history-expanded.png'});
    await browserResponse(await page.reload());
    await ready(page);
    await menu.click();
    await page.getByTestId('account-release-notes').click({timeout:10000});
    await dialog.waitFor({timeout:10000});
    row.actual.fresh=await versionLabels();
    assert.ok(before.length>=5);
    assert.ok(after.length>before.length);
    assert.deepEqual(after.slice(0,before.length),before);
    assert.deepEqual(row.actual.fresh,before);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
