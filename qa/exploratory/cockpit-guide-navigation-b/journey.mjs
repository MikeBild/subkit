import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';
import { randomUUID } from 'node:crypto';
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
  report.http.push({ at: now(), path, method, status: response.status, traceId: response.headers.get('x-trace-id'), code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status(), surface:'Cockpit document', traceId: (await response.allHeaders())['x-trace-id'] });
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
    device_id:randomUUID(), device_label:'Synthetic branding audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US',viewport:{width:1600,height:1000}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  const startup = observeBrowserStartup(page,new URL(base).origin);
  report.initialDocument = {};
  await page.goto(base+prefix+'/');
  await startup(ready,report.initialDocument);
  page.setDefaultTimeout(10000);
  const article = tab => tab.getByTestId('docs-article');
  const root=base+prefix;
  const docs=root+'/docs';
  const ui='apps/cockpit/src/pages/docs.tsx';
  const model='apps/cockpit/src/features/documentation/model/docs-model.ts';
  const freshTabs = new WeakMap();
  async function open(tab,url) {
    const check = freshTabs.get(tab);
    freshTabs.delete(tab);
    const response=await tab.goto(url,{waitUntil:'domcontentloaded'});
    await browserResponse(response);
    if (check) {
      const row = report.attempts.at(-1);
      const document = {};
      (row.documents ??= []).push(document);
      const path = new URL(url).pathname;
      const marker = path === '/engine' ? tab.locator('a[href$="/openapi.json"]').first()
        : path === prefix+'/docs' ? tab.getByTestId('docs-index') : article(tab);
      await check(() => marker.waitFor({timeout:10000}),document);
    }
    return response;
  }
  async function chapter(tab,slug) {
    await open(tab,docs+'/'+slug);
    await article(tab).waitFor();
  }
  const heading = tab => article(tab).getByRole('heading',{level:1}).innerText();
  async function fresh(action) {
    const independent=await browser.newContext({locale:'en-US',viewport:{width:1600,height:1000}});
    await independent.addCookies([{name,value:value.join('='),url:base}]);
    try {
      const tab = await independent.newPage();
      freshTabs.set(tab,observeBrowserStartup(tab,new URL(base).origin));
      return await action(tab);
    } finally {await independent.close();}
  }
  const shot = (tab,id) => tab.screenshot({path:out+'/'+id+'.png'});
  const idFrom = href => new URL(href,docs).pathname.split('/').at(-1);
  const entries = tab => tab.locator('[data-testid="docs-entry"],[data-testid="docs-choice"] a');
  const slugs = tab => entries(tab).evaluateAll(nodes=>nodes.map(n=>new URL(n.getAttribute('href'),location.href).pathname.split('/').at(-1)).sort());
  const search = tab => tab.getByTestId('docs-search');
  async function searchFor(term) {
    await open(page,docs);
    await search(page).waitFor();
    await search(page).fill(term);
    await page.waitForURL(url=>url.searchParams.get('q')===term);
  }

  await goal('cockpit-guide-find-chapter-using-a-section-heading',
    model+':135-146; apps/engine/src/http/reference/desktop-sign-in.en.md:111-119',
    'Searching for a heading phrase that is absent from the title and summary still returns and opens the Desktop sign-in guide.',async row=>{
    const term='how long a desktop session lasts';
    await searchFor(term);
    const link=page.getByRole('link',{name:/Operate the desktop sign-in/}).first();
    await link.waitFor();
    const found=await slugs(page);
    await link.click();
    await article(page).waitFor();
    const opened=await heading(page);
    const independent=await fresh(async tab=>{await chapter(tab,'desktop-sign-in');return await heading(tab);});
    row.actual={found,opened,independent,query:term};
    await shot(page,'search-section-heading');
    assert.ok(found.includes('desktop-sign-in'));
    assert.equal(opened,'Operate the desktop sign-in');
    assert.equal(independent,opened);
  });

  await goal('cockpit-guide-reopen-filtered-index-from-shared-address',
    ui+':135-150,346-355',
    'Opening the filtered Cockpit documentation address in a fresh context restores both the query and the same results.',async row=>{
    const term='operate the desktop sign-in';
    await searchFor(term);
    await page.getByRole('link',{name:/Operate the desktop sign-in/}).first().waitFor();
    const url=page.url();
    const initial=await slugs(page);
    const saved=await fresh(async tab=>{
      await open(tab,url);
      await tab.getByRole('link',{name:/Operate the desktop sign-in/}).first().waitFor();
      return {query:await search(tab).inputValue(),slugs:await slugs(tab)};
    });
    row.actual={initial,saved,query:new URL(url).searchParams.get('q')};
    await shot(page,'share-filtered-guide-index');
    assert.equal(saved.query,term);
    assert.ok(initial.includes('desktop-sign-in'));
    assert.deepEqual(saved.slugs,initial);
  });

  await goal('cockpit-guide-highlight-only-the-current-section-in-toc',
    ui+':530-546,830-836',
    'Selecting a new section moves the current marker to that link and clears it from the prior link, including after a fresh reopen of the selected anchor.',async row=>{
    await chapter(page,'desktop-sign-in');
    const links = tab => tab.locator('[data-testid="docs-toc-link"]:visible');
    const chosen = tab => tab.locator('[data-testid="docs-toc-link"][aria-current="page"][data-current="true"]:visible');
    const named = (locator, name) => locator.and(page.getByRole('link',{name,exact:true}));
    const first = named(links(page),'What the server tells the app');
    const second = named(links(page),'How the sign-in works');
    async function select(link, name) {
      const url = new URL(await link.getAttribute('href'),page.url());
      await link.click();
      await page.waitForURL(url.href);
      await named(chosen(page),name).waitFor();
    }
    await select(first,'What the server tells the app');
    const initial=await chosen(page).allTextContents();
    await select(second,'How the sign-in works');
    const after=await chosen(page).allTextContents();
    const reopened=await fresh(async tab=>{
      await open(tab,page.url());
      await chosen(tab).and(tab.getByRole('link',{name:'How the sign-in works',exact:true})).waitFor();
      const marker=await chosen(tab).allTextContents();
      const hash=new URL(tab.url()).hash;
      const geometry=await tab.getByRole('heading',{name:'How the sign-in works',exact:true}).boundingBox();
      await shot(tab,'toc-reopened-anchor');
      return {marker,hash,geometry};
    });
    const persisted=reopened.marker;
    row.actual={initial,after,persisted,reopened,clickedHash:new URL(page.url()).hash,previous:await first.getAttribute('aria-current'),previousMarker:await first.getAttribute('data-current')};
    await shot(page,'toc-current-section');
    assert.deepEqual(initial,['What the server tells the app']);
    assert.deepEqual(after,['How the sign-in works']);
    assert.deepEqual(persisted,after);
    assert.equal(row.actual.previous,null);
    assert.equal(row.actual.previousMarker,null);
  });

  await goal('cockpit-guide-missing-chapter-recovers-through-overview',
    ui+':830-853; apps/cockpit/src/components/failure-state.tsx:95-110',
    'The recovery link for an unknown chapter opens the administrator’s home in Chat. Account Help then opens the index, where a known chapter can be reopened.',async row=>{
    await open(page,docs+'/qa-nonexistent-guide');
    const home=page.getByTestId('not-found-home');
    await home.waitFor();
    const unknownShown=await home.isVisible();
    await shot(page,'unknown-guide-recovery');
    const rootTarget = new URL(await home.getAttribute('href'),page.url()).pathname;
    assert.equal(rootTarget.replace(/\/$/,''),prefix);
    await home.click();
    await page.waitForURL(url=>url.pathname===prefix+'/chat');
    const recovered=new URL(page.url()).pathname;
    await page.getByTestId('account-menu-trigger').click();
    await page.getByTestId('account-link-docs').click();
    const index=page.getByTestId('docs-index');
    await index.locator('a[href$="/docs/desktop-sign-in"]').click();
    await article(page).waitFor();
    const reopened=await heading(page);
    const independent=await fresh(async tab=>{await open(tab,page.url());return await heading(tab);});
    row.actual={unknownShown,rootTarget,recovered,reopened,independent};
    assert.equal(unknownShown,true);
    assert.equal(reopened,'Operate the desktop sign-in');
    assert.equal(independent,reopened);
  });

  await goal('cockpit-guide-header-link-returns-to-documentation-index',
    ui+':865-875',
    'The visible documentation link in a chapter header returns to the index, from which a different chapter can be opened.',async row=>{
    await chapter(page,'desktop-sign-in');
    const back=article(page).getByRole('link',{name:'Documentation',exact:true});
    await back.click();
    await page.getByTestId('docs-index').waitFor();
    const index=new URL(page.url()).pathname;
    const next=page.getByRole('link',{name:/Collect ideas and turn them into knowledge or skills/}).first();
    await next.click();
    await article(page).waitFor();
    const newTitle=await heading(page);
    row.actual={index,newTitle,slug:idFrom(page.url())};
    await shot(page,'chapter-header-back');
    assert.equal(index,prefix+'/docs');
    assert.equal(row.actual.slug,'collect-ideas-and-turn-them-into-knowledge-or-skills');
    assert.match(newTitle,/Collect ideas/);
  });

  await goal('cockpit-guide-engine-reference-opens-live-reference-separately',
    ui+':105-125; apps/engine/src/http/routes/root.ts:25-40',
    'The guide footer opens the live Engine index in a separate tab with its actual API references and leaves the guide tab in place.',async row=>{
    await chapter(page,'desktop-sign-in');
    const before=page.url();
    const [other]=await Promise.all([page.waitForEvent('popup'),page.getByTestId('docs-engine-index').click()]);
    try {
      await other.waitForURL(url=>url.pathname==='/engine',{waitUntil:'domcontentloaded'});
      const response=await open(other,other.url());
      const apiLink=other.locator('a[href$="/openapi.json"]').first();
      await apiLink.waitFor();
      const separately=await fresh(async tab=>{
        const r=await open(tab,base+'/engine');
        return {status:r.status(),openapi:await tab.locator('a[href$="/openapi.json"]').count()};
      });
      row.actual={before,stillOpen:page.url(),target:new URL(other.url()).pathname,status:response.status(),separately};
      await shot(other,'live-engine-index');
      assert.equal(row.actual.stillOpen,before);
      assert.equal(row.actual.target,'/engine');
      assert.equal(row.actual.status,200);
      assert.equal(separately.status,200);
      assert.ok(separately.openapi>0);
    } finally {await other.close();}
  });
} catch(error) { report.setup_error=String(error.message).slice(0,900); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
