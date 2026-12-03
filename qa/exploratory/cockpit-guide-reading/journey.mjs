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
  await goal('cockpit-guide-pager-returns-to-previous-chapter',
    'apps/cockpit/src/pages/docs.tsx:690-710,788-804. The Previous card returns the reader to the stated chapter.',async row=>{
    await open(page,'first-workflow');
    const card=page.getByTestId('docs-previous');
    const target=new URL(await card.getAttribute('href'),page.url()).pathname;
    const previous=page.url();
    await card.click();
    await page.waitForURL(u=>u.pathname===target);
    await article.waitFor();
    await screenshot(page,'previous-chapter');
    row.actual={previous,target,final:page.url(),title:await reopen(page.url())};
    assert.notEqual(row.actual.final,previous);
    assert.ok(row.actual.title);
  });
  await goal('cockpit-guide-external-link-preserves-reading-tab',
    'apps/engine/src/http/reference/run-the-engine.en.md:15-18 and apps/cockpit/src/pages/docs.tsx:437-450. A Compose download link opens separately from the reading tab.',async row=>{
    await open(page,'run-the-engine');
    const original=page.url();
    const link=page.getByTestId('docs-external-link').filter({hasText:'docker-compose.yml'});
    const href=await link.getAttribute('href');
    assert.equal(href,'https://github.com/MikeBild/subkit/releases/latest/download/docker-compose.yml');
    const requested=[];
    await c.route(href,async r=>{requested.push(r.request().url());await r.fulfill({body:'Synthetic download destination'});});
    try {
      const [tab]=await Promise.all([page.waitForEvent('popup'),link.click()]);
      await tab.getByText('Synthetic download destination').waitFor();
      row.actual={href,requested,readingTab:page.url(),popup:tab.url(),title:await reopen(original)};
      assert.deepEqual(requested,[href]);
      assert.equal(page.url(),original);
      assert.equal(tab.url(),href);
      await screenshot(page,'external-link-reading-tab');
      await tab.close();
    } finally { await c.unroute(href); }
  });
  await goal('cockpit-guide-screenshot-opens-full-size',
    'apps/engine/src/http/reference/intro.en.md:19 and apps/cockpit/src/pages/docs.tsx:465-484. A guide screenshot opens its original image in a separate tab.',async row=>{
    await open(page,'intro');
    const image=page.getByTestId('docs-image-link').first();
    const href=new URL(await image.getAttribute('href'),page.url()).href;
    const original=page.url();
    const [tab]=await Promise.all([page.waitForEvent('popup'),image.click()]);
    await tab.waitForLoadState();
    const visible=await tab.locator('img').evaluate(x=>x.naturalWidth);
    row.actual={href,popup:tab.url(),readingTab:page.url(),width:visible};
    assert.equal(tab.url(),href);
    assert.equal(page.url(),original);
    assert.ok(visible>0);
    await screenshot(tab,'full-size-guide-image');
    await tab.close();
  });
  await goal('cockpit-guide-feature-anchor-opens-from-inline-link',
    'apps/engine/src/http/reference/intro.en.md:29-30 and apps/cockpit/src/pages/docs.tsx:424-436. The inline feature index link opens its referenced section.',async row=>{
    await open(page,'intro');
    const link=article.getByRole('link',{name:'SubKit features at a glance',exact:true});
    const target=new URL(await link.getAttribute('href'),page.url());
    await link.click();
    await page.waitForURL(u=>u.pathname===target.pathname&&u.hash===target.hash);
    await page.getByRole('heading',{level:1,name:'SubKit features at a glance'}).waitFor();
    const anchor=decodeURIComponent(target.hash.slice(1));
    const heading=await page.locator('[id]').evaluateAll((nodes,id)=>nodes.find(x=>x.id===id)?.textContent,anchor);
    row.actual={target:target.pathname+target.hash,heading,article:await reopen(page.url())};
    await screenshot(page,'inline-feature-section');
    assert.ok(anchor);
    assert.match(heading,/features at a glance/i);
  });
  await goal('cockpit-guide-keyboard-activates-pager',
    'apps/cockpit/src/pages/docs.tsx:685-711,785-803. The next chapter link can be activated with the keyboard while focused.',async row=>{
    await open(page,'first-workflow');
    const next=page.getByTestId('docs-next').first();
    const target=new URL(await next.getAttribute('href'),page.url()).pathname;
    await next.focus();
    const focused=await next.evaluate(el=>el===el.ownerDocument.activeElement);
    await page.keyboard.press('Enter');
    await page.waitForURL(u=>u.pathname===target);
    row.actual={focused,target,article:await reopen(page.url())};
    assert.ok(focused);
    assert.ok(row.actual.article);
    await screenshot(page,'keyboard-guide-navigation');
  });
  await goal('cockpit-guide-image-renders-in-narrow-layout',
    'apps/engine/src/http/reference/intro.en.md:19 and apps/cockpit/src/pages/docs.tsx:478-484. The overview illustration scales to the article width.',async row=>{
    const tab=await c.newPage();
    await tab.setViewportSize({width:430,height:850});
    try {
      await open(tab,'intro');
      const image=tab.getByTestId('docs-image-link').first().locator('img');
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(img=>img.decode());
      const metrics=await image.evaluate(img=>({width:img.getBoundingClientRect().width,natural:img.naturalWidth,article:img.closest('[data-testid="docs-article"]').getBoundingClientRect().width,alt:img.alt}));
      row.actual={viewport:430,...metrics};
      assert.ok(metrics.width>0&&metrics.width<=metrics.article+1);
      assert.ok(metrics.natural>=metrics.width);
      assert.match(metrics.alt,/overview/i);
      await screenshot(tab,'narrow-guide-image');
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
