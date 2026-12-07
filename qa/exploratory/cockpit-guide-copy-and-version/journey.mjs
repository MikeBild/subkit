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
  const docs=base+prefix+'/docs/';
  await goal('cockpit-guide-code-copy-preserves-displayed-snippet',
    'apps/engine/src/http/reference/run-the-engine.en.md:25-31 and apps/cockpit/src/pages/docs.tsx:507-514. Copy preserves the displayed setup command exactly.',async row=>{
    await c.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
    await browserResponse(await page.goto(docs+'run-the-engine'));
    const block=page.getByTestId('docs-code').first();
    await block.waitFor({timeout:10000});
    const visible=await block.locator('pre code').textContent();
    await page.evaluate(()=>navigator.clipboard.writeText('Synthetic clipboard control'));
    const before=await page.evaluate(()=>navigator.clipboard.readText());
    await block.getByTestId('docs-code-copy').click();
    await page.waitForFunction(expected=>navigator.clipboard.readText().then(value=>value===expected),visible,{timeout:8000});
    const copied=await page.evaluate(()=>navigator.clipboard.readText());
    await block.screenshot({path:out+'/copied-setup-snippet.png'});
    row.actual={before,visible,copied};
    assert.equal(before,'Synthetic clipboard control');
    assert.ok(visible.trim().length>0);
    assert.equal(copied,visible);
  });
  await goal('cockpit-guide-release-stamp-matches-engine-version',
    'apps/engine/src/http/reference/desktop-sign-in.en.md:48-50 and apps/cockpit/src/pages/docs.tsx:105-116. The documentation footer identifies the current engine release.',async row=>{
    await browserResponse(await page.goto(docs+'web-clipper'));
    const stamp=page.getByTestId('docs-release');
    await stamp.waitFor({timeout:10000});
    const label=await stamp.innerText();
    const descriptor=await ok('/.well-known/service-descriptor.json','GET');
    const release=JSON.parse(readFileSync(out+'/release.json','utf8'));
    const expected=release.tag.replace(/^v/,'');
    await stamp.screenshot({path:out+'/documentation-release-stamp.png'});
    row.actual={label,engine:descriptor.version,signedRelease:expected};
    assert.equal(typeof descriptor.version,'string');
    assert.ok(descriptor.version.length>0);
    assert.equal(descriptor.version,release.subject==='main' ? expected.replace(/-main\.[0-9a-f]{12}$/,'') : expected);
    assert.equal(label.split(/\r?\n/)[0],'Applies to SubKit '+descriptor.version);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
