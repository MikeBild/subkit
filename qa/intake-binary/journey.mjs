import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const { QA_BASE: base, QA_RUNTIME: runtime } = process.env;
const evidence = runtime + '/evidence';
const bootstrapToken=readFileSync('bootstrap-token','utf8');
assert.equal(new URL(base).hostname,'127.0.0.1');
const releaseTag = JSON.parse(readFileSync(evidence+'/release.json')).tag;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const result = {release:releaseTag, cases:[]};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
let admin, browser;

async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||''));
  return {status:res.status, json};
}

async function createUser(email, role) {
  const user = (await request('/v1/identity/users', {method:'POST',expected:201,body:{email,display_name:role,role,invite:{}}})).json;
  await request('/v1/identity/invites/redeem',{method:'POST',expected:200,key:null,body:{token:user.invite.plaintext_token}});
  return user;
}

async function issueKey(user,name,scopes) {
  return (await request('/v1/identity/api-keys',{method:'POST',expected:201,body:{
    owner_kind:'user',owner_id:user,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+45*60000).toISOString(),
  }})).json.plaintext_key;
}

async function cockpit(browser, key) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}

const intake='/v1/intake/items';
const persist=()=>writeFileSync(evidence+'/observations.json',JSON.stringify(result,null,2)+'\n');
const inventory=async(key,path)=> (await request(path,{expected:200,key})).json.items;
async function download(key,id) {
  const r=await fetch(base+'/v1/files/'+encodeURIComponent(id)+'/content',{
    headers:{authorization:'Bearer '+key},signal:AbortSignal.timeout(15000),
  });
  return r.ok?{http:r.status,sha256:sha256(Buffer.from(await r.arrayBuffer())),type:r.headers.get('content-type')}:
    {http:r.status,code:(await r.json().catch(()=>null))?.code??null};
}
const syntheticEmail=/@example\.test/;
const screenshot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key]'),page.getByText(syntheticEmail).filter({visible:true}),
]});
function fileBody(filename,content_type,title) {
  const bytes=readFileSync(filename);
  return {expected:{filename,content_type,size_bytes:bytes.length,sha256:sha256(bytes)},
    payload:{client_request_id:randomUUID(),captured_at:new Date().toISOString(),
      filename,content_type,content_base64:bytes.toString('base64'),...(title?{title}:{}),note:'Synthetic warehouse purchase'},
  };
}
async function openItem(page,item,expected,stage) {
  await page.goto(base+'/cockpit/intake/'+item.id);
  await page.getByRole('heading',{name:item.title,exact:true}).first().waitFor({timeout:12000});
  await page.getByText(expected.filename,{exact:true}).first().waitFor();
  const link=page.getByTestId('kn-inbox-open-file');
  await link.waitFor();
  const path=new URL(await link.getAttribute('href'),base).pathname;
  await screenshot(page,stage);
  const [response]=await Promise.all([
    page.context().waitForEvent('response',{predicate:r=>new URL(r.url()).pathname===path,timeout:10000}),
    link.click(),
  ]);
  const content=response.ok()?await response.body().catch(()=>null):null;
  return {http:response.status(),path,sha256:content?sha256(content):null,visible_title:item.title,visible_filename:expected.filename};
}
try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'curator@example.test',tenant_name:'Synthetic binary intake',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const worker=await createUser('worker@example.test','member');
  const reviewer=await createUser('reviewer@example.test','member');
  const submitter=await issueKey(worker.id,'Field worker');
  const reader=await issueKey(reviewer.id,'Receipt reviewer');
  const pdf=fileBody('cedar-A104.pdf','application/pdf');
  const camera=fileBody('camera-receipt.jpg','image/jpeg','Receiving desk photo');
  const count=async()=>({items:(await inventory(reader,intake)).length,files:(await inventory(reader,'/v1/files')).length});
  const retry={id:'recover-identical-offline-submission',status:'inconclusive'};
  result.cases.push(retry);
  retry.before=await count();
  // The test sender gives up its response body, before parsing or recording the server's acknowledgement.
  const dropped=await fetch(base+intake+'/file',{method:'POST',headers:{authorization:'Bearer '+submitter,'content-type':'application/json'},
    body:JSON.stringify(pdf.payload),signal:AbortSignal.timeout(20000)});
  retry.first_transport_status=dropped.status;
  await dropped.body?.cancel();
  assert.equal(dropped.status,201);
  const recorded=(await inventory(reader,intake)).filter((r)=>r.title===pdf.expected.filename);
  assert.equal(recorded.length,1);
  retry.after_first=await count();
  retry.replays=[];
  for(let attempt=0;attempt<2;attempt++){
    const r=await request(intake+'/file',{method:'POST',key:submitter,body:pdf.payload});
    retry.replays.push({http:r.status,code:r.json?.code??null,item_id:r.json?.id,attachment:r.json?.attachment});
  }
  retry.after_replays=await count();
  const another=await request(intake+'/file',{method:'POST',key:submitter,body:camera.payload,expected:201});
  retry.after_distinct=await count();
  retry.distinct_item=another.json.id;
  retry.status=retry.replays.every(r=>[200,201].includes(r.http)&&r.item_id===recorded[0].id)&&
    retry.after_first.items===retry.before.items+1&&retry.after_first.files===retry.before.files+1&&
    retry.after_replays.items===retry.after_first.items&&retry.after_replays.files===retry.after_first.files&&
    retry.after_distinct.items===retry.after_first.items+1&&retry.after_distinct.files===retry.after_first.files+1&&another.json.id!==recorded[0].id?'passed':'failed';
  if(retry.status==='failed')process.exitCode=1;
  persist();
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-proxy-server']});
  const page=await cockpit(browser,reader);
  const review={id:'retain-original-binary-through-receipt-review',status:'inconclusive',documents:[]};
  result.cases.push(review);
  for(const [file,id,label] of [[pdf,recorded[0].id,'pdf'],[camera,another.json.id,'camera']]){
    const doc={kind:label,expected:file.expected};
    review.documents.push(doc);
    const item=(await request(intake+'/'+id,{expected:200,key:reader})).json;
    doc.before={id,title:item.title,body:item.body,attachment:item.attachment,version:item.version};
    const {file_id,...metadata}=item.attachment;
    const {sha256:hash,...expectedMeta}=file.expected;
    assert.deepEqual(metadata,expectedMeta);
    assert.equal(item.title,file.payload.title??file.expected.filename);
    assert.ok(item.body.startsWith(file.expected.filename));
    assert.equal(item.body.split('\n').length,1);
    const readListed=async()=>{
      const listed=(await inventory(reader,'/v1/files')).find((r)=>r.filename===file.expected.filename);
      assert.ok(listed);
      return download(reader,listed.id);
    };
    doc.descriptor=await download(reader,file_id);
    doc.original=await readListed();
    assert.equal(doc.original.sha256,hash);
    try {
      doc.gui=await openItem(page,item,file.expected,label+'-review');
      if(doc.gui.http===200) assert.equal(doc.gui.sha256,hash);
      if(label==='pdf'){
        await page.getByRole('button',{name:'More actions',exact:true}).last().click();
        await page.getByTestId('kn-inbox-edit').click();
        const dialog=page.getByTestId('intake-edit-dialog');
        await dialog.getByLabel('Title',{exact:true}).fill('Reviewed Cedar receipt A-104');
        const [save]=await Promise.all([
          page.waitForResponse((r)=>r.request().method()==='PATCH'&&new URL(r.url()).pathname===intake+'/'+id),
          dialog.getByTestId('intake-edit-save').click(),
        ]);
        doc.edit_http=save.status();
        assert.equal(save.status(),200);
        const confirmed=(await request(intake+'/'+id,{expected:200,key:reader})).json;
        assert.equal(confirmed.title,'Reviewed Cedar receipt A-104');
        assert.equal(confirmed.original_snapshot.title,item.title);
        assert.deepEqual(confirmed.attachment,item.attachment);
        doc.after={title:confirmed.title,original_title:confirmed.original_snapshot.title,attachment:confirmed.attachment,readback:await readListed()};
        assert.equal(doc.after.readback.sha256,hash);
        await page.reload();
        await page.getByRole('heading',{name:confirmed.title,exact:true}).first().waitFor();
        await screenshot(page,'pdf-reviewed');
      }
    } catch(error) {
      doc.browser_diagnostic=String(error.message).replaceAll(base,'[loopback]').slice(0,800);
      process.exitCode=1;
    }
    persist();
  }
  review.status=review.documents.every(row=>!row.browser_diagnostic)&&review.documents[0].after?'verified_bytes_with_files_workaround':'inconclusive';
  if(review.documents.every(row=>row.gui?.http===200)&&review.status!=='inconclusive')review.status='passed';
} catch(error) {
  result.harness_diagnostic=String(error.message).replaceAll(base,'[loopback]').replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,1200);
  process.exitCode=1;
} finally {
  await browser?.close();
  persist();
}
