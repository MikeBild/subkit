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
  const original='# Synthetic heading\n\nOriginal stock list for Zürich.';
  const fixture=name=>seed('qa-maint-'+name,'Synthetic '+name,original);
  const getBody=async id=>(await data(id)).documents[0].content;
  const menu=async action=>{
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    await id(action).click();
  };
  const form=()=>id('kn-sources-review-dialog');
  const date=()=>form().locator('input[type=date]');
  const saveReview=()=>id('kn-sources-review-save');
  const patchResponse=source=>page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/'+source.id)&&r.request().method()==='PATCH');
  const editor=()=>page.locator('#src-body');
  await goal('cockpit-source-clear-review-removes-stored-date',ui+'review-date-dialog.tsx:25-54; '+doc+':56-64',
    'Clearing an existing date and saving removes the review date on independent readback.',async row=>{
    const source=await fixture('clear-review');
    await ok(route+'/'+source.id,'PATCH',{review_due_at:'2028-01-13T00:00:00.000Z'},owner);
    await open(source);await review();
    assert.equal(await date().inputValue(),'2028-01-13');
    await date().fill('');
    const pending=patchResponse(source);await saveReview().click();
    const reply=await pending;await form().waitFor({state:'hidden'});
    await review();
    row.actual={status:reply.status(),date:await date().inputValue(),stored:(await detail(source.id)).review_due_at};
    await shot('review-date-cleared');assert.deepEqual(row.actual,{status:200,date:'',stored:null});
  });
  await goal('cockpit-source-unchanged-review-date-disables-save',ui+'review-date-dialog.tsx:25-39',
    'An unchanged review date cannot be resubmitted, and changing it enables the save action.',async row=>{
    await page.keyboard.press('Escape');
    const source=await fixture('unchanged-review');
    await ok(route+'/'+source.id,'PATCH',{review_due_at:'2028-11-03T00:00:00.000Z'},owner);
    await open(source);await review();
    const before=await saveReview().isDisabled();
    await date().fill('2028-12-04');
    const changed=await saveReview().isEnabled();
    await date().fill('2028-11-03');
    row.actual={before,changed,reverted:await saveReview().isDisabled(),stored:(await detail(source.id)).review_due_at};
    await shot('review-date-unchanged');
    assert.deepEqual(row.actual,{before:true,changed:true,reverted:true,stored:'2028-11-03T00:00:00.000Z'});
  });
  await goal('cockpit-source-edit-text-keeps-identity',ui+'text-dialog.tsx:33-89',
    'Saving a new text revision preserves the source identity and independently reopens the updated document.',async row=>{
    await page.keyboard.press('Escape');
    const source=await fixture('save-document');const fresh='# New stock list\n\nRevised quantities for Kyoto.';
    await open(source);await menu('kn-sources-editText');
    assert.equal(await editor().inputValue(),original);
    await editor().fill(fresh); await id('src-note').fill('Synthetic stock correction');
    const pending=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/'+source.id+'/content')&&['PUT','PATCH','POST'].includes(r.request().method()));
    await id('kn-save-2').click();const reply=await pending;
    await editor().waitFor({state:'hidden'});
    await open(source);
    row.actual={status:reply.status(),id:(await detail(source.id)).id,text:await getBody(source.id),
      rendered:await page.getByText('Revised quantities for Kyoto.').isVisible()};
    await shot('source-text-revised');
    assert.ok(reply.ok());assert.equal(row.actual.id,source.id);assert.equal(row.actual.text,fresh);assert.equal(row.actual.rendered,true);
  });
  await goal('cockpit-source-cancel-text-edit-keeps-original',ui+'text-dialog.tsx:40-50,80-89',
    'Cancelling a modified body clears the draft without changing the independent stored source.',async row=>{
    const source=await fixture('cancel-document');
    await open(source);await menu('kn-sources-editText');await editor().fill('# Unsaved inventory');
    await id('common-cancel-3').click();await editor().waitFor({state:'hidden'});
    await menu('kn-sources-editText');
    row.actual={reopened:await editor().inputValue(),stored:await getBody(source.id)};
    await shot('source-text-cancelled');assert.deepEqual(row.actual,{reopened:original,stored:original});
    await id('common-cancel-3').click();
  });
  await goal('cockpit-source-toggle-activity-without-deleting-content',ui+'source-menu.tsx:52-60; '+ui+'source-detail.tsx:129-138',
    'Toggling active status off and on preserves the original document and source identity.',async row=>{
    const source=await fixture('toggle-source');await open(source);
    const off=patchResponse(source);await menu('kn-sources-toggle');assert.equal((await off).status(),200);
    const inactive=(await detail(source.id)).status;
    await open(source);
    const on=patchResponse(source);await menu('kn-sources-toggle');assert.equal((await on).status(),200);
    await open(source);
    row.actual={inactive,active:(await detail(source.id)).status,content:await getBody(source.id)};
    await shot('source-reactivated');
    assert.deepEqual(row.actual,{inactive:'inactive',active:'active',content:original});
  });
  await goal('cockpit-source-add-form-requires-nonempty-content',ui+'add-source-dialog.tsx:53-59,99-125',
    'A text source without content remains unsaved, and the filled form subsequently creates the intended document.',async row=>{
    const title='Synthetic empty form control';
    await add();await id('src-name').fill(title);
    await id('kn-add').click();
    assert.equal(await id('src-name').isVisible(),true);
    const absent=(await inventory()).every(x=>x.name!==title);
    await shot('empty-source-form');
    await page.locator('#src-text').fill(original);
    const pending=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/inline')&&r.request().method()==='POST');
    await id('kn-add').click();const reply=await pending;
    await heading(title).waitFor();
    const saved=(await inventory()).find(x=>x.name===title);
    row.actual={absent,status:reply.status(),text:saved?await getBody(saved.id):null};
    await shot('corrected-source-form');
    assert.deepEqual(row.actual,{absent:true,status:201,text:original});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
