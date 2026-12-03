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
  const index=base+prefix+'/docs';
  const entries=page.getByTestId('docs-entry');
  await browserResponse(await page.goto(index));
  await entries.first().waitFor({timeout:15000});
  await goal('cockpit-docs-reset-recovers-empty-search',
    'apps/engine/src/http/reference/intro.en.md:29-32 and apps/cockpit/src/pages/docs.tsx:310-335. A documentation search with no matching guides can be reset to restore navigation.',async row=>{
    const search=page.getByTestId('docs-search');
    const before=await entries.count();
    await search.fill('zzzzqa-no-guide-76940');
    await page.getByTestId('docs-no-matches').waitFor({timeout:10000});
    const empty=await entries.count();
    await page.getByTestId('docs-reset').click();
    await entries.first().waitFor({timeout:10000});
    row.actual={before,empty,restored:await entries.count(),query:await search.inputValue()};
    await page.screenshot({path:out+'/docs-search-restored.png'});
    const read=await c.newPage();
    await browserResponse(await read.goto(index));
    await read.getByTestId('docs-entry').first().waitFor({timeout:10000});
    row.actual.independent=await read.getByTestId('docs-entry').count();
    await read.close();
    assert.ok(before>0);
    assert.deepEqual(row.actual,{before,empty:0,restored:before,query:'',independent:before});
  });
  await goal('cockpit-docs-first-workflow-link-reopens-article',
    'apps/engine/src/http/reference/intro.en.md:29-32. Readers can open Your first workflow from the documentation and revisit the same guide.',async row=>{
    const link=entries.filter({hasText:/your first workflow/i}).first();
    await link.waitFor({timeout:10000});
    await link.click();
    const article=page.getByTestId('docs-article');
    await article.waitFor({timeout:10000});
    const url=page.url();
    const title=await page.getByRole('heading',{level:1}).first().innerText();
    await page.screenshot({path:out+'/first-workflow-guide.png'});
    const read=await c.newPage();
    const response=await read.goto(url);
    await browserResponse(response);
    await read.getByTestId('docs-article').waitFor({timeout:10000});
    row.actual={title,readback:await read.getByRole('heading',{level:1}).first().innerText(),
      status:response.status(),path:new URL(url).pathname};
    assert.match(title,/first workflow/i);
    assert.equal(row.actual.readback,title);
    assert.equal(row.actual.status,200);
    assert.ok(row.actual.path.startsWith(prefix+'/docs/'));
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
