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
  await goal('cockpit-guide-external-destination-announced-in-accessible-name',
    ui+':440-451; apps/cockpit/src/lib/i18n/shell.ts:129,365; apps/engine/src/http/reference/desktop-sign-in.en.md:20',
    'A guide’s externally opening link announces the new tab in the accessible name in both supported locales.',async row=>{
    row.profiles = [];
    async function describe(tab,words,locale){
      const profile = { locale };
      row.profiles.push(profile);
      const startup = observeBrowserStartup(tab, new URL(base).origin);
      await open(tab,root+'/');
      await startup(ready,profile);
      const term=locale==='de'?'Desktop-Anmeldung betreiben':'Operate the desktop sign-in';
      await listed(tab,term,'desktop-sign-in');
      await bySlug(tab,'desktop-sign-in').click();
      await article(tab).waitFor({timeout:10000});
      const link=tab.getByTestId('docs-external-link').and(tab.locator('a[href$="/subkit-desktop-mac-arm64.dmg"]'));
      await link.waitFor();
      await link.scrollIntoViewIfNeeded();
      return {accessible:(await link.ariaSnapshot()).split('\n')[0],recognized:await tab.getByRole('link',{name:words}).count(),target:await link.getAttribute('target'),href:new URL(await link.getAttribute('href'),tab.url()).pathname};
    }
    const en=await describe(page,/Download it for Mac.*opens in a new tab/i,'en');
    const de=await german(tab=>describe(tab,/Lade sie für den Mac herunter.*öffnet in einem neuen Tab/i,'de'));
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
    report.attempts.length===1&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
