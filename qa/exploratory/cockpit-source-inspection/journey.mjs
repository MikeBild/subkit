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
  const sourceEdit=async()=>{
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    await id('kn-sources-editText').click();
    await page.locator('#src-body').waitFor();
  };
  const body=async id=>(await data(id)).documents[0].content;
  const editorDoc='apps/cockpit/src/components/cockpit/patterns/markdown-editor.tsx';
  await goal('cockpit-source-preview-renders-unsaved-markdown-without-writing',editorDoc+':194-228',
    'Preview renders a draft heading without replacing the saved source text.',async row=>{
    await open(raw);await sourceEdit();
    await page.locator('#src-body').fill('# Unsaved Montréal heading');
    assert.equal(await page.locator('#src-body').inputValue(),'# Unsaved Montréal heading');
    await page.getByRole('dialog').getByText('Preview',{exact:true}).click();
    await shot('unsaved-markdown-preview');
    const preview=page.getByRole('dialog').getByRole('heading',{name:'Unsaved Montréal heading',exact:true});
    row.actual={rendered:await preview.innerText(),saved:await body(raw.id),editorHidden:!await page.locator('#src-body').isVisible()};
    assert.deepEqual(row.actual,{rendered:'Unsaved Montréal heading',saved:original,editorHidden:true});
  });
  await goal('cockpit-source-toolbar-inserts-emphasis-without-saving',editorDoc+':145-185',
    'The Markdown formatting toolbar wraps a selected word without committing the draft.',async row=>{
    await open(raw);await sourceEdit();
    const text=page.locator('#src-body');
    await text.fill('Synthetic word');
    await text.press('End');await text.press('Shift+Home');
    await page.getByRole('button',{name:'Bold',exact:true}).click();
    row.actual={draft:await text.inputValue(),stored:await body(raw.id)};
    await shot('source-toolbar-bold');
    assert.deepEqual(row.actual,{draft:'**Synthetic word**',stored:original});
  });
  await goal('cockpit-source-version-history-shows-initial-version','apps/cockpit/src/features/knowledge/ui/source-detail.tsx:147-158; apps/cockpit/src/features/knowledge/shell.tsx:623-640',
    'The Versions tab lists the initial version and marks it current before any revision.',async row=>{
    await open(cancelled);
    await page.getByRole('tab',{name:'Versions',exact:true}).click();
    const entry=id('kn-version-1');
    await entry.waitFor();
    const history=(await ok(route+'/'+cancelled.id+'/history','GET',undefined,peer)).items;
    row.actual={label:await entry.innerText(),versions:history.map(x=>x.version)};
    await shot('initial-source-version');
    assert.match(row.actual.label,/Version 1/);assert.match(row.actual.label,/Current/);
    assert.deepEqual(row.actual.versions,[1]);
  });
  await goal('cockpit-source-usage-identifies-unlinked-source',ui+'source-detail.tsx:140-148; apps/cockpit/src/features/knowledge/shell.tsx:512-530',
    'A fresh global source with no named workflow uses shows the global availability message instead of an empty unlabeled panel.',async row=>{
    await open(due);
    await page.getByRole('tab',{name:'Usage',exact:true}).click();
    const message=page.getByText('Available in every chat and workflow.',{exact:true});
    await message.waitFor();
    row.actual={message:await message.innerText(),rows:await page.locator('[data-testid^="kn-use-"]').count(),scope:(await detail(due.id)).scope};
    await shot('global-source-usage');
    assert.deepEqual(row.actual,{message:'Available in every chat and workflow.',rows:0,scope:'global'});
  });
  await goal('cockpit-source-facts-expose-stable-reference',ui+'source-facts.tsx:18-26,44-49',
    'The source facts include a reusable source reference derived from the stored slug and the same record ID.',async row=>{
    await open(raw);
    const toggle=id('side-panel-toggle');
    if(await toggle.getAttribute('aria-expanded')!=='true') await toggle.click();
    await id('side-panel-tab-details').click();
    const facts=id('kn-facts');
    await facts.waitFor();
    const stored=await detail(raw.id);
    const observed=await facts.innerText();
    row.actual={ref:observed.includes('@source:'+stored.slug),id:observed.includes(stored.id),slug:stored.slug};
    await shot('source-reference-facts');
    assert.deepEqual(row.actual,{ref:true,id:true,slug:'raw-source-fixture'});
  });
  await goal('cockpit-source-section-raw-mode-keeps-selected-document',ui+'source-content.tsx:28-62',
    'Turning raw mode on and off within a selected section leaves the same document selected.',async row=>{
    await open(bundle);
    const wire=await ok(route+'/'+bundle.id+'/chunks','GET',undefined,peer);
    const south=wire.items.find(x=>x.path==='/south.md');
    await id('kn-sources-section').filter({hasText:south.title?.trim()||south.path}).click();
    const url=page.url();
    await id('kn-sources-raw').click();
    await id('knowledge-raw').waitFor();
    await id('kn-sources-raw').click();
    const selected=id('knowledge-section');
    await selected.getByText('Inspect the south delivery lamps.').waitFor();
    row.actual={sameURL:page.url()===url,south:await selected.innerText(),files:(await data(bundle.id)).documents.length};
    await shot('source-selection-after-raw');
    assert.equal(row.actual.sameURL,true);assert.match(row.actual.south,/south delivery lamps/);
    assert.doesNotMatch(row.actual.south,/north warehouse/);assert.equal(row.actual.files,2);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
