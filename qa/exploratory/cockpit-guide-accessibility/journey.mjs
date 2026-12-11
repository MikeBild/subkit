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
  const opened = new WeakSet();
  async function open(tab,url,readyId='docs-search') {
    const startup = opened.has(tab) ? null : observeBrowserStartup(tab,new URL(base).origin);
    opened.add(tab);
    const response=await tab.goto(url,{waitUntil:'domcontentloaded'});
    await browserResponse(response);
    if (startup) {
      const row = report.attempts.at(-1);
      const document = {};
      (row.documents ??= []).push(document);
      await startup(page => page.getByTestId(readyId).waitFor({timeout:10000}),document);
    }
    return response;
  }
  async function chapter(tab,slug) {
    await open(tab,docs+'/'+slug,'docs-article');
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

  await goal('cockpit-guide-browser-back-restores-index-filter',
    ui+':134-150,222-236',
    'Browser Back after visiting a documentation result restores the prior search and its result set.',async row=>{
    const term='operate the desktop sign-in';
    await searchFor(term);
    const link=page.getByRole('link',{name:/Operate the desktop sign-in/}).first();
    await link.waitFor();
    const prior=await slugs(page);
    const url=page.url();
    await link.click();
    await article(page).waitFor();
    await page.goBack();
    await link.waitFor();
    const reopened=await fresh(async tab=>{await open(tab,url); await search(tab).waitFor(); await tab.getByRole('link',{name:/Operate the desktop sign-in/}).first().waitFor();return await slugs(tab);});
    row.actual={query:await search(page).inputValue(),prior,after:await slugs(page),reopened};
    await shot(page,'back-to-filter');
    assert.equal(row.actual.query,term);
    assert.ok(prior.includes('desktop-sign-in'));
    assert.deepEqual(row.actual.after,prior);
    assert.deepEqual(reopened,prior);
  });
  await goal('cockpit-guide-search-hides-unmatched-section-groups',
    model+':97-116; '+ui+':313-335',
    'The filtered documentation index hides empty section groups while keeping the matching section.',async row=>{
    const groups=tab=>tab.locator('[data-testid^="docs-section-"]').evaluateAll(nodes=>nodes.map(x=>x.dataset.testid));
    await open(page,docs);
    await entries(page).first().waitFor();
    const before=await groups(page);
    const term='operate the desktop sign-in';
    await search(page).fill(term);
    await page.waitForURL(u=>u.searchParams.get('q')===term);
    await page.getByRole('link',{name:/Operate the desktop sign-in/}).first().waitFor();
    await page.getByTestId('docs-section-start').waitFor({state:'hidden'});
    const after=await groups(page);
    const url=page.url();
    const independent=await fresh(async tab=>{await open(tab,url);await entries(tab).first().waitFor();return await groups(tab);});
    row.actual={before,after,independent};
    await shot(page,'matching-section-groups');
    assert.ok(before.includes('docs-section-start'));
    assert.ok(after.length>0&&after.length<before.length);
    assert.ok(!after.includes('docs-section-start'));
    assert.deepEqual(independent,after);
  });
  await goal('cockpit-guide-shell-example-shows-language-label',
    'apps/engine/src/http/reference/run-the-engine.en.md:28-31; '+ui+':489-509',
    'A fenced Bash example displays its language and real shell text in Cockpit.',async row=>{
    async function read(tab) {
      const code=tab.getByTestId('docs-code').first();
      await code.waitFor();
      return {language:await code.getAttribute('data-lang'),label:await code.getByText('bash',{exact:true}).isVisible(),text:await code.locator('pre').innerText()};
    }
    await chapter(page,'run-the-engine');
    const actual=await read(page);
    await page.getByTestId('docs-code').first().scrollIntoViewIfNeeded();
    await shot(page,'bash-language-label');
    const independent=await fresh(async tab=>{await chapter(tab,'run-the-engine');return await read(tab);});
    row.actual={actual,independent};
    assert.equal(actual.language,'bash');
    assert.equal(actual.label,true);
    assert.match(actual.text,/mkdir subkit/);
    assert.deepEqual(independent,actual);
  });
  async function german(action) {
    const ctx=await browser.newContext({locale:'de-DE',viewport:{width:1500,height:940}});
    await ctx.addCookies([{name,value:value.join('='),url:base}]);
    await ctx.addInitScript(()=>localStorage.setItem('sk-cockpit-locale','de'));
    try{return await action(await ctx.newPage());}finally{await ctx.close();}
  }
  await goal('cockpit-guide-localized-screenshot-uses-german-asset',
    'apps/engine/src/http/reference/cockpit-app.de.md:25; '+ui+':465-487',
    'The German app chapter shows the German illustration and German alt description, not the English asset.',async row=>{
    const details=async tab=>{
      await chapter(tab,'cockpit-app');
      const img=tab.getByTestId('docs-image').first().locator('img');
      await img.scrollIntoViewIfNeeded();
      await img.evaluate(e=>e.decode());
      return await img.evaluate(e=>({path:new URL(e.currentSrc).pathname,alt:e.alt,width:e.naturalWidth}));
    };
    const de=await german(async tab=>{const v=await details(tab);await shot(tab,'german-overview-image');return v;});
    const en=await fresh(details);
    row.actual={de,en};
    assert.match(de.path,/cockpit-app-install\.de\.webp$/);
    assert.match(de.alt,/Arbeitsbereich/);
    assert.ok(de.width>0);
    assert.match(en.path,/cockpit-app-install\.en\.webp$/);
    assert.notEqual(en.alt,de.alt);
  });
  await goal('cockpit-guide-narrow-layout-expands-section-navigation',
    ui+':863-884; apps/cockpit/src/components/cockpit/patterns/reading.tsx:64-100',
    'On a narrow screen the inline table of contents expands and collapses, restoring usable section links.',async row=>{
    const tab=await c.newPage();
    try {
      await tab.setViewportSize({width:430,height:850});
      await chapter(tab,'desktop-sign-in');
      const button=tab.getByTestId('docs-toc-toggle');
      await button.waitFor();
      const link=tab.getByTestId('docs-toc').getByRole('link',{name:'How the sign-in works',exact:true});
      const closed=await button.getAttribute('aria-expanded');
      await button.click();
      await link.waitFor();
      const opened=await button.getAttribute('aria-expanded');
      const fragment=new URL(await link.getAttribute('href'),tab.url()).hash;
      await shot(tab,'narrow-section-navigation');
      await button.click();
      await link.waitFor({state:'hidden'});
      row.actual={closed,opened,collapsed:await button.getAttribute('aria-expanded'),fragment};
      assert.deepEqual([closed,opened,row.actual.collapsed],['false','true','false']);
      assert.ok(fragment.length>1);
    } finally { await tab.close(); }
  });
  await goal('cockpit-guide-german-previous-card-opens-localized-chapter',
    ui+':685-710; apps/engine/src/http/reference/first-run-setup.de.md:1-10',
    'The German previous-chapter card names the preceding guide in German and opens that localized article.',async row=>{
    const visited=await german(async tab=>{
      await chapter(tab,'first-workflow');
      const previous=tab.getByTestId('docs-previous');
      const label=await previous.innerText();
      await previous.click();
      await tab.waitForURL(u=>u.pathname.endsWith('/first-run-setup'));
      await article(tab).getByRole('heading',{name:'Erstes Setup',exact:true}).waitFor();
      await shot(tab,'localized-previous-chapter');
      return {label,heading:await heading(tab)};
    });
    const readback=await german(async tab=>{await chapter(tab,'first-run-setup');return await heading(tab);});
    row.actual={visited,readback};
    assert.match(visited.label,/Erstes Setup/);
    assert.equal(visited.heading,'Erstes Setup');
    assert.equal(readback,visited.heading);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,900); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
