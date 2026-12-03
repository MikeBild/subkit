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
    device_id:randomUUID(), device_label:'Synthetic guide search audit', owner:{name:'Fixture owner'},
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
  const entries = tab => tab.getByTestId('docs-entry');
  const slugs = tab => entries(tab).evaluateAll(nodes=>nodes.map(n=>new URL(n.getAttribute('href'),location.href).pathname.split('/').at(-1)).sort());
  const search = tab => tab.getByTestId('docs-search');
  async function searchFor(term) {
    await open(page,docs);
    await search(page).waitFor();
    await search(page).fill(term);
    await page.waitForURL(url=>url.searchParams.get('q')===term);
  }

  const bySlug=(tab,slug)=>entries(tab).and(tab.locator('a[href$="/'+slug+'"]'));
  const listed=async(tab,term,expectedSlug)=>{
    await open(tab,docs+'?'+new URLSearchParams({q:term}));
    await bySlug(tab,expectedSlug).waitFor();
    return slugs(tab);
  };
  const german=async action=>{
    const ctx=await browser.newContext({locale:'de-DE',viewport:{width:1500,height:940}});
    await ctx.addCookies([{name,value:value.join('='),url:base}]);
    await ctx.addInitScript(()=>localStorage.setItem('sk-cockpit-locale','de'));
    try{return await action(await ctx.newPage());}finally{await ctx.close();}
  };
  await goal('cockpit-guide-german-query-finds-heading-without-umlaut',
    model+':131-148; apps/engine/src/http/reference/first-workflow.de.md:113-120',
    'German guide search matches the heading “Das Ergebnis prüfen” even when the query is typed without an umlaut.',async row=>{
    const searched=await german(async tab=>{
      const found=await listed(tab,'das ergebnis prufen','first-workflow');
      const displayed=await search(tab).inputValue();
      await bySlug(tab,'first-workflow').click();await article(tab).waitFor();
      const target=article(tab).getByRole('heading',{name:'Das Ergebnis prüfen',exact:true});
      await target.scrollIntoViewIfNeeded();
      await shot(tab,'german-accent-search');
      return {found,displayed,heading:await target.innerText()};
    });
    const control=await german(tab=>listed(tab,'das ergebnis prüfen','first-workflow'));
    row.actual={searched,control};
    assert.equal(searched.displayed,'das ergebnis prufen');
    assert.equal(searched.heading,'Das Ergebnis prüfen');
    assert.ok(control.includes('first-workflow'));assert.deepEqual(searched.found,control);
  });
  await goal('cockpit-guide-multiword-search-intersects-heading-and-title',model+':131-148',
    'Two documentation terms return their intersection rather than all guides matching either term.',async row=>{
    const desktop=await listed(page,'desktop','desktop-sign-in');
    const settings=await listed(page,'settings','desktop-sign-in');
    const combined=await listed(page,'desktop settings','desktop-sign-in');
    const independent=await fresh(tab=>listed(tab,'desktop settings','desktop-sign-in'));
    row.actual={desktop,settings,combined,independent};
    await shot(page,'combined-search');
    assert.ok(desktop.some(x=>!settings.includes(x)));assert.ok(settings.some(x=>!desktop.includes(x)));
    assert.deepEqual(combined,desktop.filter(x=>settings.includes(x)));
    assert.deepEqual(independent,combined);
  });
  await goal('cockpit-guide-index-hosting-choice-presents-two-distinct-branches',
    ui+':176-215; apps/engine/src/http/reference/subkit-cloud.en.md:1-9; apps/engine/src/http/reference/run-the-engine.en.md:1-9',
    'The hosting choice groups the browser-hosted and self-hosted chapter links, and each opens its own guide.',async row=>{
    await open(page,docs);
    const choice=page.getByTestId('docs-choice').and(page.locator('[data-choice="hosting"]'));
    await choice.waitFor();
    const branches=await choice.getByTestId('docs-entry').evaluateAll(nodes=>nodes.map(n=>new URL(n.href).pathname.split('/').at(-1)));
    await shot(page,'hosting-choice');
    const headings=[];
    for(const slug of branches){
      headings.push(await fresh(async tab=>{
        await open(tab,docs);await bySlug(tab,slug).click();await article(tab).waitFor();
        return {slug:new URL(tab.url()).pathname.split('/').at(-1),heading:await heading(tab)};
      }));
    }
    row.actual={branches,headings};
    assert.deepEqual(branches,['subkit-cloud','run-the-engine']);
    assert.deepEqual(headings,[{slug:'subkit-cloud',heading:'Use SubKit Cloud'},{slug:'run-the-engine',heading:'Run the engine'}]);
  });
  await goal('cockpit-guide-filter-collapses-single-hosting-option-to-chapter',
    model+':117-131; '+ui+':238-264',
    'Searching for the self-hosted guide shows it as an ordinary chapter and omits the other hosting option rather than leaving a one-option choice group.',async row=>{
    await open(page,docs);await page.getByTestId('docs-choice').first().waitFor();
    const unfiltered=await page.getByTestId('docs-choice').count();
    const query='Run SubKit yourself';
    const actual=await listed(page,query,'run-the-engine');
    const shape=async tab=>({choice:await tab.getByTestId('docs-choice').count(),nested:await tab.getByTestId('docs-choice').getByTestId('docs-entry').count()});
    const filtered=await shape(page);
    const control=await fresh(async tab=>{await listed(tab,query,'run-the-engine');return shape(tab);});
    row.actual={unfiltered,actual,filtered,control};
    await shot(page,'single-hosting-result');
    assert.ok(unfiltered>0);assert.deepEqual(actual,['run-the-engine']);
    assert.deepEqual(filtered,{choice:0,nested:0});assert.deepEqual(filtered,control);
  });
  await goal('cockpit-guide-numbered-start-path-counts-hosting-choice-once',
    model+':73-94; '+ui+':222-265',
    'The numbered Getting Started path treats both hosting choices as one step and continues with consecutive numbering.',async row=>{
    const read=async tab=>{
      await open(tab,docs);
      const start=tab.getByTestId('docs-section-start');
      await start.getByTestId('docs-step').first().waitFor();
      return {steps:await start.getByTestId('docs-step').allTextContents(),groups:await start.getByTestId('docs-choice').count(),
        branchStep:await start.getByTestId('docs-choice').getByTestId('docs-step').innerText(),
        setup:await bySlug(tab,'first-run-setup').getByTestId('docs-step').innerText()};
    };
    const actual=await read(page),independent=await german(read);
    row.actual={actual,independent};
    await shot(page,'numbered-reading-path');
    assert.deepEqual(actual,{steps:['1','2','3','4'],groups:1,branchStep:'2',setup:'3'});
    assert.deepEqual(independent,actual);
  });
  await goal('cockpit-guide-external-destination-announced-in-accessible-name',
    ui+':440-451; apps/cockpit/src/lib/i18n/shell.ts:129,365; apps/engine/src/http/reference/desktop-sign-in.en.md:20',
    'A guide’s externally opening link announces the new tab in the accessible name in both supported locales.',async row=>{
    async function describe(tab,words){
      await open(tab,docs+'/desktop-sign-in');
      await article(tab).waitFor({timeout:10000});
      const link=tab.getByTestId('docs-external-link').and(tab.locator('a[href$="/subkit-desktop-mac-arm64.dmg"]'));
      await link.waitFor();
      await link.scrollIntoViewIfNeeded();
      return {accessible:(await link.ariaSnapshot()).split('\n')[0],recognized:await tab.getByRole('link',{name:words}).count(),target:await link.getAttribute('target'),href:new URL(await link.getAttribute('href'),tab.url()).pathname};
    }
    const en=await describe(page,/Download it for Mac.*opens in a new tab/i);
    const de=await german(tab=>describe(tab,/Lade sie für den Mac herunter.*öffnet in einem neuen Tab/i));
    row.actual={en,de};
    await shot(page,'external-link-announcement');
    assert.match(en.accessible,/opens in a new tab/);assert.match(de.accessible,/öffnet in einem neuen Tab/);
    assert.equal(en.target,'_blank');assert.equal(de.target,'_blank');
    assert.equal(en.href,'/MikeBild/subkit/releases/latest/download/subkit-desktop-mac-arm64.dmg');assert.equal(de.href,en.href);
    assert.equal(en.recognized,1);assert.equal(de.recognized,1);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,900); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
