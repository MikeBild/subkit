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
  async function second(slug,fn) {
    const tab=await c.newPage();
    try {await open(tab,slug); return await fn(tab);}
    finally {await tab.close();}
  }
  await goal('cockpit-guide-setup-steps-retain-list-order',
    'apps/engine/src/http/reference/run-the-engine.en.md:14-21. The installation checklist presents six numbered steps in their published order.',async row=>{
    await open(page,'run-the-engine');
    const menu=tab=>tab.getByTestId('docs-article').locator('ol').filter({hasText:'Install Docker with Compose'});
    const steps=tab=>menu(tab).locator(':scope > li').allTextContents();
    const actual=await steps(page);
    row.actual={count:actual.length,reopened:await second('run-the-engine',steps),steps:actual};
    await menu(page).screenshot({path:out+'/install-checklist.png'});
    assert.equal(actual.length,6);assert.deepEqual(actual,row.actual.reopened);
    for(const [i,part] of ['Install Docker','Download','Create .env','Start everything','Create the admin','Open http'].entries()) assert.ok(actual[i].startsWith(part));
  });
  await goal('cockpit-guide-approval-table-preserves-until-revoked-default',
    'apps/engine/src/http/reference/first-workflow.en.md:74-78. The approval guide gives both finite validity choices and identifies Until revoked as the default.',async row=>{
    await open(page,'first-workflow');
    const validity=tab=>tab.getByRole('row').filter({hasText:'Until revoked is preset'});
    const cell=tab=>validity(tab).getByRole('cell').last().innerText();
    const rendered=await cell(page);
    row.actual={rendered,reopened:await second('first-workflow',cell)};
    await validity(page).screenshot({path:out+'/approval-validity.png'});
    assert.equal(rendered,row.actual.reopened);assert.match(rendered,/7 days, 30 days or Until revoked\. Until revoked is preset/);
  });
  await goal('cockpit-guide-narrow-toc-can-collapse-without-losing-article',
    'apps/cockpit/src/components/cockpit/patterns/reading.tsx:72-104. A narrow reader can close the section list while keeping the current article visible.',async row=>{
    const tab=await c.newPage({viewport:{width:420,height:840}});
    await tab.setViewportSize({width:420,height:840});
    try {
      await open(tab,'first-workflow');
      const toggle=tab.getByTestId('docs-toc-toggle');
      const contents=tab.getByTestId('docs-toc').getByTestId('docs-toc-link').first();
      await toggle.click(); await contents.waitFor();
      const opened=await toggle.getAttribute('aria-expanded');
      await toggle.click(); await contents.waitFor({state:'hidden'});
      const heading=await tab.getByRole('heading',{level:1}).first().innerText();
      row.actual={opened,closed:await toggle.getAttribute('aria-expanded'),heading,readback:await reopen(tab.url())};
      await screenshot(tab,'collapsed-contents');
      assert.equal(opened,'true');assert.equal(row.actual.closed,'false');assert.equal(heading,row.actual.readback);
    } finally {await tab.close();}
  });
  await goal('cockpit-guide-pager-declares-chapter-relationship',
    'apps/cockpit/src/pages/docs.tsx:685-710. Previous and next chapter links declare distinct relationships for assistive clients.',async row=>{
    await open(page,'first-workflow');
    const paired=async tab=>Promise.all(['previous','next'].map(x=>tab.getByTestId('docs-'+x).getAttribute('rel')));
    row.actual={here:await paired(page),readback:await second('first-workflow',paired)};
    await page.getByTestId('docs-pager').screenshot({path:out+'/ordered-chapter-links.png'});
    assert.deepEqual(row.actual,{here:['prev','next'],readback:['prev','next']});
  });
  await goal('cockpit-guide-config-example-links-to-release-artifact',
    'apps/engine/src/http/reference/run-the-engine.en.md:32-34. The configuration-defaults example points to the published configuration artifact rather than the Compose file.',async row=>{
    await open(page,'run-the-engine');
    const link=tab=>tab.getByTestId('docs-external-link').filter({hasText:'subkit.config.example.json'});
    const href=tab=>link(tab).getAttribute('href');
    const other=await page.getByTestId('docs-external-link').filter({hasText:'docker-compose.yml'}).getAttribute('href');
    row.actual={destination:await href(page),readback:await second('run-the-engine',href),other};
    await link(page).screenshot({path:out+'/configuration-example-link.png'});
    assert.equal(row.actual.destination,'https://github.com/MikeBild/subkit/releases/latest/download/subkit.config.example.json');
    assert.equal(row.actual.destination,row.actual.readback);assert.notEqual(row.actual.destination,other);
  });
  await goal('cockpit-guide-trial-result-illustration-identifies-technical-details',
    'apps/engine/src/http/reference/first-workflow.en.md:124. The trial-result illustration alternative identifies the caller and the collapsed technical details.',async row=>{
    await open(page,'first-workflow');
    const image=tab=>tab.getByRole('img',{name:/Successful run of/});
    const alt=tab=>image(tab).getAttribute('alt');
    row.actual={description:await alt(page),reopened:await second('first-workflow',alt)};
    await image(page).screenshot({path:out+'/trial-result-description.png'});
    assert.match(row.actual.description,/requester "API".*collapsed.*"Technical details"/);
    assert.equal(row.actual.description,row.actual.reopened);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===6&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
