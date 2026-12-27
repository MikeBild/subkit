import assert from 'node:assert/strict';
export const ids=[
 'mcp-operator-invoke-and-verify-execution',
 'mcp-operator-verify-pending-knowledge-change',
];
export const expected=[
 'One MCP call creates exactly one successful execution of the selected workflow. MCP and HTTP return the same execution and workflow IDs.',
 'The rename requests a confirmation. While the confirmation is pending, an independent HTTP read under the same source ID returns the previous name.',
];
// Tools each case calls over MCP, and those of them only the documented admin mode (credential scope
// mcp:admin) lists. Default product-mode discovery must not expose the same tool set as admin mode.
export const usedTools=[['run_workflow','list_executions','get_execution'],['update_knowledge_source']];
export const adminOnlyTools=[[],['update_knowledge_source']];
// Principals by role: the owner writes fixtures (and grants the workflow's execution authority in a
// browser session), the reader is the independent HTTP channel, the MCP operator calls the tools.
export const readerPrincipal='reader',writerPrincipal='owner';
export const terminal=status=>['succeeded','failed','cancelled','canceled','timed_out','rejected','dry_run'].includes(status);
const execution=row=>({id:row?.id??row?.execution_id??null,workflow_id:row?.workflow_id??null,status:row?.status??null});
const unwrap=payload=>payload?.execution??payload?.data?.execution??payload?.data??payload;
const items=page=>(page?.items??page?.executions??page?.data?.items??[]).map(execution);
const ids_=rows=>rows.map(row=>row.id).sort();
const added=(before,after)=>ids_(after).filter(id=>!ids_(before).includes(id));
// Given: the admin-mode session lists the case's tools; product-mode discovery lists fewer tools and
// none of the case's admin-only tools.
function given(index,discovery) {
 const missing=usedTools[index].filter(tool=>!discovery.admin.includes(tool));
 assert.deepEqual(missing,[],'the admin-mode MCP session must list '+usedTools[index].join(', '));
 const adminOnly=discovery.admin.filter(tool=>!discovery.product.includes(tool));
 assert.ok(adminOnly.length>0,'default product-mode discovery must not expose the same tools as admin mode');
 const leaked=adminOnlyTools[index].filter(tool=>discovery.product.includes(tool));
 assert.deepEqual(leaked,[],'default product-mode discovery must not list '+leaked.join(', '));
}
// Runtime settings take effect on the Engine's config tick (about one second after the PUT), and approval
// links are built from server.public_base_url. No MCP call may go out before the public origin is active,
// or a confirmation envelope comes back without its approval link for a reason that is not SubKit's.
//   resource()  the `resource` the Engine's OAuth protected-resource document names right now
export async function awaitPublicOrigin({resource,base,pause,timeoutMs=20000,intervalMs=250,now=Date.now}) {
 const want=base+'/mcp',deadline=now()+timeoutMs;
 let seen,polls=0;
 do {
  polls++;seen=await resource();
  if(seen===want) return {polls};
  await pause(intervalMs);
 } while(now()<deadline);
 throw new Error('server.public_base_url did not become active within '+timeoutMs+' ms: the protected-resource document names '+JSON.stringify(seen??null)+' instead of '+JSON.stringify(want));
}
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  given(index,a.discovery);
  if(index===0) {
   assert.equal(a.published.current_version_id,a.workflow.version_id,'the synthetic transform must be published with its version current');
   assert.equal(a.published.dev,'approved','the published version must hold an approved execution authority');
   const mcpNew=added(a.before.mcp,a.after.mcp),httpNew=added(a.before.http,a.after.http);
   const answer='run_workflow answered '+JSON.stringify({status:a.invoked.status,rule:a.invoked.reason?.rule_id??null,error:a.invoked.error,protocol_error:a.invoked.protocol_error});
   assert.equal(mcpNew.length,1,'one MCP run_workflow call must create exactly one new execution of the workflow; list_executions shows '+mcpNew.length+' ('+answer+')');
   assert.deepEqual(httpNew,mcpNew,'the independent HTTP execution list must show the same single new execution');
   const [id]=mcpNew;
   if(a.invoked.execution_id) assert.equal(a.invoked.execution_id,id,'run_workflow must name the execution it created');
   assert.deepEqual(a.mcpDetail,{id,workflow_id:a.workflow.id,status:'succeeded'},'get_execution must report the new execution of the selected workflow as succeeded');
   assert.deepEqual(a.httpDetail,a.mcpDetail,'the independent HTTP execution read must return the same execution and workflow IDs and state');
  } else {
   assert.equal(a.envelope.protocol_error,false,'update_knowledge_source must not answer a protocol error');
   assert.equal(a.envelope.status,'needs_confirm','the MCP rename must request a confirmation instead of applying the change');
   assert.equal(a.envelope.tool,'update_knowledge_source','the confirmation envelope must name the rename tool');
   assert.ok(a.envelope.tool_call_id,'the confirmation envelope must carry the tool_call_id to confirm');
   assert.ok(a.envelope.approval_url,'the confirmation envelope must carry the approval link for a person');
   assert.equal(a.after.status,200,'the independent HTTP read of the source must answer 200');
   assert.equal(a.after.id,a.source.id,'the independent HTTP read must return the same source ID');
   assert.equal(a.after.name,a.source.name,'while the confirmation is pending, the source must keep its previous name');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected ports:
//   request(path,{as,method,body})  Engine HTTP as a named principal (owner or reader); throws on non-2xx
//   read(path,{as})                 Engine HTTP that answers {status, body} without throwing
//   session(path,{method,body})     the owner's signed-in browser session (human approvals)
//   call(tool,args)                 MCP tool call of the admin-mode operator, raw payload plus protocol_error
//   discovery                       {admin, product}: tool names each MCP mode lists for the operator
//   claim(executionId)              the execution the journey started, for the Engine-log check
//   pause(ms)
export async function exercise(index,{request,read,session,call,discovery,claim,pause}) {
 const actual={discovery};
 try {
  if(index===0) {
   const slug='qa14499-synthetic-transform';
   const draft=await request('/v1/workflows/drafts',{as:writerPrincipal,method:'POST',body:{definition:{
    name:'Synthetic QA14499 transform',slug,
    steps:[{id:'sum',kind:'transform',language:'javascript',expression:'return { total: 3 + 4 };'}],
   }}});
   const workflow='/v1/workflows/'+draft.workflow_id;
   const preview=await request(workflow+'/versions/'+draft.version_id+'/authority-preview?environment=dev',{as:writerPrincipal});
   // Publishing the version (a live execution authority) is a human-browser operation.
   await session(workflow+'/execution-authorities',{method:'POST',body:{
    workflow_version_id:draft.version_id,execution_environment:'dev',expected_manifest_digest:preview.digest,
    ...preview.suggested_bounds,max_runs:4,activation:{expected_current_version_id:null},
   }});
   actual.workflow={id:draft.workflow_id,version_id:draft.version_id,slug};
   // The independent reader confirms the transform is published before the MCP call.
   const published=await request(workflow,{as:readerPrincipal});
   actual.published={lifecycle:published.lifecycle??null,current_version_id:published.current_version_id??null,
    dev:published.authority_environments?.dev?.state??null,ready:published.authority_environments?.dev?.ready_for_new_run??null};
   const listMcp=async()=>items(unwrap(await call('list_executions',{workflow_id:draft.workflow_id,limit:50})));
   const listHttp=async()=>items(await request('/v1/executions?'+new URLSearchParams({workflow_id:draft.workflow_id,limit:'50'}),{as:readerPrincipal}));
   actual.before={mcp:await listMcp(),http:await listHttp()};
   const invoked=await call('run_workflow',{workflow:slug,environment:'dev',input:{}});
   const data=invoked.data??invoked;
   actual.invoked={protocol_error:invoked.protocol_error,ok:invoked.ok??null,status:invoked.status??data?.status??null,
    execution_id:data?.execution_id??data?.execution?.id??invoked.details?.execution_id??null,
    error:invoked.error_code??data?.error??null,reason:invoked.reason??null,
    approval_url:invoked.approval_url?'[present]':null,tool_call_id:invoked.tool_call_id??null};
   if(actual.invoked.execution_id) claim(actual.invoked.execution_id);
   // Discover the new execution and wait until both channels see it in a terminal state.
   for(let attempt=0;attempt<60;attempt++) {
    actual.after={mcp:await listMcp(),http:await listHttp()};
    const fresh=added(actual.before.mcp,actual.after.mcp);
    if(!fresh.length&&attempt>=10) break;
    if(fresh.length&&actual.after.mcp.filter(row=>fresh.includes(row.id)).every(row=>terminal(row.status))&&added(actual.before.http,actual.after.http).length>=fresh.length) break;
    await pause(500);
   }
   const fresh=added(actual.before.mcp,actual.after.mcp);
   for(const id of fresh) claim(id);
   if(fresh.length===1) {
    actual.mcpDetail=execution(unwrap(await call('get_execution',{id:fresh[0]})));
    actual.httpDetail=execution(await request('/v1/executions/'+fresh[0],{as:readerPrincipal}));
   }
  } else {
   const name='Synthetic dispatch handbook';
   const source=await request('/v1/knowledge-sources/inline',{as:writerPrincipal,method:'POST',body:{name,content:'# Dispatch handbook\n\nQueue Blue checks at 08:00.'}});
   const before=await read('/v1/knowledge-sources/'+source.id,{as:readerPrincipal});
   assert.equal(before.status,200,'the reader must see the fixture source before the rename');
   actual.source={id:source.id,name:before.body.name};
   const proposed='Synthetic dispatch handbook (renamed)';
   const envelope=await call('update_knowledge_source',{id:source.id,name:proposed});
   actual.envelope={protocol_error:envelope.protocol_error,status:envelope.status??(envelope.ok?'ok':null),tool:envelope.tool??null,
    tool_call_id:envelope.tool_call_id??null,approval_url:envelope.approval_url?'[present]':null,
    applied_name:envelope.data?.knowledge_source?.name??null,error:envelope.data?.error??envelope.error_code??null};
   actual.proposed=proposed;
   const after=await read('/v1/knowledge-sources/'+source.id,{as:readerPrincipal});
   actual.after={status:after.status,id:after.body?.id??null,name:after.body?.name??null};
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
