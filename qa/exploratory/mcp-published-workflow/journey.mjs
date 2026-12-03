import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,SUBKIT_API_KEY:key,QA_RUNTIME:runtime,QA_RELEASE_TAG:release}=process.env;
const evidence=runtime+'/evidence';
const wire=[];
const report={release,goal:'mcp-connected-client-follows-approved-workflow-revision',observations:[],wire};
let stage='initialize',browser;
class Client {
  constructor(persona, key) { this.persona = persona; this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const response = await fetch(base + '/mcp', {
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
    wire.push(log);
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
    const initial = await this.rpc('initialize', {
      protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'subkit-qa-published-workflow', version: '1.0.0' },
    });
    this.protocol = initial.protocolVersion;
    await this.rpc('notifications/initialized', undefined, true);
    return initial;
  }
  async refresh() {
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    return tools;
  }
  async call(name, args) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', { name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    if (result.structuredContent) return result.structuredContent;
    const text = result.content.find(item => item.type === 'text').text;
    return JSON.parse(text);
  }
}

async function http(path,{method='GET',body,status=200,page,csrf}={}){
  const options={method,headers:{...(page?{'x-subkit-csrf':csrf??''}:{authorization:'Bearer '+key}),
    ...(body!==undefined&&{'content-type':'application/json'})},...(body!==undefined&&{body:JSON.stringify(body)})};
  const result=page?await page.evaluate(async({path,options})=>{
    const r=await fetch(path,options);
    return {status:r.status,data:await r.json().catch(()=>null)};
  },{path,options}):await fetch(base+path,{...options,signal:AbortSignal.timeout(15000)})
    .then(async r=>({status:r.status,data:await r.json().catch(()=>null)}));
  assert.equal(result.status,status,method+' '+path+' '+(result.data?.code??''));
  return result.data;
}
async function login(){
  const page=await browser.newPage({locale:'en-US'});
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const {csrf_token:csrf}=await http('/v1/cockpit/bootstrap',{page});
  assert.ok(csrf);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:4000}).then(()=>true,()=>false))await skip.click();
  return {page,csrf};
}
const note=(data)=>report.observations.push({stage,...data});
const slug='qa-handoff-format';
const name='Synthetic shift handoff format';
const toolName='wf_qa_handoff_format';
const v1={name,slug,description:'Format the Amber shift handoff.',
  input_schema:{type:'object',properties:{},additionalProperties:false},
  steps:[{id:'format',kind:'transform',language:'javascript',
    expression:"return { result_markdown: 'Amber handoff ready' };"}]};
const v2={...v1,description:'Format the Cobalt shift handoff with a queue label.',
  input_schema:{type:'object',properties:{queue_label:{type:'string'}},additionalProperties:false},
  steps:[{...v1.steps[0],expression:"return { result_markdown: input.input.queue_label + ' handoff ready' };"}]};
const selected=tools=>tools.filter(tool=>tool.name.startsWith('wf_')&&tool.name.replaceAll('-','_')===toolName);
const shape=tool=>tool&&({name:tool.name,description:tool.description,inputSchema:tool.inputSchema});
const screenshot=(page,file)=>page.screenshot({path:evidence+'/'+file,mask:[page.locator('input'),page.getByText(/qa\.example/i)]});

