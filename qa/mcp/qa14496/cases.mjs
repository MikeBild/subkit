import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export const ids=[
 'mcp-integration-audit-finds-http-edit-by-trace',
 'mcp-integration-audit-isolates-subscription-resource',
];
export const expected=[
 'The x-trace-id the Engine publishes for an HTTP subscription edit is recorded on that edit\'s audit entry; list_audit with resource_type subscription and that trace_id returns exactly that one entry (not the other subscription\'s edit with its own trace, not either creation); without the resource filter every entry of the trace carries it and no other subscription event appears; the independent reader\'s GET /v1/audit-log with the same filters returns the same entries.',
 'list_audit with resource_type subscription and resource_id of subscription X returns exactly X\'s creation and edit, both carrying X, and none of the creation and edit the independent ledger records for subscription Y; the independent reader\'s GET /v1/audit-log with the same filters returns the same entries.',
];
// Principals by role: the MCP caller, the independent HTTP reader, and two editors who write fixtures.
export const readerPrincipal='reader',writerPrincipals=['editorA','editorB'];
const view=({id,action,resource_type,resource_id,actor_id,trace_id,ts})=>({id,action,resource_type,resource_id,actor_id,trace_id,ts});
const byId=rows=>(rows??[]).map(view).sort((a,b)=>a.id.localeCompare(b.id));
const actions=rows=>rows.map(row=>row.action).sort();
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  if(index===0) {
   assert.ok(a.trace,'the Engine must publish an x-trace-id for the subscription edit');
   assert.ok(a.edit,'the independent ledger must record the subscription edit');
   assert.equal(a.edit.trace_id,a.trace,'the edit\'s audit entry must record the trace the Engine published for it');
   assert.notEqual(a.sibling.trace,a.trace,'the sibling edit must carry its own trace');
   assert.deepEqual(a.match.mcp,[a.edit],'list_audit by the edit\'s trace must select exactly that edit in the integration ledger');
   assert.deepEqual(a.match.http,a.match.mcp,'the independent HTTP ledger filtered by the trace must return the same entries');
   // The same request also records its authentication; the trace must still name no other subscription event.
   assert.ok(a.wide.mcp.every(row=>row.trace_id===a.trace),'every list_audit entry selected by the trace must carry it');
   assert.deepEqual(a.wide.mcp.filter(row=>row.resource_type==='subscription'),[a.edit],'the trace must select no subscription event other than the edit');
   assert.deepEqual(a.wide.http,a.wide.mcp,'the independent HTTP ledger filtered by the trace alone must return the same entries');
  } else {
   const {selected,other}=a.subscriptions;
   assert.deepEqual(actions(a.other),['subscription.created','subscription.updated'],'the independent ledger must record the other subscription\'s creation and edit');
   assert.ok(a.selected.mcp.every(row=>row.resource_id===selected),'every list_audit entry for the selected subscription must carry its resource_id');
   assert.deepEqual(actions(a.selected.mcp),['subscription.created','subscription.updated'],'list_audit for the selected subscription must return its creation and edit');
   const leaked=a.selected.mcp.filter(row=>row.resource_id===other||a.other.some(entry=>entry.id===row.id));
   assert.deepEqual(leaked,[],'list_audit for the selected subscription must exclude the other subscription');
   assert.deepEqual(a.selected.http,a.selected.mcp,'the independent HTTP ledger with the same filters must return the same entries');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected ports: Engine HTTP as a named principal (traced: true also returns the published
// x-trace-id), MCP tool calls of the MCP caller, and a pause between fixture writes.
export async function exercise(index,{request,call,pause}) {
 const actual={};
 const subscription=(label)=>request('/v1/subscriptions',{method:'POST',as:'editorA',body:{
  active:false,event_pattern:'qa14496.'+label,target_url:'https://events.example.invalid/qa14496-'+label,secret:randomUUID(),
 }});
 const edit=(id,label)=>request('/v1/subscriptions/'+id,{method:'PATCH',as:'editorB',traced:true,body:{event_pattern:'qa14496.'+label+'-edited'}});
 const ledger=async args=>byId((await request('/v1/audit-log?'+new URLSearchParams({...args,limit:'500'}),{as:readerPrincipal})).items);
 const listAudit=async args=>byId((await call('list_audit',{...args,limit:500})).entries);
 const paired=async args=>({mcp:await listAudit(args),http:await ledger(args)});
 try {
  if(index===0) {
   const x=await subscription('trace-x'),y=await subscription('trace-y');
   await pause(20);
   const edited=await edit(x.id,'trace-x');
   const sibling=await edit(y.id,'trace-y');
   actual.subscriptions={edited:x.id,sibling:y.id};
   actual.trace=edited.trace??null;
   actual.sibling={subscription:y.id,trace:sibling.trace??null};
   const rows=await ledger({resource_type:'subscription',resource_id:x.id});
   actual.edit=rows.find(row=>row.action==='subscription.updated')??null;
   if(actual.trace) {
    actual.match=await paired({resource_type:'subscription',trace_id:actual.trace});
    actual.wide=await paired({trace_id:actual.trace});
   }
  } else {
   const x=await subscription('isolate-x'),y=await subscription('isolate-y');
   await pause(20);
   await edit(x.id,'isolate-x');
   await edit(y.id,'isolate-y');
   actual.subscriptions={selected:x.id,other:y.id};
   actual.selected=await paired({resource_type:'subscription',resource_id:x.id});
   actual.other=await ledger({resource_type:'subscription',resource_id:y.id});
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
