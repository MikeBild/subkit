import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';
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
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status, code: data?.code ?? null });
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
  await allowWorkspaceEgress({base,prefix:prefix+'/api',cookie});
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
  const route='/v1/files',peer={key:reader};
  page.on('response',res=>{if(new URL(res.url()).pathname.startsWith(prefix+'/api'+route)) void browserResponse(res);});
  const shot=n=>page.screenshot({path:out+'/'+n+'.png'});
  const id=x=>page.getByTestId(x);
  const fixture=(name,body)=>({name,mimeType:'text/plain',buffer:Buffer.from(body)});
  const choose=(...files)=>page.locator('input[type="file"]').first().setInputFiles(files);
  const queue=name=>id('kn-up-show').filter({hasText:name});
  const readyFile=async name=>{await queue(name).waitFor();await page.getByRole('progressbar',{name,exact:true}).and(page.locator('[aria-valuenow="100"]')).waitFor();};
  const inventory=async()=> (await ok(route+'?limit=100','GET',undefined,peer)).items;
  const stored=async name=>(await inventory()).find(x=>x.filename===name);
  const bytes=async f=>{const res=await fetch(base+route+'/'+f.id+'/content',{headers:{Authorization:'Bearer '+reader}}); report.http.push({at:now(),path:route+'/'+f.id+'/content',method:'GET',status:res.status});assert.equal(res.status,200);return await res.text();};
  const start=async()=>{await page.goto(base+prefix+'/files');await page.locator('input[type="file"]').first().waitFor({state:'attached'});};
  const doc='apps/cockpit/src/features/knowledge/files.tsx';
  await goal('cockpit-upload-queue-roundtrips-localized-filename-and-bytes',doc+':153-177,207-221','A localized filename and original text reopen from the stored Cockpit file',async row=>{
    await start();const name='Zürich 倉庫 + notes.txt',payload='Grüezi · 東京\nDepot number 7.';
    await choose(fixture(name,payload));await readyFile(name);
    await page.getByText(name,{exact:true}).last().waitFor();
    const f=await stored(name);
    row.actual={name:f?.filename,bytes:f?await bytes(f):null};await shot('localized-file');
    assert.deepEqual(row.actual,{name,bytes:payload});
  });
  await goal('cockpit-upload-queue-completes-multiple-distinct-files',doc+':155-181,218-222','One chooser selection uploads two distinct files with independent contents',async row=>{
    await start();const a='dispatch-a.txt',b='dispatch-b.txt';
    await choose(fixture(a,'Dispatch sheet A.'),fixture(b,'Dispatch sheet B.'));
    await readyFile(a);await readyFile(b);
    const [x,y]=await Promise.all([stored(a),stored(b)]);
    row.actual={first:x?.id,second:y?.id,contents:[await bytes(x),await bytes(y)]};await shot('multiple-ready');
    assert.notEqual(x.id,y.id);
    assert.deepEqual(row.actual.contents,['Dispatch sheet A.','Dispatch sheet B.']);
  });
  await goal('cockpit-upload-queue-preview-switches-and-closes',doc+':233-253,297-304','Selecting another queue entry replaces the visible local preview, then selecting it again closes the preview',async row=>{
    await start();
    const a='preview-east.txt',b='preview-west.txt';
    await choose(fixture(a,'East harbor preview sample.'),fixture(b,'West harbor preview sample.'));
    await readyFile(a);await readyFile(b);
    const preview=id('kn-up-preview');
    await queue(a).click();await preview.getByText('East harbor preview sample.',{exact:true}).first().waitFor();
    const east=await preview.innerText();
    await queue(b).click();await preview.getByText('West harbor preview sample.',{exact:true}).first().waitFor();
    const west=await preview.innerText();await shot('preview-west');
    await queue(b).click();await preview.waitFor({state:'hidden'});
    row.actual={east,west,closed:!(await preview.isVisible()),http:await bytes(await stored(b))};
    assert.match(east,/East harbor/);
    assert.doesNotMatch(west,/East harbor/);
    assert.match(west,/West harbor/);
    assert.equal(row.actual.closed,true);
    assert.equal(row.actual.http,'West harbor preview sample.');
  });
  await goal('cockpit-upload-queue-clear-keeps-completed-files',doc+':183-189,267-282','Clearing completed upload notices leaves the uploaded file and bytes intact',async row=>{
    await start();const name='clear-my-notice.txt',body='Clearing the notice does not delete this file.';
    await choose(fixture(name,body));await readyFile(name);
    const before=await stored(name);
    await id('kn-up-clear').click();await queue(name).waitFor({state:'hidden'});
    const after=await stored(name);
    row.actual={before:before?.id,after:after?.id,text:await bytes(after),queueCount:await id('kn-up-show').count()};await shot('queue-cleared');
    assert.equal(after.id,before.id);
    assert.equal(row.actual.text,body);
    assert.equal(row.actual.queueCount,0);
  });
  await goal('cockpit-upload-queue-same-batch-dedup-control',doc+':131-181,317-339','A duplicate in the same upload selection does not add a second stored record, and a different file still uploads',async row=>{
    await start();const a='batch-original.txt',b='batch-identical.txt',c='batch-different.txt';
    await choose(fixture(a,'Identical batch selection.'),fixture(b,'Identical batch selection.'),fixture(c,'Distinct batch selection.'));
    await readyFile(a);await readyFile(c);await queue(b).waitFor();
    const found=(await inventory()).map(x=>x.filename);
    row.actual={present:[a,b,c].filter(x=>found.includes(x)),distinct:await bytes(await stored(c)),notice:await queue(b).locator('xpath=ancestor::li').innerText()};await shot('batch-duplicate');
    assert.deepEqual(row.actual.present,[a,c]);
    assert.equal(row.actual.distinct,'Distinct batch selection.');
    assert.match(row.actual.notice,/already|duplicate/i);
  });
  await goal('cockpit-upload-queue-existing-duplicate-opens-original',doc+':131-181,320-336','The duplicate upload notice opens the original stored record instead of creating a second file',async row=>{
    await start();const a='read-existing.txt',b='copy-of-existing.txt',body='Open this originally stored copy.';
    await choose(fixture(a,body));await readyFile(a);
    const original=await stored(a);
    await start();
    await page.getByText(a,{exact:true}).first().waitFor();
    await choose(fixture(b,body));await queue(b).waitFor();
    await page.getByRole('button',{name:'Open existing file',exact:true}).click();
    await page.waitForURL(u=>u.pathname.endsWith('/files/'+original.id));
    const heading=page.getByRole('heading',{name:a,exact:true}).first();
    await heading.waitFor();await shot('existing-opened');
    row.actual={original:original.id,heading:await heading.innerText(),copy:!!(await stored(b)),body:await bytes(original)};
    assert.equal(row.actual.heading,a);
    assert.equal(row.actual.copy,false);
    assert.equal(row.actual.body,body);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
