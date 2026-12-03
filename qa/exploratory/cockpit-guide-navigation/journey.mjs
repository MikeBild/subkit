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
  const article=page.getByTestId('docs-article');
  await goal('cockpit-guide-toc-reopens-linked-section',
    'apps/engine/src/http/reference/web-clipper.en.md:31-43 and apps/cockpit/src/pages/docs.tsx:530-548. A guide section can be addressed through the table of contents and reopened using its fragment.',async row=>{
    await browserResponse(await page.goto(docs+'web-clipper'));
    await article.waitFor({timeout:10000});
    const toc=page.getByTestId('docs-toc-link').filter({visible:true}).first();
    await toc.waitFor({timeout:10000});
    const href=await toc.getAttribute('href');
    const anchor=new URL(href,page.url()).hash;
    assert.ok(anchor.length>1);
    assert.equal(new URL(page.url()).hash,'');
    await toc.click();
    await page.waitForURL(url=>url.hash===anchor,{timeout:10000});
    const url=page.url();
    const id=decodeURIComponent(anchor.slice(1));
    const heading=(tab)=>tab.locator('[id]').filter({visible:true}).evaluateAll((nodes,id)=>
      nodes.find(node=>node.id===id)?.textContent?.trim(),id);
    const shown=await heading(page);
    await page.screenshot({path:out+'/guide-section.png'});
    const read=await c.newPage();
    const response=await read.goto(url);
    await browserResponse(response);
    await read.getByTestId('docs-article').waitFor({timeout:10000});
    row.actual={anchor,shown,reopenedAnchor:new URL(read.url()).hash,
      reopenedHeading:await heading(read),status:response.status()};
    assert.ok(shown);
    assert.equal(row.actual.reopenedHeading,shown);
    assert.equal(row.actual.reopenedAnchor,anchor);
    assert.equal(row.actual.status,200);
    await read.close();
  });
  await goal('cockpit-guide-self-hosted-choice-opens-engine-setup',
    'apps/engine/src/http/reference/intro.en.md:24-29. Run the engine leads from the introduction to the self-hosted guide.',async row=>{
    await browserResponse(await page.goto(docs+'intro'));
    await article.waitFor({timeout:10000});
    const choices=page.getByTestId('docs-next-option');
    await choices.first().waitFor({timeout:10000});
    const targets=await choices.evaluateAll(links=>links.map(link=>new URL(link.href).pathname));
    const engine=choices.filter({hasText:/run the engine/i});
    await engine.click({timeout:10000});
    await page.waitForURL(url=>url.pathname.endsWith('/docs/run-the-engine'),{timeout:10000});
    await article.waitFor({timeout:10000});
    const title=await page.getByRole('heading',{level:1}).first().innerText();
    await page.screenshot({path:out+'/engine-guide.png'});
    const read=await c.newPage();
    const response=await read.goto(page.url());
    await browserResponse(response);
    await read.getByTestId('docs-article').waitFor({timeout:10000});
    row.actual={targets,title,readback:await read.getByRole('heading',{level:1}).first().innerText(),status:response.status()};
    assert.ok(targets.some(path=>path.endsWith('/subkit-cloud')));
    assert.ok(targets.some(path=>path.endsWith('/run-the-engine')));
    assert.match(title,/run the engine/i);
    assert.equal(row.actual.readback,title);
    assert.equal(row.actual.status,200);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
