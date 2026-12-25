import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export const ids=[
 'mcp-health-resource-matches-independent-operator-digest',
 'mcp-integration-audit-compares-editors-by-actor',
 'mcp-integration-audit-excludes-entry-at-time-upper-bound',
];
export const expected=[
 'The MCP resource picker advertises subkit://operator/health-digest as "Operator health digest" (application/json); resources/read returns JSON whose health summary (window_hours, headline, all_clear, failure_groups, patch_candidates, risk) equals GET /v1/operator/health-digest read by an independent workspace person.',
 'list_audit filtered by resource_type subscription and one editor\'s actor_id returns exactly that editor\'s changes, which span both subscriptions (editor A: created X, deleted Y; editor B: created Y, updated X), every entry attributed to that editor; the independent reader\'s GET /v1/audit-log with the same filters returns the same entries.',
 'list_audit for one subscription with ts_to set to the published UTC timestamp of its edit returns the creation but not the edit; with ts_to advanced by one millisecond it returns both; the independent reader\'s GET /v1/audit-log with each bound returns the same entries.',
];
export const digestUri='subkit://operator/health-digest';
// Principals by role: the MCP caller, the independent HTTP reader, and two editors who write fixtures.
export const readerPrincipal='reader',writerPrincipals=['editorA','editorB'];
// The health summary both channels must agree on. generated_at, the rendered text and the per-principal attention block are not part of it.
export const summary=digest=>digest&&typeof digest==='object'?{
 window_hours:digest.window_hours,headline:digest.headline,all_clear:digest.all_clear,
 failure_groups:digest.failure_groups,patch_candidates:digest.patch_candidates,risk:digest.risk,
}:null;
const view=({id,action,actor_id,resource_id,ts})=>({id,action,actor_id,resource_id,ts});
const byId=rows=>(rows??[]).map(view).sort((a,b)=>a.id.localeCompare(b.id));
const pairs=rows=>rows.map(row=>row.action+' '+row.resource_id).sort();
const parse=text=>{try {return JSON.parse(text);} catch {return null;}};
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  if(index===0) {
   assert.equal(a.advertised.listed,true,'the picker must advertise '+digestUri);
   assert.equal(a.advertised.title,'Operator health digest','the picker must title the digest resource');
   assert.equal(a.advertised.media,'application/json','the picker must advertise JSON');
   assert.equal(a.read.media,'application/json','resources/read must return JSON');
   assert.notEqual(a.read.summary,null,'resources/read must return a JSON health digest');
   assert.ok(a.http.window_hours>0,'the HTTP digest must cover a positive window');
   assert.deepEqual(a.read.summary,a.http,'the MCP digest must carry the same health summary as the independent HTTP API');
  } else if(index===1) {
   for(const [as,own] of Object.entries(a.expected)) {
    const seen=a.byActor[as],actor=a.actors[as];
    assert.ok(seen.mcp.every(row=>row.actor_id===actor),'every list_audit entry filtered by '+as+' must carry that actor');
    assert.deepEqual(pairs(seen.mcp.filter(row=>a.subscriptions.includes(row.resource_id))),[...own].sort(),'list_audit by '+as+' must return exactly that editor\'s changes');
    assert.deepEqual(seen.mcp,seen.http,'the independent HTTP ledger filtered by '+as+' must return the same entries');
   }
  } else {
   assert.match(String(a.edit.ts),/Z$/,'the edit timestamp must be published in UTC');
   assert.ok(Date.parse(a.created.ts)<Date.parse(a.edit.ts),'the creation must precede the edit');
   const has=(rows,id)=>rows.some(row=>row.id===id);
   assert.equal(has(a.exclusive.mcp,a.edit.id),false,'ts_to at the edit timestamp must exclude the edit');
   assert.equal(has(a.exclusive.mcp,a.created.id),true,'ts_to at the edit timestamp must keep the earlier creation');
   assert.equal(has(a.later.mcp,a.edit.id),true,'ts_to advanced by one millisecond must include the edit');
   assert.equal(has(a.later.mcp,a.created.id),true,'ts_to advanced by one millisecond must keep the creation');
   assert.deepEqual(a.exclusive.mcp,a.exclusive.http,'the independent HTTP ledger must agree at the exact bound');
   assert.deepEqual(a.later.mcp,a.later.http,'the independent HTTP ledger must agree at the advanced bound');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected ports: Engine HTTP as a named principal, the MCP resource picker, resources/read and tool calls
// of the MCP caller, a pause between fixture writes, and the editors' user ids.
export async function exercise(index,{request,resources,read,call,pause,people}) {
 const actual={};
 const subscription=(as,label)=>request('/v1/subscriptions',{method:'POST',as,body:{
  active:false,event_pattern:'qa14493.'+label,target_url:'https://events.example.invalid/qa14493-'+label,secret:randomUUID(),
 }});
 const ledger=async args=>byId((await request('/v1/audit-log?'+new URLSearchParams(args),{as:readerPrincipal})).items);
 const listAudit=async args=>byId((await call('list_audit',{...args,limit:500})).entries);
 const paired=async args=>({mcp:await listAudit(args),http:await ledger({...args,limit:'500'})});
 try {
  if(index===0) {
   // Fixture: one failed run, so the digest has something to summarize.
   const workflow=await request('/v1/workflows',{method:'POST',as:'editorA',body:{slug:'qa14493-failing-tally',name:'QA14493 failing tally',
    trigger:{kind:'request'},steps:[{kind:'transform',id:'tally',language:'javascript',expression:'throw new Error("synthetic tally failure");'}]}});
   const run=await request('/v1/executions',{method:'POST',as:'editorA',body:{workflow_id:workflow.id}});
   let status=run.status;
   for(let attempt=0;attempt<40&&!['failed','succeeded','completed','cancelled'].includes(status);attempt++) {
    await pause(500);status=(await request('/v1/executions/'+run.execution_id,{as:'editorA'})).status;
   }
   actual.fixture={workflow:workflow.id,execution:run.execution_id,run:status};
   const item=(await resources()).find(entry=>entry.uri===digestUri);
   actual.advertised={listed:Boolean(item),title:item?.title??null,media:item?.mimeType??null};
   const wire=await read(digestUri);
   actual.read={media:wire.mimeType??null,summary:summary(parse(wire.text))};
   const direct=await request('/v1/operator/health-digest',{as:readerPrincipal});
   actual.http=summary(direct);
   actual.fixture.listed=(direct.failure_groups??[]).some(group=>group.workflow_id===workflow.id);
  } else if(index===1) {
   const x=await subscription('editorA','actor-x');
   const y=await subscription('editorB','actor-y');
   await request('/v1/subscriptions/'+x.id,{method:'PATCH',as:'editorB',body:{event_pattern:'qa14493.actor-x-edited'}});
   await request('/v1/subscriptions/'+y.id,{method:'DELETE',as:'editorA'});
   actual.actors={editorA:people.editorA,editorB:people.editorB};
   actual.subscriptions=[x.id,y.id];
   actual.expected={
    editorA:['subscription.created '+x.id,'subscription.deleted '+y.id],
    editorB:['subscription.created '+y.id,'subscription.updated '+x.id],
   };
   actual.byActor={};
   for(const as of writerPrincipals) actual.byActor[as]=await paired({resource_type:'subscription',actor_id:people[as]});
  } else {
   const z=await subscription('editorA','bound-z');
   // Keep the creation clearly before the edit.
   await pause(50);
   await request('/v1/subscriptions/'+z.id,{method:'PATCH',as:'editorA',body:{event_pattern:'qa14493.bound-z-edited'}});
   const rows=await ledger({resource_type:'subscription',resource_id:z.id});
   const edit=rows.find(row=>row.action==='subscription.updated'),created=rows.find(row=>row.action==='subscription.created');
   actual.subscription=z.id;
   actual.edit=edit?{id:edit.id,ts:edit.ts}:null;
   actual.created=created?{id:created.id,ts:created.ts}:null;
   assert.ok(edit&&created,'the independent ledger must record the creation and the edit of the subscription');
   actual.bound=edit.ts;
   actual.advanced=new Date(Date.parse(edit.ts)+1).toISOString();
   const scope={resource_type:'subscription',resource_id:z.id};
   actual.exclusive=await paired({...scope,ts_to:actual.bound});
   actual.later=await paired({...scope,ts_to:actual.advanced});
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
