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
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US'});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  const docs=base+prefix+'/docs/';
  const article=page.getByTestId('docs-article');
  async function open(tab,slug) {
    const response=await tab.goto(docs+slug);
    await browserResponse(response);
    assert.equal(response.status(),200);
    await tab.getByTestId('docs-article').waitFor({timeout:10000});
    return response;
  }
  async function reopen(url) {
    const tab=await c.newPage();
    try {
      await open(tab,url.slice(docs.length));
      return await tab.getByRole('heading',{level:1}).first().innerText();
    } finally { await tab.close(); }
  }
  const screenshot=(tab,name)=>tab.screenshot({path:out+'/'+name+'.png'});
  await goal('cockpit-guide-article-pager-selects-cloud-hosting',
    'apps/engine/src/http/reference/intro.en.md:24-29. A reader can select the Cloud branch directly from the introduction article pager.',async row=>{
    await open(page,'intro');
    const choices=page.getByTestId('docs-next-option');
    const cloud=choices.filter({hasText:'Use SubKit Cloud'});
    assert.equal(await choices.count(),2);
    await cloud.click();
    await page.waitForURL(u=>u.pathname.endsWith('/subkit-cloud'));
    row.actual={heading:await reopen(page.url()),slug:new URL(page.url()).pathname.split('/').at(-1)};
    await screenshot(page,'cloud-branch');
    assert.deepEqual(row.actual,{heading:'Use SubKit Cloud',slug:'subkit-cloud'});
  });
  await goal('cockpit-guide-first-chapter-has-no-previous-page',
    'apps/engine/src/http/reference/intro.en.md:2-6; apps/cockpit/src/pages/docs.tsx:779-804. The first chapter offers onward navigation but no previous chapter.',async row=>{
    await open(page,'first-workflow');
    assert.equal(await page.getByTestId('docs-previous').count(),1);
    await open(page,'intro');
    row.actual={previous:await page.getByTestId('docs-previous').count(),next:await page.getByTestId('docs-next').count(),heading:await reopen(page.url())};
    await page.getByTestId('docs-pager').screenshot({path:out+'/first-chapter-pager.png'});
    assert.deepEqual(row.actual,{previous:0,next:1,heading:'What is SubKit?'});
  });
  await goal('cockpit-guide-overview-keeps-inline-command-semantic',
    'apps/engine/src/http/reference/intro.en.md:17. The inline subkit command is rendered as code within the text.',async row=>{
    await open(page,'intro');
    const inspect=tab=>tab.getByTestId('docs-article').locator('p code').filter({hasText:/^subkit$/}).allTextContents();
    const tab=await c.newPage();
    try {
      await open(tab,'intro');
      row.actual={initial:await inspect(page),reopened:await inspect(tab)};
      await article.locator('p').filter({hasText:'command line'}).first().screenshot({path:out+'/inline-command.png'});
      assert.deepEqual(row.actual,{initial:['subkit'],reopened:['subkit']});
    } finally { await tab.close(); }
  });
  await goal('cockpit-guide-feature-matrix-exposes-table-headers',
    'apps/engine/src/http/reference/first-workflow.en.md:73-78. The workflow approval field table associates the field and description with column headings.',async row=>{
    await open(page,'first-workflow');
    const inspect=tab=>tab.getByRole('table').filter({hasText:'What it controls'});
    const tab=await c.newPage();
    try {
      await open(tab,'first-workflow');
      const table=inspect(page);
      row.actual={headers:await table.getByRole('columnheader').allTextContents(),reopened:await inspect(tab).getByRole('columnheader').allTextContents(),validity:await table.getByRole('row').filter({hasText:'7 days'}).getByRole('cell').first().innerText()};
      await table.screenshot({path:out+'/approval-table.png'});
      assert.deepEqual(row.actual,{headers:['Field','What it controls'],reopened:['Field','What it controls'],validity:'Validity'});
    } finally { await tab.close(); }
  });
  await goal('cockpit-guide-hosting-cross-section-pager-label',
    'apps/cockpit/src/pages/docs.tsx:675-710,856-876. A pager link crossing into another section names that destination section.',async row=>{
    await open(page,'first-workflow');
    const next=page.getByTestId('docs-next');
    const href=await next.getAttribute('href');
    const label=await next.innerText();
    await next.screenshot({path:out+'/cross-section-pager.png'});
    const tab=await c.newPage();
    try {
      await open(tab,new URL(href,page.url()).pathname.split('/').at(-1));
      const title=await tab.getByRole('heading',{level:1}).first().innerText();
      row.actual={label,title};
      assert.match(label,/Next · /);
      assert.ok(label.includes(title));
    } finally { await tab.close(); }
  });
  await goal('cockpit-guide-overview-second-illustration-has-distinct-description',
    'apps/engine/src/http/reference/intro.en.md:19,32. The documentation-search illustration has its own alternative text, distinct from the dashboard illustration.',async row=>{
    await open(page,'intro');
    const inspect=tab=>tab.getByTestId('docs-image').locator('img').evaluateAll(imgs=>imgs.map(img=>img.alt));
    const tab=await c.newPage();
    try {
      await open(tab,'intro');
      row.actual={initial:await inspect(page),reopened:await inspect(tab)};
      await page.getByTestId('docs-image').nth(1).screenshot({path:out+'/documentation-search-illustration.png'});
      assert.equal(row.actual.initial.length,2);
      assert.match(row.actual.initial[0],/^Overview with key figures/);
      assert.match(row.actual.initial[1],/^Documentation page with search/);
      assert.deepEqual(row.actual.initial,row.actual.reopened);
    } finally { await tab.close(); }
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===6&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
