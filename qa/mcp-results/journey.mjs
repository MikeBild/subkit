import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={started:new Date().toISOString(),release:process.env.QA_RELEASE_TAG,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes,wire:[],provider:[]};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  (report.http ??= []).push({method,path:path.split('?')[0].replace(/[a-f0-9-]{36}/g,':id'),status:response.status,code:data?.code});
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic shipment reconciliation', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
})).data;
async function account(name, role) {
  const user = (await api('/v1/identity/users', boot.api_key, 'POST', {
    email: name + '@example.test', display_name: name, role, invite: {},
  }, 201)).data;
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const key = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user.id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).data.plaintext_key;
  return {id: user.id, key, role};
}
const operator=await account('qa-shipment-clerk','member');
const verifier=await account('qa-execution-reviewer','member');
const approver=await account('qa-result-admin','admin');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
async function signIn(context, actor) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  async function login() {
    await page.goto(base.href);
    await test(page, 'auth-provider-api-key').click();
    const key = page.locator('input[name=api_key]').filter({visible:true}).first();
    await key.fill(actor.key);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method()==='POST' &&
        new URL(response.url()).pathname==='/v1/identity/login/start'),
      key.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let response = await login();
  if (response.status()===429) {
    const retryAfter = Number(response.headers()['retry-after']);
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
    assert.ok(seconds<=120,'login cooldown exceeds the bounded run budget');
    report.loginCooldowns ??= [];
    report.loginCooldowns.push({http:429,seconds});
    await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));
    response = await login();
  }
  assert.equal(response.status(),302,'browser login response');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = test(page,'setup-skip');
  const nav = test(page,'nav-workflows');
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  const session = await page.evaluate(async id => {
    const data = await (await fetch('/v1/cockpit/bootstrap')).json();
    return {match: data.principal?.id === id, permissions: (data.permissions ?? []).filter(p => /^task(?:_run)?:/.test(p)).sort()};
  }, actor.id);
  assert.equal(session.match, true, 'browser account must match provisioned actor');
  report.roles ??= {};
  report.roles[actor.id] = session.permissions;

  return page;
}
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true}),
]});
class Client {
  constructor(persona, key) { this.persona = persona; this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const response = await fetch(base.origin + '/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
        ...(this.protocol ? { 'MCP-Protocol-Version': this.protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(25000),
    });
    this.session ||= response.headers.get('mcp-session-id');
    const log = { persona: this.persona, method, http: response.status, id, tool: params?.name, arguments: params?.arguments };
    report.wire.push(log);
    assert.equal(response.status, notification ? 202 : 200);
    if (notification) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop();
          for (const message of messages) {
            const rows = message.split(/\r?\n/).filter(row => row.startsWith('data:'));
            if (!rows.length) continue;
            const candidate = JSON.parse(rows.map(row => row.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await response.json();
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    if (method === 'tools/call') log.response = envelope.result;
    return envelope.result;
  }
  async initialize() {
    if (!this.protocol) {
      const initial = await this.rpc('initialize', {
        protocolVersion: '2025-03-26', capabilities: {},
        clientInfo: {name:'subkit-qa-mcp-results',version:'1.0.0'},
      });
      this.protocol=initial.protocolVersion;
      await this.rpc('notifications/initialized', undefined, true);
    }
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    report.protocol=this.protocol;
    report.tools ??= {};
    report.tools[this.persona]=tools.filter(t=>/^(wf_qa-|run_workflow|get_raw_result|list_attachments|preview_attachment|inspect_execution_step)/.test(t.name)).map(({name,inputSchema,description})=>({name,inputSchema,description}));
  }
  async call(name, args) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', {name, arguments: args});
    if (result.structuredContent) return result.structuredContent;
    const text=result.content.find(item=>item.type==='text')?.text;
    try { return JSON.parse(text); } catch { return {text,isError:result.isError}; }
  }
  async close() {
    if (!this.session) return;
    const response=await fetch(base.origin+'/mcp',{method:'DELETE',headers:{Authorization:'Bearer '+this.key,
      'Mcp-Session-Id':this.session,'MCP-Protocol-Version':this.protocol},signal:AbortSignal.timeout(5000)});
    report.wire.push({persona:this.persona,method:'DELETE',http:response.status});
  }
}

const marker = {reference:'SH-QA-0731',variance_cents:14725,currency:'EUR',status:'short-delivered'};
const shipments=Array.from({length:1400},(_,i)=>({reference:'SH-QA-'+String(i).padStart(4,'0'),
  variance_cents:0,currency:'EUR',status:'matched',warehouse:'North distribution warehouse'}));
shipments[731]={...shipments[731],...marker};
const documents={
  '/receipt-final':{filename:'shipment-receipt-final.csv',content:'reference,variance_cents,currency\nSH-QA-0731,14725,EUR\n'},
  '/receipt-draft':{filename:'shipment-receipt-draft.csv',content:'reference,variance_cents,currency\nSH-QA-0731,12475,EUR\n'},
};
const sha=value=>createHash('sha256').update(value).digest('hex');
const server=createServer((req,res)=>{
  const route=req.url;
  const document=documents[route];
  if (req.method!=='GET' || (route!=='/manifest'&&!document)) {res.writeHead(404).end();return;}
  const content=document?.content??JSON.stringify({shipments});
  report.provider.push({route,method:req.method,status:200,sha256:sha(content),bytes:Buffer.byteLength(content)});
  res.writeHead(200,document?{'content-type':'text/csv','content-disposition':'attachment; filename="'+document.filename+'"'}:
    {'content-type':'application/json'}).end(content);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const client=new Client('shipment-clerk',operator.key);
const second=new Client('execution-reviewer',verifier.key);
let page;
const get=async(path,key=approver.key)=>(await api(path,key)).data;
async function activate(definition){
  const draft=(await api('/v1/workflows/drafts',approver.key,'POST',{definition},201)).data;
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await get(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const answer=await page.evaluate(async({path,version,digest})=>{
    const {csrf_token}=await (await fetch('/v1/cockpit/bootstrap')).json();
    const r=await fetch(path+'/activate-draft',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf_token},
      body:JSON.stringify({workflow_version_id:version,expected_current_version_id:null,execution_environment:'dev',expected_manifest_digest:digest})});
    return {status:r.status,code:(await r.json()).code};
  },{path,version:draft.version_id,digest:preview.digest});
  assert.equal(answer.status,200,answer.code);
  return draft.workflow_id;
}
const findKey=(root,key)=> {
  if (!root||typeof root!=='object')return undefined;
  if (Object.hasOwn(root,key))return root[key];
  for(const child of Object.values(root)){
    const result=findKey(child,key);
    if(result!==undefined)return result;
  }
};
async function run(workflow, slug, caller) {
  const key=caller===client?operator.key:verifier.key;
  const {data:result}=await api('/v1/executions',key,'POST',{source:'saved',workflow_id:workflow,input:{}},200);
  const id=findKey(result,'execution_id');
  const http= id ? await get('/v1/executions/'+id,approver.key) : null;
  assert.ok(id,JSON.stringify(result).slice(0,800));
  assert.equal(http.workflow_id,workflow);
  assert.equal(http.status,'succeeded',JSON.stringify({id,error:result.error??null,steps:result.steps?.map(x=>x.error)}).slice(0,750));
  assert.equal(http.caller.principal_id,caller===client?operator.id:verifier.id);
  return {id,result,http};
}
async function measure(id,expected,work){
  const row={id,expected,status:'inconclusive'};
  outcomes.push(row);
  try {await work(row);if(row.status==='inconclusive')row.status='passed';}
  catch(error){row.error=String(error.message).replaceAll(base.origin,'[loopback]').slice(0,1000);process.exitCode=1;}
  save();
}
try {
  const context=await browser.newContext({locale:'en-US',viewport:{width:1440,height:960}});
  await context.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  page=await signIn(context,approver);
  await api('/v1/settings/egress.mode',boot.api_key,'PUT',{value:'permissive'});
  const settings=await get('/v1/settings',boot.api_key);
  for(let i=0;i<45;i++){
    const applied=readFileSync('engine.private.log','utf8').split('\n').some(line=>{
      try{const event=JSON.parse(line);return event.action==='revision.applied'&&event.revision===settings.active_revision;}
      catch{return false;}
    });
    if(applied){report.fixture_revision=settings.active_revision;break;}
    await pause(250);
  }
  assert.ok(report.fixture_revision,'Local fixture policy was not applied');
  assert.equal((await get('/v1/settings/egress.mode',boot.api_key)).value,'permissive');
  const con=(await api('/v1/connectors',approver.key,'POST',{name:'Owned shipment source',slug:'qa-shipment-source',driver:'http',
    environment:'dev',base_url:'http://127.0.0.1:'+server.address().port,auth_type:'none'},201)).data;
  function definition(name,slug,path){
    return {name,slug,tool_effect:'read',input_schema:{type:'object',properties:{}},
      steps:[{id:'read',kind:'request',method:'GET',path,connector_id:con.id}],output_transform:'$scope.read.data'};
  }
  await client.initialize();
  await second.initialize();
  if(process.env.QA_MCP_RESULTS_CASE!=='receipt') await measure('mcp-clerk-recover-middle-shipment-variance-by-path-and-page','Recover the exact short-delivery reference and amount outside the initial preview via the documented raw result paging.',async row=>{
    const slug='qa-shipment-manifest';
    const workflow=await activate(definition('Shipment variance manifest',slug,'/manifest'));
    await client.initialize();
    const execution=await run(workflow,slug,client);
    row.execution=execution.id;
    const steps=await get('/v1/executions/'+execution.id+'/steps',approver.key);
    row.http_steps=steps.items.map(x=>({step:x.step_key,status:x.status,result_sha256:x.result_sha256,offloaded:Boolean(x.result_storage_uri)}));
    assert.ok(row.http_steps.some(x=>x.status==='succeeded'));
    await page.goto(base.origin+'/cockpit/runs/'+execution.id);
    await test(page,'run-detail-steps').waitFor();
    await shot(page,'manifest-run');
    row.reference=marker;
    const short=await client.call('inspect_execution_step',{execution_id:execution.id,step_key:'read'});
    row.initial_sample_has_target=JSON.stringify(short).includes(marker.reference);
    const stored=await client.call('inspect_execution_step',{execution_id:execution.id,step_key:'read',include_full_payload:true});
    const rawRef=data=>findKey(data,'output_raw_ref')??findKey(data,'_raw_ref')??findKey(data,'raw_ref') ??
      JSON.stringify(data).match(/raw_[a-f0-9]{8,}/)?.[0];
    let ref=rawRef(stored);
    if(!ref){
      const invoked=await client.call('run_workflow',{workflow:slug,input:{}});
      row.mcp_run_execution=findKey(invoked,'execution_id');
      row.mcp_run_summary={status:findKey(invoked,'status'),error:findKey(invoked,'error_code')};
      ref=rawRef(invoked);
      if(row.mcp_run_execution){
        const persisted=await get('/v1/executions/'+row.mcp_run_execution,approver.key);
        assert.equal(persisted.workflow_id,workflow);
        assert.equal(persisted.status,'succeeded');
      }
    }
    row.initial_preview=short;
    row.raw_ref=ref;
    assert.ok(ref,'The completed large MCP workflow returned no raw reference');
    const initial=await client.call('get_raw_result',{ref});
    row.shape=initial;
    const fields=findKey(initial,'fields')??[];
    const path=fields.find(f=>f.path.at(-1)==='shipments')?.path??['shipments'];
    row.selected_path=path;
    row.pages=[];
    if (!fields.some(f=>f.path.at(-1)==='shipments')){
      const candidatePaths=[['shipments'],['full_payload','shipments'],['full_payload','data','shipments'],
        ['full_payload','data','body','shipments'],['output','shipments'],['data','shipments']];
      for(const candidate of candidatePaths){
        const probe=await client.call('get_raw_result',{ref,path:candidate,offset:0,limit:1});
        if(Array.isArray(findKey(probe,'raw'))){row.selected_path=candidate;break;}
      }
    }
    let offset=0, found;
    for(let index=0;index<50;index++){
      const data=await client.call('get_raw_result',{ref,path:row.selected_path,offset,limit:40});
      const chunk=findKey(data,'raw');
      assert.ok(Array.isArray(chunk),JSON.stringify(data).slice(0,900));
      const next=findKey(data,'next_offset');
      row.pages.push({offset,count:chunk.length,next_offset:next});
      const match=chunk.find(x=>x.status==='short-delivered');
      if(match){found=match;row.found_offset=offset;break;}
      if(next===null)break;
      assert.ok(Number.isInteger(next)&&next>offset);
      offset=next;
    }
    row.found=found;
    assert.equal(row.initial_sample_has_target,false);
    assert.ok(row.found_offset>0);
    assert.deepEqual(found,shipments[731]);

  });

  if(process.env.QA_MCP_RESULTS_CASE!=='raw') await measure('mcp-reviewer-find-produced-receipt-of-exact-run','Identify the produced final CSV by the exact run among similar outputs and preview its original text over MCP.',async row=>{
    row.runs=[];
    for(const suffix of ['draft','final']){
      const slug='qa-receipt-'+suffix;
      const wf=await activate(definition('Shipment receipt '+suffix,slug,'/receipt-'+suffix));
      await second.initialize();
      const execution=await run(wf,slug,second);
      const identifier=findKey(execution.result,'$file');
      assert.ok(identifier,'MCP run output did not contain its produced-file reference');
      const dl=await fetch(base.origin+'/v1/files/'+identifier+'/content',{headers:{Authorization:'Bearer '+approver.key}});
      const actual=await dl.text();
      const links=await get('/v1/files/'+identifier+'/usage',approver.key);
      const step=await second.call('inspect_execution_step',{execution_id:execution.id,step_key:'read'});
      const expected=documents['/receipt-'+suffix];
      const entry={suffix,execution:execution.id,file:identifier,name:findKey(execution.result,'filename'),http:{status:dl.status,
        sha256:sha(actual),content:actual,links},mcp_step:{execution_id:findKey(step,'execution_id'),file:findKey(step,'$file')},expected:{...expected,sha256:sha(expected.content)}};
      row.runs.push(entry);
      assert.equal(dl.status,200);
      assert.equal(actual,expected.content);
      assert.equal(entry.name,expected.filename);
      assert.ok(links.other_links.some(link=>link.resource_type==='workflow_run'&&link.id===execution.id));
      assert.equal(entry.mcp_step.execution_id,execution.id);
      assert.equal(entry.mcp_step.file,identifier);
    }
    const [decoy,target]=row.runs;
    assert.notEqual(decoy.file,target.file);
    await page.goto(base.origin+'/cockpit/runs/'+target.execution);
    await test(page,'run-detail-steps').waitFor();
    await shot(page,'receipt-run');
    row.attachment_listing=await second.call('list_attachments',{});
    const attachments=findKey(row.attachment_listing,'attachments');
    assert.ok(Array.isArray(attachments),JSON.stringify(row.attachment_listing).slice(0,800));
    const matched=attachments.find(x=>x.file_id===target.file);
    if(!matched){
      const check=new Client('receipt-review-reopened',verifier.key);
      await check.initialize();
      try{
        row.reopened_attachment_listing=await check.call('list_attachments',{});
        assert.deepEqual(findKey(row.reopened_attachment_listing,'attachments'),attachments);
      }finally{await check.close();}
      row.preview_using_returned_file_identifier=await second.call('preview_attachment',{slug:target.file,max_chars:500});
      row.status='failed';
      throw Error('Produced file confirmed via independent HTTP is absent from MCP list_attachments');
    }
    row.preview=await second.call('preview_attachment',{slug:matched.slug,max_chars:500});
    assert.equal(findKey(row.preview,'content'),target.expected.content);
  });
} catch(error) {
  report.blocker=String(error.message).replaceAll(base.origin,'[loopback]').slice(0,1200);
  process.exitCode=1;
} finally {
  await Promise.allSettled([client.close(),second.close()]);
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await browser.close();
  report.finished=new Date().toISOString();
  save();
}
