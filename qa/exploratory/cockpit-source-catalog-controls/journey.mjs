import { createHash } from 'node:crypto';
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
async function goal(id, contract, expected, check) {
  const row = {id, contract, expected, status: 'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) { row.error = String(error.message); row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive'; }
}
try {
  const local = await api('/v1/identity/local-session','POST',{
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic knowledge audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US',viewport:{width:1440,height:1150}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const actor=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const keyFor=async id=>(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:id,name:'Synthetic knowledge QA'},session,201)).plaintext_key;
  const author=await keyFor(actor.id);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'knowledge-cockpit-reader@example.test',display_name:'Synthetic reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  const reader=await keyFor(member.id);
  const route='/v1/knowledge-sources',owner={key:author},peer={key:reader};
  const doc='apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md';
  const ui='apps/cockpit/src/features/knowledge/ui/';
  const id=x=>page.getByTestId(x);
  const detail=id=>ok(route+'/'+id,'GET',undefined,peer);
  const data=id=>ok(route+'/'+id+'/content','GET',undefined,peer);
  const inventory=async()=> (await ok(route,'GET',undefined,peer)).items;
  const seed=(slug,name,content)=>ok(route+'/inline','POST',{slug,name,content},owner,201);
  const shot=name=>page.screenshot({path:out+'/'+name+'.png'});
  const heading=name=>page.getByRole('heading',{name,exact:true}).first();
  const shell=slug=>base+prefix+slug;
  const open=async source=>{await page.goto(shell('/knowledge/'+source.id));await heading(source.name).waitFor();};
  const add=async()=>{
    await page.goto(shell('/knowledge'));
    await id('kn-sources-add').click();
    await id('kn-sources-mode-text').click();
  };
  const review=async()=>{
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    await id('kn-sources-review').click();
    await id('kn-sources-review-dialog').waitFor();
  };
  const monitor=res=>{
    const pathname=new URL(res.url()).pathname;
    if(pathname.includes('/api/v1/knowledge-sources')||pathname.endsWith('/api/v1/attention'))void browserResponse(res);
  };
  page.on('response',monitor);
  const original='## Raw formatting\n\nSynthetic *italic* and **bold** for 東京 and Zürich.';
  const raw=await seed('raw-source-fixture','Raw source fixture',original);
  const cancelled=await seed('review-cancel-fixture','Review cancellation fixture','A separate review control.');
  const due=await seed('review-overview-fixture','Overview due source','A synthetic document for review.');
  const bundle=(await ok(route+'/bundle','POST',{name:'Navigation bundle fixture',slug:'navigation-bundle-fixture',files:[
    {path:'/north.md',content:'# North depot\n\nInspect the north warehouse doors.'},
    {path:'/south.md',content:'# South depot\n\nInspect the south delivery lamps.'},
  ]},owner,200)).knowledge_source;
  const mainDoc='apps/cockpit/src/features/knowledge/ui/sources-list.tsx';
  const shellDoc='apps/cockpit/src/features/knowledge/shell.tsx';
  const rows=()=>id('kn-row');
  const rowOf=name=>page.getByRole('row',{name,exact:true});
  const names=()=>rows().evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')));
  const index=async()=>{await page.goto(shell('/knowledge'));await rowOf(raw.name).waitFor();};
  const attr=control=>control.locator('..').getAttribute('aria-sort');
  await goal('cockpit-source-list-name-sort-toggles-direction',mainDoc+':68-87; '+shellDoc+':259-287',
    'The source-name header reverses the order of the loaded names and exposes the direction to assistive clients.',async row=>{
    await index();const control=id('kn-sort-name');
    const items=(await inventory()).map(x=>x.name).sort((a,b)=>a.localeCompare(b));
    await control.click();const one=await attr(control),first=await names();
    await control.click();const two=await attr(control),second=await names();
    row.actual={one,two,first,second};
    await shot('source-name-sort');
    const expected=direction=>direction==='ascending'?items:[...items].reverse();
    assert.ok(['ascending','descending'].includes(one));assert.ok(['ascending','descending'].includes(two));
    assert.notEqual(one,two);assert.deepEqual(first,expected(one));assert.deepEqual(second,expected(two));
  });
  await goal('cockpit-source-list-section-sort-ranks-bundle',mainDoc+':65-95; '+shellDoc+':259-287',
    'Sorting by sections ranks the two-document bundle ahead of sources with one section.',async row=>{
    await index();
    const control=id('kn-sort-sections');
    await control.click();
    if(await attr(control)!=='descending') await control.click();
    const chunks=(await ok(route+'/'+bundle.id+'/chunks','GET',undefined,peer)).items;
    row.actual={direction:await attr(control),top:(await names())[0],paths:[...new Set(chunks.map(x=>x.path))].sort()};
    await shot('source-section-sort');
    assert.deepEqual(row.actual,{direction:'descending',top:bundle.name,paths:['/north.md','/south.md']});
  });
  await goal('cockpit-source-list-keyboard-opens-exact-record',shellDoc+':317-338',
    'Pressing Enter on a focused source row opens that source rather than the neighboring records.',async row=>{
    await index();
    const selected=rowOf(bundle.name);await selected.focus();
    const focused=await selected.evaluate(el=>el===document.activeElement);
    await page.keyboard.press('Enter');await heading(bundle.name).waitFor();
    row.actual={focused,path:new URL(page.url()).pathname,id:(await detail(bundle.id)).id,name:await heading(bundle.name).innerText()};
    await shot('source-row-keyboard-open');
    assert.deepEqual(row.actual,{focused:true,path:prefix+'/knowledge/'+bundle.id,id:bundle.id,name:bundle.name});
  });
  await goal('cockpit-source-list-empty-search-reset-restores-rows','apps/cockpit/src/components/cockpit/patterns/list-kit.tsx:223-263',
    'An unmatched search shows an explicit empty state, and resetting restores the original inventory.',async row=>{
    await index();
    const before=(await inventory()).map(x=>x.name).sort();
    await id('kn-search').fill('QASYNTHEVERNOT');
    await page.getByText('No matching records',{exact:true}).waitFor();
    const empty=await rows().count();await shot('source-catalog-empty-search');
    await id('kn-reset').click();
    await rowOf(raw.name).waitFor();
    row.actual={empty,after:(await names()).sort(),search:await id('kn-search').inputValue()};
    await shot('source-catalog-search-reset');
    assert.deepEqual(row.actual,{empty:0,after:before,search:''});
  });
  await goal('cockpit-source-list-category-filter-excludes-other-block','apps/cockpit/src/components/cockpit/patterns/list-kit.tsx:232-248; '+mainDoc+':47-65',
    'The category chip filters out sources from the other block while leaving the selected records in their stored category.',async row=>{
    await ok(route+'/'+raw.id,'PATCH',{category:'local-catalog'},owner);
    await ok(route+'/'+bundle.id,'PATCH',{category:'local-catalog'},owner);
    await index();
    const chip=id('kn-category-local-catalog');await chip.click();
    await rowOf(bundle.name).waitFor();
    row.actual={chip:await chip.getAttribute('aria-pressed'),shown:(await names()).sort(),http:(await inventory()).filter(x=>x.category==='local-catalog').map(x=>x.name).sort()};
    await shot('source-category-chip');
    assert.deepEqual(row.actual,{chip:'true',shown:[raw.name,bundle.name].sort(),http:[raw.name,bundle.name].sort()});
  });
  await goal('cockpit-source-list-summary-counts-filtered-sections',mainDoc+':57-65',
    'Searching for a two-section bundle updates the summary to one source and two sections.',async row=>{
    await index();await id('kn-search').fill(bundle.name);
    const summary=id('kn-sources-summary');
    await summary.getByText(/1 source.*2 sections/).waitFor();
    const docs=(await data(bundle.id)).documents;
    row.actual={summary:await summary.innerText(),names:await names(),sections:docs.length};
    await shot('source-filtered-summary');
    assert.match(row.actual.summary,/1 source.*2 sections/);assert.deepEqual(row.actual.names,[bundle.name]);assert.equal(docs.length,2);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
