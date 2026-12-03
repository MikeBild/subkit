import {createCipheriv, randomBytes, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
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
  if (env.QA_FOLLOWUP && !/edit-retains|archive-moves/.test(id)) return;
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
  const route='/v1/identity/me/notes', via=prefix+'/api'+route;
  const contract='apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md';
  const id=x=>page.getByTestId(x);
  const read=(note, tab=page)=>tab.request.get(base+via+'/'+note.id).then(async r=>{
    const body=await r.json().catch(()=>null);
    report.http.push({at:now(),path:via+'/'+note.id,method:'GET',status:r.status(),code:body?.code});
    return {status:r.status(),body};
  });
  const readTab=await c.newPage();
  const owner=actor.tenant_id??local.data.tenant_id??local.data.installation_id;
  assert.match(owner,/^[0-9a-f-]{36}$/);
  const fixtures=[];
  for(const [n, archived] of [['Confirm',false],['Edit',false],['Archive',false],['Restore',true],['Export active',false],['Export archived',true],['Forget',false]]) {
    const note={id:randomUUID(),text:'Synthetic '+n+' note for Zürich.',slug:n.toLowerCase().replaceAll(' ','-')+'-fixture'};
    const iv=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',Buffer.from(env.MASTER_KEY,'hex'),iv);
    cipher.setAAD(Buffer.from(JSON.stringify([owner,actor.id,note.id,'text'])));
    const encrypted=Buffer.concat([cipher.update(note.text),cipher.final()]);
    const sql=`INSERT INTO personal_notes (id,tenant_id,user_id,area,slug,origin,text_ciphertext,text_iv,text_auth_tag,archived_at,archive_reason) VALUES ('${note.id}','${owner}','${actor.id}','routines','${note.slug}','inferred',decode('${encrypted.toString('hex')}','hex'),decode('${iv.toString('hex')}','hex'),decode('${cipher.getAuthTag().toString('hex')}','hex'),${archived?"now(),'manual'":"NULL,NULL"});`;
    execFileSync('docker',['compose','-p',env.QA_COMPOSE_PROJECT,'-f',env.QA_COMPOSE_FILE,'exec','-T','postgres','psql','-U','subkit','-d','subkit','-v','ON_ERROR_STOP=1'],{input:sql});
    fixtures.push(note);
  }
  const [confirm,edit,archive,restore,active,archived,forget]=fixtures;
  page.on('response',r=>{if(new URL(r.url()).pathname.includes(route)) void browserResponse(r)});
  const notes=()=>page.goto(base+prefix+'/notes');
  const item=n=>id('notes-item-'+n.id+'-open');
  const open=async(n,a=false)=>{
    await notes(); if(a) await id('notes-filter-archived').click();
    await item(n).click(); await id('notes-sheet-text').waitFor();
  };
  const menu=async action=>{
    await id('notes-sheet-menu').click();
    await id('notes-sheet-'+action).click();
  };
  const mutate=async(n,tail,method,action)=>{
    const pending=page.waitForResponse(r=>new URL(r.url()).pathname===via+'/'+n.id+tail&&r.request().method()===method,{timeout:45000});
    await action(); const response=await pending; return method==='PUT' ? {status:response.status(),body:await response.json()} : response.status();
  };
  const shot=n=>page.screenshot({path:out+'/'+n+'.png'});
  await goal('cockpit-personal-note-confirm-marks-correct',contract+':103',
    'Confirm marks the note correct and the note displays Confirmed by you.',async row=>{
    await open(confirm);
    const before=(await read(confirm,readTab)).body.status;
    const status=await mutate(confirm,'/confirm','POST',()=>id('notes-sheet-confirm').click());
    await page.getByText('Confirmed by you',{exact:true}).last().waitFor();
    row.actual={before,status,after:(await read(confirm,readTab)).body.status};
    await shot('note-confirmed');
    assert.notEqual(before,'confirmed'); assert.equal(status,200); assert.equal(row.actual.after,'confirmed');
  });
  await goal('cockpit-personal-note-edit-retains-earlier-text',contract+':104',
    'Edit replaces the text and keeps the original under Earlier versions.',async row=>{
    await open(edit); await menu('edit');
    const revision='Synthetic revised route for Basel.';
    await page.locator('#notes-edit-text').fill(revision);
    const {status,body}=await mutate(edit,'','PUT',()=>id('notes-edit-submit').click());
    await id('notes-sheet-text').getByText(revision,{exact:true}).waitFor();
    await id('notes-sheet-earlier-list').getByText(edit.text,{exact:true}).waitFor();
    const after=(await read({id:body.id},readTab)).body;
    row.actual={status,text:after.text,earlier:after.earlier_versions.map(v=>v.text)};
    await shot('note-edited');
    assert.equal(status,200);assert.equal(after.text,revision);assert.ok(row.actual.earlier.includes(edit.text));
  });
  await goal('cockpit-personal-note-archive-moves-to-archived',contract+':105',
    'Archiving a note moves it out of In use and into Archived.',async row=>{
    await open(archive);
    const status=await mutate(archive,'/archive','POST',()=>menu('archive'));
    await notes();await item(active).waitFor();
    const stillActive=await item(archive).count();
    await id('notes-filter-archived').click();await item(archive).waitFor();
    row.actual={status,stillActive,archived:Boolean((await read(archive,readTab)).body.archived_at)};
    await shot('note-archived');
    assert.deepEqual(row.actual,{status:200,stillActive:0,archived:true});
  });
  await goal('cockpit-personal-note-restore-moves-to-in-use',contract+':106',
    'Restoring an archived note puts it back in the In use list.',async row=>{
    await open(restore,true);
    const status=await mutate(restore,'/restore','POST',()=>id('notes-sheet-restore').click());
    await notes();await item(restore).waitFor();
    const result=await read(restore,readTab);
    row.actual={status,archivedAt:result.body.archived_at};
    await shot('note-restored');
    assert.deepEqual(row.actual,{status:200,archivedAt:null});
  });
  await goal('cockpit-personal-note-export-omits-archived-markdown',contract+':109',
    'The downloaded Markdown includes the active note and excludes an archived note.',async row=>{
    await notes();await item(active).waitFor();
    const pending=page.waitForEvent('download');await id('notes-export').click();
    const download=await pending;const markdown=readFileSync(await download.path(),'utf8');
    row.actual={filename:download.suggestedFilename(),active:markdown.includes(active.text),archived:markdown.includes(archived.text),
      storedArchived:Boolean((await read(archived,readTab)).body.archived_at),storedActive:!(await read(active,readTab)).body.archived_at};
    await shot('note-export');writeFileSync(out+'/notes-export.md',markdown);
    assert.match(row.actual.filename,/\.md$/);assert.equal(row.actual.active,true);assert.equal(row.actual.archived,false);
    assert.equal(row.actual.storedArchived,true);assert.equal(row.actual.storedActive,true);
  });
  await goal('cockpit-personal-note-forget-removes-record',contract+':107',
    'Confirmed Forget permanently removes the note while another note still exists.',async row=>{
    await open(forget);await menu('forget');
    const dialog=id('notes-forget-dialog');
    const status=await mutate(forget,'','DELETE',()=>dialog.getByRole('button',{name:'Forget',exact:true}).click());
    await notes();await item(active).waitFor();
    const vanished=await read(forget,readTab), control=await read(active,readTab);
    row.actual={status,read:vanished.status,code:vanished.body?.code,control:control.status,rows:await item(forget).count()};
    await shot('note-forgotten');
    assert.equal(status,200);assert.equal(vanished.status,404);assert.equal(control.status,200);assert.equal(row.actual.rows,0);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===(env.QA_FOLLOWUP?2:6)&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
