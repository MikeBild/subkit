import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Outbox QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, owner;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
async function activate(page, draft, key) {
  const path = '/v1/workflows/' + draft.workflow_id;
  const review = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200, {key});
  return page.evaluate(async ({ path, payload }) => {
    const { csrf_token } = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'x-subkit-csrf': csrf_token,
    }, body: JSON.stringify(payload) });
    return { status: response.status, code: (await response.json().catch(() => null))?.code };
  }, { path: path + '/activate-draft', payload: { workflow_version_id: draft.version_id,
    expected_current_version_id: null, expected_manifest_digest: review.digest, execution_environment: 'dev' } });
}

const entries = [
  { id: 'queue-item-one', email: 'first-requester@example.test', subject: 'Registration received' },
  { id: 'queue-item-two', email: 'second-requester@example.test', subject: 'Registration received' },
];
const journal=[];
let selected=0;
const server=createServer((request,response)=>{
  if(request.url!=='/next'||request.method!=='GET') {response.writeHead(404).end();return;}
  const entry=entries[selected];
  journal.push({method:request.method,path:request.url,entry});
  response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(entry));
});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function settle(id,key) {
  const path='/v1/executions/'+id;
  for(let i=0;i<65;i++) {
    const detail=await api(path,200,{key});
    if(['succeeded','failed','aborted'].includes(detail.status)) {
      return {detail,steps:(await api(path+'/steps',200,{key})).items};
    }
    await delay(350);
  }
  throw new Error('Execution did not settle');
}
try {
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  assert.equal((await api('/health',200)).version,PIN.version);
  const boot=await api('/v1/bootstrap/complete',200,{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP, admin_email:'outbox-operator@example.test',tenant_name:oldName,
    llm_provider:'mock',llm_api_key:'mock',
  }});
  secrets.push(boot.api_key);
  const key=await keyFor(boot.user_id,boot.api_key);
  await api('/v1/settings/egress.mode',200,{key,method:'PUT',body:{value:'permissive'}});
  await delay(1500);
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  owner=await signIn(key,boot.user_id);
  const fixedQueue={id:'next_mail',kind:'request',method:'GET',url:'http://127.0.0.1:'+server.address().port+'/next',max_retries:0};
  const sender='sender@example.test';
  const mime='From: '+sender+'\r\nTo: '+entries[0].email+'\r\nSubject: '+entries[0].subject+'\r\nContent-Type: text/plain\r\n\r\nWe received your registration.\r\n';
  const compose={id:'compose',kind:'transform',language:'javascript',expression:'return {raw:'+JSON.stringify(Buffer.from(mime).toString('base64url'))+'};'};
  const send={id:'send_email',kind:'request',method:'POST',url:'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    max_retries:0,outbox_delivery:{kind:'gmail_outbox',source_step_id:fixedQueue.id,recipient_field:'email',item_id_field:'id',
      from:sender,content_type:'text/plain',max_body_bytes:1024,max_per_day:2},body:{raw:'${scope.compose.data.raw}'}};
  async function draft(name,steps,privacy) {
    return api('/v1/workflows/drafts',201,{key,method:'POST',body:{definition:{
      name,slug:name.toLowerCase().replaceAll(' ','-'),execution_privacy:privacy,steps,
    }}});
  }
  async function run(draft,keyName,authority) {
    const started=await api('/v1/executions',200,{key,method:'POST',body:{
      source:'saved',workflow_id:draft.workflow_id,input:{},idempotency_key:keyName, ...(authority && {execution_authority_id:authority}),
    }});
    return settle(started.execution_id,key);
  }
  stage='independent queue control reads first entry with no Gmail step';
  const control=await draft('Queue read control',[fixedQueue,compose]);
  results.controlActivation=await activate(owner,control,key);
  assert.equal(results.controlActivation.status,200);
  results.control=await run(control,'private-queue-control');
  assert.equal(results.control.detail.status,'succeeded');
  const controlRead=results.control.steps.find(step=>step.step_key==='next_mail');
  const controlCompose=results.control.steps.find(step=>step.step_key==='compose');
  assert.deepEqual(controlRead.output_preview,entries[0]);
  const decoded=Buffer.from(controlCompose.output_preview.raw,'base64url').toString('utf8');
  assert.equal(decoded,mime);
  results.controlMime=decoded;
  assert.deepEqual(journal.map(row=>row.entry),[entries[0]]);
  stage='review fixed queue and Gmail outbox boundary';
  const outbox=await draft('Reviewed registration outbox',[fixedQueue,compose,send],'sensitive');
  const path='/v1/workflows/'+outbox.workflow_id;
  const preview=await api(path+'/versions/'+outbox.version_id+'/authority-preview?environment=dev',200,{key});
  results.review={workflow:outbox.workflow_id,version:outbox.version_id,eligible:preview.eligible_for_repeated_runs,
    issues:preview.manifest?.issues,effects:preview.manifest?.effects?.map(({step_id,method,outbox_delivery})=>({step_id,method,outbox_delivery}))};
  await owner.goto(base+'/cockpit/workflows/'+outbox.workflow_id);
  await owner.getByText('Reviewed registration outbox',{exact:true}).first().waitFor();
  await owner.screenshot({path:output+'/outbox-reviewed.png'});
  stage='run stale reviewed MIME against second queue item';
  const grant=await owner.evaluate(async ({path,body})=>{
    const {csrf_token}=await (await fetch('/v1/cockpit/bootstrap')).json();
    const response=await fetch(path,{method:'POST',headers:{'x-subkit-csrf':csrf_token,'content-type':'application/json'},body:JSON.stringify(body)});
    return {http:response.status,data:await response.json()};
  },{path:path+'/execution-authorities',body:{
    workflow_version_id:outbox.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
    valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:2,
    activation:{expected_current_version_id:null},
  }});
  results.activation={http:grant.http,id:grant.data.id,code:grant.data.code,message:grant.data.message};
  assert.equal(grant.http,201);
  selected=1;
  const rejected=await run(outbox,'private-queue-mismatch',grant.data.id);
  results.outbox={id:rejected.detail.id,status:rejected.detail.status,
    steps:rejected.steps.map(({id,step_key,status,retry_count,error})=>({id,step_key,status,retry_count,error}))};
  results.queue=journal;
  results.mime={from:sender,to:entries[0].email,subject:entries[0].subject,content_type:'text/plain'};
  results.receipts=await api(path+'/transactional-mail-receipts?limit=20&offset=0',200,{key});
  assert.deepEqual(journal.map(row=>row.entry),entries);
  assert.equal(results.outbox.status,'failed');
  assert.deepEqual(results.outbox.steps.map(step=>[step.step_key,step.status,step.retry_count]),[
    ['next_mail','succeeded',0],['compose','succeeded',0],['send_email','failed',0],
  ]);
  assert.equal(results.outbox.steps[2].error?.code,'execution_authority_changed');
  assert.equal((results.receipts.items??results.receipts).length,0);
  results.status='passed';
  await owner.goto(base+'/cockpit/runs/'+results.outbox.id);
  await owner.getByText(/sensitive execution failed/i).first().waitFor({timeout:6000}).catch(()=>{});
  await owner.screenshot({path:output+'/outbox-run.png'});
} catch(error) {
  results.status='incomplete';
  const safe=secrets.filter(Boolean).reduce((message,secret)=>message.replaceAll(secret,'[redacted]'),String(error.message));
  results.diagnostic={stage,summary:safe.split('\n')[0],location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  if(owner) await owner.screenshot({path:output+'/incomplete.png',mask:[owner.locator('input[name=api_key]')]}).catch(()=>{});
  process.exitCode=1;
} finally {
  results.queue=journal;
  await browser?.close();
  server.close();
  writeFileSync(output+'/observations.json',JSON.stringify(results,null,2)+'\n');
}
