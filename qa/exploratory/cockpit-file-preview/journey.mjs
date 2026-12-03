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
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic branding audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US'});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const article=page.getByTestId('docs-article').first();
  async function navigate(path) {
    const response=await page.goto(base+prefix+path);
    if(response) await browserResponse(response);
  }
  const actor=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const keyFor=async id=>(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:id,name:'Synthetic file QA'},session,201)).plaintext_key;
  const author=await keyFor(actor.id);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'file-reader@example.test',display_name:'Synthetic reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  const reader=await keyFor(member.id);
  const original=Buffer.from('Synthetic original aus Zürich · 東京');
  const replacement=Buffer.from('Synthetic replacement aus Bern · 大阪');
  const saved=await ok('/v1/files/inline','POST',{filename:'synthetic-original.txt',content_type:'text/plain',content_base64:original.toString('base64')},{key:author},201);
  const route='/v1/files/'+saved.id;
  const revisions=async()=>(await ok(route+'/versions','GET',undefined,{key:reader})).items.map(v=>({version:v.version,current:v.current,restored_from:v.restored_from}));
  const bytes=async(path)=>{
    const response=await fetch(base+path,{headers:{authorization:'Bearer '+reader},signal:AbortSignal.timeout(15000)});
    report.http.push({at:now(),path,method:'GET',status:response.status,traceId:response.headers.get('x-trace-id')});
    assert.equal(response.status,200);
    return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  };
  const digest=b=>createHash('sha256').update(b).digest('hex');
  const guide='apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md';
  const ui='apps/cockpit/src/features/knowledge/files.tsx';
  const versionUi='apps/cockpit/src/features/knowledge/shell.tsx';
  const tab=page.getByTestId('kn-tab-versions');
  const sheet=page.getByTestId('kn-version-sheet');
  const restore=page.getByTestId('kn-version-restore');
  const shot=name=>page.screenshot({path:out+'/'+name+'.png'});
  async function filePage(id,filename){
    await navigate('/files/'+id);
    await page.getByRole('heading',{name:filename,exact:true}).waitFor();
  }
  async function choose(name,buffer){
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByTestId('kn-files-replace').click()]);
    await chooser.setFiles({name,mimeType:'text/plain',buffer});
  }
  async function seed(filename,content_type,buffer){
    return ok('/v1/files/inline','POST',{filename,content_type,content_base64:buffer.toString('base64')},{key:author},201);
  }
  await goal('cockpit-file-versions-tab-appears-only-after-replacement',
    guide+':91-103; '+ui+':817-837',
    'The Versions tab is absent for the first upload and appears after a replacement creates history.',async row=>{
    await filePage(saved.id,'synthetic-original.txt');
    const before=await revisions();
    const hidden=!(await tab.isVisible());
    await choose('synthetic-replacement.txt',replacement);
    const [reply]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/replace')&&r.request().method()==='POST'),
      page.getByTestId('kn-files-replace-confirm').click(),
    ]);
    await browserResponse(reply);
    await tab.waitFor();
    const after=await revisions();
    row.actual={hidden,visible:await tab.isVisible(),before,after,status:reply.status()};
    await shot('versions-after-replacement');
    assert.equal(reply.status(),200);
    assert.equal(hidden,true);
    assert.equal(row.actual.visible,true);
    assert.deepEqual(before.map(x=>x.version),[1]);
    assert.deepEqual(after.map(x=>x.version),[2,1]);
  });
  await goal('cockpit-file-current-revision-sheet-does-not-offer-restore',
    guide+':99-106; '+versionUi+':649-660,692-705',
    'The current revision is labeled current and offers no restore action, unlike the older revision.',async row=>{
    await filePage(saved.id,'synthetic-replacement.txt');
    await tab.click();
    await page.getByTestId('kn-version-2').click();
    await sheet.waitFor();
    const current=await sheet.getByRole('heading',{name:/Version 2.*Current/}).isVisible();
    const restoreCurrent=await restore.isVisible();
    await shot('current-revision-no-restore');
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    await page.getByTestId('kn-version-1').click();
    await restore.waitFor();
    row.actual={current,restoreCurrent,restoreOlder:await restore.isVisible(),versions:await revisions()};
    assert.equal(current,true);
    assert.equal(restoreCurrent,false);
    assert.equal(row.actual.restoreOlder,true);
    assert.deepEqual(row.actual.versions.map(x=>[x.version,x.current]),[[2,true],[1,false]]);
  });
  await goal('cockpit-file-version-diff-shows-added-and-removed-lines',
    versionUi+':592-605,661-691',
    'The version comparison shows the original line as removed and the replacement line as added.',async row=>{
    await filePage(saved.id,'synthetic-replacement.txt');
    await tab.click();
    await page.getByTestId('kn-version-2').click();
    await sheet.waitFor();
    const removed=sheet.locator('p.bg-destructive\\/10');
    const added=sheet.locator('p.bg-success\\/10');
    await removed.first().waitFor();
    await added.first().waitFor();
    row.actual={removed:await removed.allTextContents(),added:await added.allTextContents(),
      former:await bytes(route+'/versions/1/content'),current:await bytes(route+'/content')};
    await shot('revision-line-diff');
    assert.deepEqual(row.actual.removed,[original.toString()]);
    assert.deepEqual(row.actual.added,[replacement.toString()]);
    assert.equal(row.actual.former,digest(original));
    assert.equal(row.actual.current,digest(replacement));
  });
  await goal('cockpit-file-cancel-replacement-keeps-content-and-history',
    guide+':91-97; '+ui+':882-903',
    'Canceling a selected replacement leaves the current file bytes and revision list untouched.',async row=>{
    await filePage(saved.id,'synthetic-replacement.txt');
    const before=await revisions();
    const posts=[];
    const capture=req=>{if(req.method()==='POST'&&new URL(req.url()).pathname.endsWith(route+'/replace'))posts.push(req.method());};
    page.on('request',capture);
    try {
      await choose('qa-uncommitted.txt',Buffer.from('Synthetic content not to save.'));
      await page.getByTestId('kn-files-replace-confirm').waitFor();
      await page.getByTestId('common-cancel').click();
      await page.getByTestId('kn-files-replace-confirm').waitFor({state:'hidden'});
      row.actual={before,after:await revisions(),posts,current:await bytes(route+'/content')};
      await shot('replacement-cancelled');
      assert.deepEqual(posts,[]);
      assert.deepEqual(row.actual.after,before);
      assert.equal(row.actual.current,digest(replacement));
    } finally { page.off('request',capture); }
  });
  await goal('cockpit-file-csv-preview-summarizes-truncated-rows',
    ui+':593-636',
    'A CSV preview uses its header, shows the first 20 data rows and reports the full 25-row count.',async row=>{
    const filename='qa-preview-limit.csv';
    const data=Buffer.from('label,quantity\n'+Array.from({length:25},(_,i)=>'Series '+(i+1)+','+(i+1)).join('\n')+'\n');
    const item=await seed(filename,'text/csv',data);
    await filePage(item.id,filename);
    const table=page.getByRole('table').first();
    await table.getByRole('columnheader',{name:'label',exact:true}).waitFor();
    const summary=page.getByText('First 20 of 25 rows',{exact:true});
    row.actual={rows:await table.locator('tbody tr').count(),summary:await summary.isVisible(),
      hiddenLast:!(await table.getByText('Series 25',{exact:true}).isVisible()),sha:await bytes('/v1/files/'+item.id+'/content')};
    await shot('csv-preview-row-count');
    assert.deepEqual(row.actual,{rows:20,summary:true,hiddenLast:true,sha:digest(data)});
  });
  await goal('cockpit-file-image-preview-exposes-filename-and-rendered-image',
    ui+':558-568',
    'The image preview renders the saved image and uses its filename as the alternative text.',async row=>{
    const filename='qa-preview-dot.png';
    const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+GJTEAAAAASUVORK5CYII=','base64');
    const item=await seed(filename,'image/png',data);
    await filePage(item.id,filename);
    const image=page.getByRole('img',{name:filename,exact:true});
    await image.waitFor();
    await image.evaluate(e=>e.decode());
    row.actual={alt:await image.getAttribute('alt'),size:await image.evaluate(e=>[e.naturalWidth,e.naturalHeight]),
      sha:await bytes('/v1/files/'+item.id+'/content')};
    await shot('file-image-preview');
    assert.deepEqual(row.actual,{alt:filename,size:[1,1],sha:digest(data)});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===6&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
