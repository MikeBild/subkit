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
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const article = tab => tab.getByTestId('docs-article');
  const root=base+prefix;
  const docs=root+'/docs';
  const ui='apps/cockpit/src/pages/docs.tsx';
  const model='apps/cockpit/src/features/documentation/model/docs-model.ts';
  async function open(tab,url) {
    const response=await tab.goto(url,{waitUntil:'domcontentloaded'});
    await browserResponse(response);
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
    try {return await action(await independent.newPage());} finally {await independent.close();}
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

  await goal('cockpit-help-branding-guide-reaches-editor',
    'apps/engine/src/http/reference/cockpit-branding.en.md:12-20',
    'The guide points to Settings Workspace and the visible Workspace navigation opens the branding editor.',async row=>{
    await chapter(page,'cockpit-branding');
    const text=await article(page).innerText();
    await shot(page,'branding-followup-guide');
    await page.getByTestId('nav-settings').click();
    const workspace=page.getByTestId('settings-area-nav-workspace');
    await workspace.click();
    const editor=page.getByTestId('branding-settings');
    await editor.waitFor();
    const independent=await ok(prefix+'/api'+branding,'GET',undefined,session);
    row.actual={guide:/Settings[^\n]+Workspace/.test(text),selected:await workspace.getAttribute('aria-current'),
      revision:independent.revision};
    await shot(page,'branding-followup-editor');
    assert.equal(row.actual.guide,true);
    assert.equal(row.actual.selected,'page');
    assert.equal(typeof row.actual.revision,'number');
  });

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
    const toc=page.locator('nav[data-sk-slot="toc"]:visible').first();
    const first=toc.getByRole('link',{name:'What the server tells the app',exact:true});
    const second=toc.getByRole('link',{name:'How the sign-in works',exact:true});
    const chosen=(tab)=>tab.locator('nav[data-sk-slot="toc"]:visible').first().locator('[data-current="true"]');
    await first.click();
    await toc.locator('[data-current="true"]').getByText('What the server tells the app',{exact:true}).waitFor();
    const initial=await chosen(page).allTextContents();
    await second.click();
    await toc.locator('[data-current="true"]').getByText('How the sign-in works',{exact:true}).waitFor();
    const after=await chosen(page).allTextContents();
    const reopened=await fresh(async tab=>{
      await open(tab,page.url());
      await chosen(tab).getByText('How the sign-in works',{exact:true}).waitFor();
      await tab.waitForTimeout(500);
      const marker=await chosen(tab).allTextContents();
      const hash=new URL(tab.url()).hash;
      const geometry=await tab.getByRole('heading',{name:'How the sign-in works',exact:true}).boundingBox();
      await shot(tab,'toc-reopened-anchor');
      return {marker,hash,geometry};
    });
    const persisted=reopened.marker;
    row.actual={initial,after,persisted,reopened,clickedHash:new URL(page.url()).hash,previous:await first.getAttribute('data-current')};
    await shot(page,'toc-current-section');
    assert.deepEqual(initial,['What the server tells the app']);
    assert.deepEqual(after,['How the sign-in works']);
    assert.deepEqual(persisted,after);
    assert.equal(row.actual.previous,null);
  });

  await goal('cockpit-guide-missing-chapter-recovers-through-overview',
    ui+':830-853; apps/cockpit/src/components/failure-state.tsx:95-110',
    'An unknown chapter shows Cockpit’s recovery page. Its action returns to Overview, where the reader can reopen a known guide.',async row=>{
    await open(page,docs+'/qa-nonexistent-guide');
    const home=page.getByTestId('not-found-home');
    await home.waitFor();
    const unknownShown=await home.isVisible();
    await shot(page,'unknown-guide-recovery');
    const moved=await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),home.click()]);
    if(moved[0]) await browserResponse(moved[0]);
    await ready(page);
    const recovered=new URL(page.url()).pathname;
    const independent=await fresh(async tab=>{await chapter(tab,'desktop-sign-in');return await heading(tab);});
    row.actual={unknownShown,recovered,independent};
    assert.equal(row.actual.unknownShown,true);
    assert.ok(recovered===prefix||recovered===prefix+'/');
    assert.equal(independent,'Operate the desktop sign-in');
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
    report.attempts.length===7&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
