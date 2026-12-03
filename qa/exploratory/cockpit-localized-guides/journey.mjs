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
  const c=await browser.newContext({locale:'de-DE'});
  await c.addInitScript(() => localStorage.setItem('sk-cockpit-locale','de'));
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
  await goal('cockpit-help-german-feature-link-and-branding-editor',
    'apps/engine/src/http/reference/features.de.md:124; apps/engine/src/http/reference/cockpit-branding.de.md:12-20',
    'The German Features branding link opens the localized guide, which directs administrators to Workspace settings and its branding editor.',async row=>{
      await navigate('/docs/features');
      const item=article.getByRole('row').filter({hasText:/Logo und die Farben deiner Firma/}).first();
      const target=item.getByRole('link',{name:'Cockpit-Branding'});
      await item.waitFor();
      row.actual={links:await target.count()};
      await article.screenshot({path:out+'/german-features.png'});
      assert.equal(row.actual.links,1);
      await target.click();
      await page.waitForURL(/cockpit-branding/);
      await article.getByText('Im Cockpit ändern',{exact:true}).waitFor();
      const guideText=await article.innerText();
      row.actual.guideUrl=new URL(page.url()).pathname;
      assert.match(guideText,/Einstellungen unter „Arbeitsbereich“/);
      assert.doesNotMatch(guideText,/Einstellungen unter „Betrieb“/);
      await article.screenshot({path:out+'/german-branding-guide.png'});
      await navigate('/settings?area=workspace');
      const editor=page.getByTestId('branding-settings');
      await editor.waitFor();
      await editor.screenshot({path:out+'/german-branding-editor.png'});
      const independent=await ok(prefix+'/api/v1/tenant/branding','GET',undefined,session);
      row.actual.revision=independent.revision;
      assert.ok(await editor.isVisible());
      assert.equal(typeof independent.revision,'number');
    });
  await goal('cockpit-help-file-guide-points-to-versions',
    'apps/engine/src/http/reference/maintain-sources-skills-and-files.de.md:85-96',
    'The German file restore instructions direct readers to Versions after a replacement, not to Usage.',async row=>{
      await navigate('/docs/maintain-sources-skills-and-files');
      await article.waitFor();
      const heading=article.getByRole('heading',{name:/früheren Stand einer Datei|Datei.*wiederherstellen/i}).last();
      await heading.waitFor();
      const steps=heading.locator('xpath=following-sibling::ol[1]');
      const text=await steps.innerText();
      row.actual={url:new URL(page.url()).pathname,steps:text};
      await article.screenshot({path:out+'/german-file-restore-guide.png'});
      assert.match(text,/Versionen/);
      assert.match(text,/wiederherstellen/i);
      assert.doesNotMatch(text,/Verwendung/);
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
