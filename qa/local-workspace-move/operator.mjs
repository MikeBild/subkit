import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const {QA_LOCAL_SOURCE:base, QA_LOCAL_LAUNCH_SECRET:launch, QA_WORKSPACE_MOVE_OUTPUT:out}=process.env;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && launch && out);
const marker=randomUUID();
const result='Local supplier dispatch confirmed '+marker;
const journal=[];
const cases=[];
let acceptsTools=false;
const model='qa-local-dispatch';
const fixture=createServer(async (req,res)=>{
  const json=(data,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data));};
  if(req.method==='GET' && req.url==='/v1/models'){
    journal.push({event:'models'});return json({data:[{id:model}]});
  }
  if(req.method!=='POST' || req.url!=='/v1/chat/completions')return json({},404);
  try {
    let raw='';
    for await(const chunk of req) raw+=chunk;
    const data=JSON.parse(raw);
    const probe=data.tools?.some(t=>t.function?.name==='ping') && data.tool_choice==='required';
    const marked=JSON.stringify(data.messages).includes(marker);
    journal.push({event:probe?'tool_probe':'completion',model_matches:data.model===model,marked,stream:data.stream===true,tools_offered:(data.tools?.length??0)>0});
    const meta={id:'chatcmpl-qa',created:Math.floor(Date.now()/1000),model};
    if(probe){
      if(!acceptsTools)return json({error:{message:'Tools unsupported'}},400);
      return json({...meta,choices:[{message:{role:'assistant',content:null,tool_calls:[{id:'call-ping',type:'function',function:{name:'ping',arguments:'{}'}}]},finish_reason:'tool_calls'}]});
    }
    if(!acceptsTools || !marked)return json({error:{message:'Unexpected synthetic request'}},400);
    if(!data.stream)return json({...meta,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:result},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}});
    res.writeHead(200,{'content-type':'text/event-stream'});
    const frame=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({...meta,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]})+'\n\n');
    frame({role:'assistant',content:result}); frame({},'stop'); res.end('data: [DONE]\n\n');
  } catch { json({},400); }
});
await new Promise((resolve,reject)=>{fixture.once('error',reject);fixture.listen(0,'127.0.0.1',resolve);});
const origin='http://127.0.0.1:'+fixture.address().port;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(path,{method='GET',body,headers={},status=200}={}){
  const response=await fetch(base+path,{method,headers:{'content-type':'application/json',...headers},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(45000)});
  const text=await response.text();
  let data;
  try {data=JSON.parse(text);} catch {data=null;}
  const code=typeof data?.code==='string' && /^[a-z_]+$/.test(data.code) ? data.code : '';
  assert((Array.isArray(status)?status:[status]).includes(response.status),method+' '+path+' HTTP '+response.status+' '+code);
  return {data,response};
}
async function localSession(){
  const r=await request('/v1/identity/local-session',{method:'POST',headers:{'x-subkit-launch-secret':launch},
    body:{device_id:randomUUID(),device_label:'QA local operator',owner:{name:'QA Local Operator'}}});
  const cookie=r.response.headers.getSetCookie()[0]?.split(';',1)[0];
  assert(cookie && r.data.installation_id);
  return {prefix:'/cockpit/i/'+r.data.installation_id+'/api',headers:{cookie,origin:base}};
}
function receipt(id, status, actual) {
  cases.push({id,status,actual});
  writeFileSync(out+'/spec-results.json',JSON.stringify({schema_version:1,cases},null,2)+'\n');
}
try {
  const session=await localSession();
  const boot=(await request(session.prefix+'/v1/cockpit/bootstrap',{headers:session.headers})).data;
  const who=(await request(session.prefix+'/v1/identity/whoami',{headers:session.headers})).data;
  const {plaintext_key:key}=(await request(session.prefix+'/v1/identity/api-keys',{method:'POST',
    headers:{...session.headers,'x-subkit-csrf':boot.csrf_token},status:201,
    body:{name:'QA local operator',owner_kind:'user',owner_id:who.id}})).data;
  const headers={authorization:'Bearer '+key};
  const api=async(path,options={})=>(await request(path,{...options,headers})).data;
  try {
    assert.equal(boot.ai_access.own_key,false,'fresh workspace has no operator-provided model credential');
    const workflow=await api('/v1/workflows',{method:'POST',status:201,body:{
      name:'Local dispatch quantity',slug:'local-dispatch-quantity',steps:[{id:'dispatch',kind:'transform',
        language:'javascript',expression:'return {order: input.input.order, dispatchUnits: input.input.cases * 6};'}]}});
    const execution=await api('/v1/executions',{method:'POST',status:[200,201,202],
      body:{source:'saved',workflow_id:workflow.id,input:{order:'QA-LOCAL-47',cases:7}}});
    const resource='/v1/executions/'+execution.execution_id;
    let state;
    for(let n=0;n<60;n++){
      state=await api(resource);
      if(['succeeded','failed','aborted','cancelled'].includes(state.status))break;
      await wait(250);
    }
    assert.equal(state.status,'succeeded','saved local workflow terminal status');
    const fresh=await localSession();
    const step=(await request(fresh.prefix+resource+'/steps',{headers:fresh.headers})).data.items.find(x=>x.step_key==='dispatch');
    assert.deepEqual(step.output_preview,{order:'QA-LOCAL-47',dispatchUnits:42});
    assert.equal(journal.length,0);
    receipt('local-operator-runs-non-ai-workflow-before-model-setup','passed',
      {execution_id:execution.execution_id,terminal:state.status,output:step.output_preview,fresh_installation:true,model_requests:0,operator_model_key_present:boot.ai_access.own_key,ai_setup_written:false});
  } catch(error) {receipt('local-operator-runs-non-ai-workflow-before-model-setup','blocked',{reason:String(error.message).slice(0,280)});}
  try {
    const configure=async()=> (await request('/v1/local-workspace/ai-access',{method:'PUT',
      headers:{'x-subkit-launch-secret':launch},body:{kind:'model_server',origin}})).data;
    const negative=await configure();
    assert.equal(negative.reachable,true);
    assert.equal(negative.tools,false);
    acceptsTools=true;
    const positive=await configure();
    assert.equal(positive.reachable,true);
    assert.equal(positive.tools,true);
    const conversation=await api('/v1/conversations',{method:'POST',status:201,body:{title:'Local supplier dispatch'}});
    const id=conversation.id??conversation.conversation?.id;
    assert(id);
    const path='/v1/conversations/'+id;
    await api(path+'/messages',{method:'POST',status:[200,201,202],body:{message:'Confirm supplier dispatch '+marker}});
    const fresh=await localSession();
    const read=(await request(fresh.prefix+path,{headers:fresh.headers})).data;
    assert(read.messages.some(m=>m.role==='assistant' && JSON.stringify(m).includes(result)),'fresh conversation contains the fixture response');
    const main=journal.filter(row=>row.event==='completion' && row.marked && row.stream);
    assert(main.length>0 && main.every(row=>row.model_matches && row.tools_offered),'the chosen model received the marked chat with tools');
    receipt('local-operator-configures-own-model-and-reads-chat','passed',
      {conversation_id:id,non_tool_capability:negative.tools,tool_capability:positive.tools,
        provider_model:positive.model,marked_stream_requests:main.length,independent_provider_journal:true,fresh_installation:true,assistant_result:result});
  } catch(error) {receipt('local-operator-configures-own-model-and-reads-chat','blocked',{reason:String(error.message).slice(0,280)});}
} catch(error) {
  if (!cases.length) receipt('local-operator-startup','blocked',{reason:String(error.message).slice(0,280)});
} finally {
  writeFileSync(out+'/model-journal.json',JSON.stringify(journal,null,2)+'\n');
  fixture.closeAllConnections();
  await new Promise(resolve=>fixture.close(resolve));
}
if(cases.some(row=>row.status!=='passed'))process.exitCode=1;
