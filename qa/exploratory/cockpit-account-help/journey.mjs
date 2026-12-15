import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';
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
  const c=await browser.newContext({locale:'en-US',viewport:{width:1600,height:960}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  await goal('cockpit-account-release-notes-return-to-current-page',
    'apps/engine/src/http/reference/execution-identity-and-permission.en.md:52. Changes opens the release notes from the lower-left account menu.',async row=>{
    const before=page.url();
    const dialog=page.getByTestId('release-notes');
    assert.equal(await dialog.count(),0);
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-release-notes').click({timeout:10000});
    await dialog.waitFor({timeout:10000});
    row.actual={before,openUrl:page.url(),notes:await dialog.locator('li').count()};
    await dialog.screenshot({path:out+'/release-notes-open.png'});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden',timeout:10000});
    row.actual.closedUrl=page.url();
    await browserResponse(await page.reload());
    await ready(page);
    row.actual.reloadedUrl=page.url();
    assert.ok(row.actual.notes>0);
    assert.equal(row.actual.openUrl,before);
    assert.equal(row.actual.closedUrl,before);
    assert.equal(row.actual.reloadedUrl,before);
  });
  await goal('cockpit-account-docs-link-reflects-current-page',
    'Account Help opens the documentation index. The current section is marked in the guide and on reopening its deep link.',async row=>{
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-link-docs').click();
    const index=page.getByTestId('docs-index');
    await index.waitFor();
    assert.equal(new URL(page.url()).pathname,prefix+'/docs');
    await page.getByTestId('account-link-docs').waitFor({state:'hidden'});
    row.actual={indexReadback:{}};
    const indexTab=await c.newPage();
    const indexStartup=observeBrowserStartup(indexTab,new URL(base).origin);
    await browserResponse(await indexTab.goto(page.url()));
    await indexStartup(tab=>tab.getByTestId('docs-index').waitFor({timeout:10000}),row.actual.indexReadback);
    assert.equal(new URL(indexTab.url()).pathname,prefix+'/docs');
    await indexTab.close();
    await index.locator('a[href$="/docs/web-clipper"]').click();
    const links=page.locator('[data-testid="docs-toc-link"]:visible');
    const visited=[];
    row.actual.visited=visited;
    for (const section of [links.nth(0),links.nth(1)]) {
      const target=new URL(await section.getAttribute('href'),page.url());
      assert.equal(target.pathname,prefix+'/docs/web-clipper');
      assert.ok(target.hash.length>1);
      await section.click();
      await page.waitForURL(target.href);
      const current=page.locator('[data-testid="docs-toc-link"][aria-current="page"]:visible');
      await current.waitFor();
      assert.equal(new URL(await current.getAttribute('href'),page.url()).href,target.href);
      visited.push(target.hash);
    }
    assert.notEqual(visited[0],visited[1]);
    const independent=await c.newPage();
    const startup=observeBrowserStartup(independent,new URL(base).origin);
    const selectedUrl=page.url();
    await browserResponse(await independent.goto(selectedUrl));
    const deepLink=independent.locator('[data-testid="docs-toc-link"][aria-current="page"]:visible');
    await startup(()=>deepLink.waitFor({timeout:10000}),row.actual);
    assert.equal(independent.url(),selectedUrl);
    assert.equal(new URL(await deepLink.getAttribute('href'),independent.url()).href,selectedUrl);
    await independent.screenshot({path:out+'/docs-current-section.png'});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
