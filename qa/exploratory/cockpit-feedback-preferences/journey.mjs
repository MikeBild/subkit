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
  const form = '/v1/feedback/anonymous/form';
  const feedback = await c.newPage();
  async function inspectForm() {
    const response = await feedback.goto(base + form);
    await browserResponse(response);
    const html = feedback.locator('html');
    return {
      status: response.status(),
      lang: await html.getAttribute('lang'),
      dark: await html.evaluate(el => getComputedStyle(el).colorScheme === 'dark'),
      heading: await feedback.getByRole('heading', {level: 1}).textContent(),
    };
  }
  async function selectPreference(kind, value) {
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-' + kind + '-menu').focus();
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('account-' + kind + '-' + value).click();
  }
  await feedback.emulateMedia({colorScheme: 'light'});
  await goal('cockpit-feedback-form-follows-explicit-language',
    'apps/engine/src/http/routes/feedback.ts:132-134 and oauth/ui.ts:102-111,143-145. The feedback form renders with the explicit locale cookie.',
    async row => {
      const before = await inspectForm();
      await selectPreference('language', 'de');
      const after = await inspectForm();
      row.actual = {before, after};
      await feedback.screenshot({path: out + '/feedback-german.png'});
      assert.equal(before.status, 200);
      assert.equal(after.status, 200);
      assert.equal(before.lang, 'en');
      assert.equal(after.lang, 'de');
      assert.ok(after.heading && before.heading);
      assert.notEqual(after.heading, before.heading);
    });
  await goal('cockpit-feedback-form-follows-explicit-theme',
    'apps/engine/src/http/routes/feedback.ts:132-134 and oauth/ui.ts:102-111,143-145. The feedback form renders with the explicit theme cookie.',
    async row => {
      const before = await inspectForm();
      await selectPreference('theme', 'dark');
      const after = await inspectForm();
      row.actual = {before, after};
      await feedback.screenshot({path: out + '/feedback-dark.png'});
      assert.equal(before.status, 200);
      assert.equal(after.status, 200);
      assert.equal(before.dark, false);
      assert.equal(after.dark, true);
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