try{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const client=new Client('synthetic-operator',key);
  const initial=await client.initialize();
  assert.ok(client.session);
  const sessionId=client.session;
  const catalog=await client.refresh();
  assert.deepEqual(selected(catalog),[]);
  note({server:initial.serverInfo,protocol:initial.protocolVersion,toolNames:catalog.map(t=>t.name)});
  const identity=await client.call('whoami',{});
  note({identity});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  const editor=await login();
  stage='new-draft-and-approval';
  const draft=await http('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:v1}});
  const path='/v1/workflows/'+draft.workflow_id;
  const activate=async(version,previous)=>{
    const preview=await http(path+'/versions/'+version+'/authority-preview?environment=dev');
    await http(path+'/activate-draft',{...editor,method:'POST',body:{
      workflow_version_id:version,expected_current_version_id:previous,
      expected_manifest_digest:preview.digest,execution_environment:'dev',
    }});
    assert.equal((await http(path)).current_version_id,version);
    return preview.digest;
  };
  const pending=selected(await client.refresh()).map(shape);
  assert.deepEqual(pending,[]);
  const firstDigest=await activate(draft.version_id,null);
  stage='relist-approved-workflow-in-connected-client';
  let tools=await client.refresh();
  const afterApproval=selected(tools).map(shape);
  const find=await client.call('find_workflow',{query:name,limit:10});
  assert.ok(find.matches.some(row=>row.id===draft.workflow_id&&row.slug===slug));
  note({draft_tool_list:pending,approved_tool_list:afterApproval,workflowId:draft.workflow_id,
    versionId:draft.version_id,digest:firstDigest,find});
  const execute=async(version,expected,tool,input={})=>{
    const history='/v1/executions?workflow_id='+draft.workflow_id;
    const before=new Set((await http(history)).items.map(item=>item.id));
    const result=await client.call(tool?.name??'run_workflow',tool?input:{workflow:slug,input});
    assert.equal((result.output??result).result_markdown,expected);
    const newRuns=(await http(history)).items.filter(item=>!before.has(item.id));
    assert.equal(newRuns.length,1);
    const id=result.execution_id??newRuns[0].id;
    assert.equal(id,newRuns[0].id);
    const follow=await client.call('get_execution',{id});
    const read=await http('/v1/executions/'+id);
    note({tool:tool?.name??'run_workflow',result,execution:follow.execution,
      independent:{id:read.id,workflow_id:read.workflow_id,version_id:read.workflow_version_id,result:read.result_markdown}});
    assert.equal(follow.execution.id,id);
    assert.equal(follow.execution.workflow_id,draft.workflow_id);
    assert.equal(follow.execution.status,'succeeded');
    assert.equal(read.workflow_version_id,version);
    assert.equal(read.result_markdown,expected);
    return id;
  };
  stage='run-first-approved-version';
  const first=await execute(draft.version_id,'Amber handoff ready',selected(tools)[0]);
  tools=await client.refresh();
  const activeBeforeRevision=selected(tools).map(shape);
  note({activeBeforeRevision});
  stage='stage-revision-without-changing-active-tool';
  const revision=await http(path+'/draft',{method:'PUT',body:{definition:v2,
    expected_current_version_id:draft.version_id,expected_draft_version_id:null}});
  const staged=selected(await client.refresh()).map(shape);
  assert.deepEqual(staged,activeBeforeRevision);
  assert.equal((await http(path)).current_version_id,draft.version_id);
  note({staged,revisionVersionId:revision.version_id});
  await activate(revision.version_id,draft.version_id);
  stage='refresh-same-client-after-approved-revision';
  tools=await client.refresh();
  const updated=selected(tools).map(shape);
  const revisedDetail=await client.call('get_workflow',{id:draft.workflow_id});
  note({before:activeBeforeRevision,after:updated,revisedDetail,sessionReused:client.session===sessionId});
  assert.equal(client.session,sessionId);
  assert.equal(updated.length,1);
  assert.equal(updated[0].name,activeBeforeRevision[0]?.name);
  assert.notDeepEqual(updated,activeBeforeRevision);
  assert.match(JSON.stringify(updated[0]),/queue_label/);
  stage='run-approved-revision-with-same-tool-identity';
  const second=await execute(revision.version_id,'Cobalt handoff ready',selected(tools)[0],{queue_label:'Cobalt'});
  assert.notEqual(first,second);
  stage='reopen-both-executions-through-cockpit-history';
  const reader=await login();
  await reader.page.goto(base+'/cockpit/?runs=all');
  const links=reader.page.getByTestId('resource-runs').or(reader.page.getByTestId('workflow-history'));
  for(const id of [first,second])await links.locator('a[href$="/runs/'+id+'"]').first().waitFor({timeout:10000});
  await screenshot(reader.page,'cockpit-history.png');
  for(const [id,expected] of [[first,'Amber handoff ready'],[second,'Cobalt handoff ready']]){
    await reader.page.goto(base+'/cockpit/?runs=all');
    await links.locator('a[href$="/runs/'+id+'"]').first().click();
    await reader.page.waitForURL(url=>url.pathname.endsWith('/runs/'+id));
    await reader.page.getByText(expected,{exact:true}).first().waitFor({timeout:10000});
    await screenshot(reader.page,id===first?'cockpit-v1.png':'cockpit-v2.png');
    note({executionId:id,visibleResult:expected});
  }
  report.result='passed';
}catch(error){
  report.result='incomplete';
  report.interruption={stage,error:String(error.message).split('\n').slice(0,10).join('\n')};
  process.exitCode=1;
}finally{
  await browser?.close();
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
