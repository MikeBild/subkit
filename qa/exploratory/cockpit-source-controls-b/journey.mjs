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
  let watchedSourceId;
  const attentionReads=[];
  const monitor=res=>{
    const pathname=new URL(res.url()).pathname;
    if(watchedSourceId&&pathname===prefix+'/api/v1/attention'){
      const sourceId=watchedSourceId;
      attentionReads.push(res.json().then(data=>({
        status:res.status(),
        hasSource:data.items?.some(item=>item.subject?.id===sourceId&&item.reason==='knowledge_review_due') ?? false
      }),()=>({status:res.status(),unreadable:true})));
    }
    if(pathname.includes('/api/v1/knowledge-sources')||pathname.endsWith('/api/v1/attention'))void browserResponse(res);
  };
  page.on('response',monitor);
  const original='## Raw formatting\n\nSynthetic *italic* and **bold** for 東京 and Zürich.';
  const raw=await seed('raw-source-fixture','Raw source fixture',original);
  const cancelled=await seed('review-cancel-fixture','Review cancellation fixture','A separate review control.');
  const due=await seed('review-inbox-fixture','Inbox due source','A synthetic document for review.');
  const bundle=(await ok(route+'/bundle','POST',{name:'Navigation bundle fixture',slug:'navigation-bundle-fixture',files:[
    {path:'/north.md',content:'# North depot\n\nInspect the north warehouse doors.'},
    {path:'/south.md',content:'# South depot\n\nInspect the south delivery lamps.'},
  ]},owner,200)).knowledge_source;
  await goal('cockpit-source-create-inline-preserves-localized-heading-and-text',ui+'add-source-dialog.tsx:45-105; '+ui+'source-text-fields.tsx:20-49',
    'Submitting a localized source name and Markdown from the browser opens that same source with the persisted text.',async row=>{
    await add();
    const name='Référentiel 東京 – accueil', text='# Consignes Zürich\n\nBienvenue à São Paulo.';
    await id('src-name').fill(name);await page.locator('#src-text').fill(text);
    const pending=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/inline')&&r.request().method()==='POST');
    await id('kn-add').click();
    const response=await pending;
    if(response.ok())await heading(name).waitFor();
    await shot('source-created');
    const source=(await inventory()).find(x=>x.name===name);
    const persisted=source?await data(source.id):null;
    row.actual={status:response.status(),name:source?.name,documents:persisted?.documents,heading:await heading(name).isVisible()};
    assert.equal(response.status(),201);assert.equal(source?.name,name);assert.equal(row.actual.heading,true);
    assert.equal(persisted?.documents[0]?.content,text);
  });
  await goal('cockpit-source-cancel-add-leaves-inventory-unchanged',ui+'add-source-dialog.tsx:105-125',
    'Cancelling the filled source form does not add a record and the source list is available again.',async row=>{
    const initial=(await inventory()).map(x=>x.id).sort();
    await add();
    await id('src-name').fill('Never save this title');await page.locator('#src-text').fill('This form should never be committed.');
    const observed=[];
    const listener=r=>{if(new URL(r.url()).pathname.endsWith(route+'/inline')&&r.method()==='POST')observed.push(r.method());};
    page.on('request',listener);
    await id('common-cancel').click();
    await id('kn-sources-add').waitFor();await id('src-name').waitFor({state:'hidden'});
    page.off('request',listener);
    const persisted=(await inventory()).map(x=>x.id).sort();await shot('source-create-cancelled');
    row.actual={initial,persisted,observed,formClosed:!await id('src-name').isVisible()};
    assert.deepEqual(persisted,initial);assert.deepEqual(observed,[]);assert.equal(row.actual.formClosed,true);
  });
  await goal('cockpit-source-raw-toggle-reveals-markdown-markup',ui+'source-content.tsx:37-61; '+ui+'raw-text.tsx:1-6',
    'Raw mode exposes the saved Markdown syntax and switching back renders emphasis without altering content.',async row=>{
    await open(raw);
    await id('knowledge-section').locator('strong').filter({hasText:'bold'}).waitFor();
    await id('kn-sources-raw').click();
    const rawText=await id('knowledge-raw').locator('code').innerText();
    await shot('raw-source-markup');
    await id('kn-sources-raw').click();
    const back=await id('knowledge-section').locator('em').filter({hasText:'italic'}).isVisible();
    const persisted=(await data(raw.id)).documents[0].content;
    row.actual={raw:rawText,rendered:back,persisted};
    assert.ok(rawText.includes('**bold**'));assert.ok(rawText.includes('東京 and Zürich'));
    assert.equal(back,true);assert.equal(persisted,original);
  });
  await goal('cockpit-source-review-date-cancel-retains-persisted-deadline',ui+'review-date-dialog.tsx:26-53; '+doc+':56-64',
    'Cancelling a changed review date preserves the previously stored date and reopens that earlier value.',async row=>{
    const initial='2028-01-13T00:00:00.000Z';
    await ok(route+'/'+cancelled.id,'PATCH',{review_due_at:initial},owner);
    await open(cancelled);await review();const form=id('kn-sources-review-dialog');
    const before=await form.locator('input[type=date]').inputValue();
    await form.locator('input[type=date]').fill('2028-05-20');await form.getByRole('button',{name:'Cancel',exact:true}).click();
    await form.waitFor({state:'hidden'});
    await review();const reopened=await form.locator('input[type=date]').inputValue();
    await shot('review-date-cancelled');
    await form.getByRole('button',{name:'Cancel',exact:true}).click();
    const persisted=(await detail(cancelled.id)).review_due_at;
    row.actual={before,reopened,persisted};
    assert.deepEqual(row.actual,{before:'2028-01-13',reopened:'2028-01-13',persisted:initial});
  });
  await goal('cockpit-source-due-review-links-overview-to-exact-source',doc+':56-64',
    'A saved overdue review appears in the Inbox and the Review action opens the corresponding source.',async row=>{
    watchedSourceId=due.id;
    await open(due);await review();
    await id('kn-sources-review-dialog').locator('input[type=date]').fill('2026-10-15');
    const pending=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/'+due.id)&&r.request().method()==='PATCH');
    await id('kn-sources-review-save').click();const response=await pending;
    await id('kn-sources-review-dialog').waitFor({state:'hidden'});
    await page.getByTestId('nav-intake').click();
    const inbox=page.getByTestId('inbox-page');
    await inbox.waitFor();
    const attention=await ok('/v1/attention','GET',undefined,peer);
    const expectedItem=attention.items.find(x=>x.subject?.id===due.id&&x.reason==='knowledge_review_due');
    assert.ok(expectedItem,'Independent HTTP must name the due source');
    const sourceRow=inbox.getByRole('listitem').filter({has:page.getByRole('button',{name:due.name,exact:true})});
    const action=sourceRow.getByRole('button',{name:'Review',exact:true});
    const href=expectedItem.actions.find(a=>a.verb==='review').href;
    try {
      await action.waitFor();
    } catch (error) {
      const sessionAttention=await ok(prefix+'/api/v1/attention','GET',undefined,session);
      const sessionItem=sessionAttention.items.find(item=>item.reason==='knowledge_review_due');
      row.actual={
        savedStatus:response.status(),readerFoundSource:true,
        sessionFoundSource:sessionItem?.subject?.id===due.id,
        sessionDueCount:sessionItem?.counts?.knowledge_reviews ?? 0,
        sessionHasReview:sessionItem?.actions.some(a=>a.verb==='review'&&a.href===href) ?? false,
        visibleRows:await inbox.getByRole('listitem').count(),
        sourceButtons:await inbox.getByRole('button',{name:due.name,exact:true}).count(),
        reviewButtons:await inbox.getByRole('button',{name:'Review',exact:true}).count(),
        matchingRows:await sourceRow.count(),
        browserReads:await Promise.all(attentionReads)
      };
      const received=attentionReads.length;
      try {
        await page.reload();
        await inbox.waitFor();
        await action.waitFor();
        row.actual.afterReload={reviewVisible:true};
      } catch {
        row.actual.afterReload={reviewVisible:await action.isVisible(),inboxVisible:await inbox.isVisible()};
      }
      row.actual.afterReload.browserReads=await Promise.all(attentionReads.slice(received));
      throw error;
    }
    await shot('due-review-inbox');
    await action.click();await heading(due.name).waitFor();
    const persisted=(await detail(due.id)).review_due_at;
    row.actual={http:response.status(),href,page:new URL(page.url()).pathname,persisted};
    assert.equal(response.status(),200);assert.ok(href.endsWith('/knowledge/'+due.id));
    assert.ok(row.actual.page.endsWith('/knowledge/'+due.id));assert.equal(persisted,'2026-10-15T00:00:00.000Z');
  });
  await goal('cockpit-source-section-selection-survives-reload-and-back',ui+'source-content.tsx:17-35,56-65',
    'Opening a section sets a reloadable selection and All sections returns to both original choices.',async row=>{
    await open(bundle);
    const wire=await ok(route+'/'+bundle.id+'/chunks','GET',undefined,peer);
    const chunk=wire.items.find(x=>x.path==='/south.md');
    assert.ok(chunk,'Independent HTTP must contain south.md');
    const sections=id('kn-sources-section'), south=sections.filter({hasText:chunk.title?.trim()||chunk.path});
    await south.click();
    await id('knowledge-section').getByText('Inspect the south delivery lamps.').waitFor();
    const location=page.url();await page.reload();
    await id('knowledge-section').getByText('Inspect the south delivery lamps.').waitFor();
    await shot('source-section-reopened');
    const rendered=await id('knowledge-section').innerText();
    await page.getByRole('button',{name:'All sections',exact:true}).click();
    await south.waitFor();
    const paths=(await data(bundle.id)).documents.map(x=>x.path).sort();
    row.actual={rendered,location,returned:await sections.count(),paths};
    assert.ok(new URL(location).searchParams.has('section'));assert.match(rendered,/south delivery lamps/);
    assert.doesNotMatch(rendered,/north warehouse/);assert.equal(row.actual.returned,2);assert.deepEqual(paths,['/north.md','/south.md']);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
