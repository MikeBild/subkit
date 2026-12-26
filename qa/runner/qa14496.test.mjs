import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,judge,ids,readerPrincipal,writerPrincipals} from '../mcp/qa14496/cases.mjs';
const people={editorA:'actor-a',editorB:'actor-b'};
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 let clock=Date.parse('2026-12-25T10:00:00.000Z'),next=0;
 const audit=[],subscriptions=new Map();
 let firstHttpResource;
 const id=prefix=>prefix+'-'+String(++next).padStart(4,'0');
 const trace=()=>String(++next).padStart(32,'0');
 const record=(action,resource_id,as,trace_id)=>{
  // Faults that lose or misrecord an event on the way in.
  if(fault==='sibling-edit-unrecorded'&&action==='subscription.updated'&&audit.some(row=>row.action===action)) return;
  const recorded=fault==='trace-not-recorded'&&action==='subscription.updated'?'f'.repeat(32):trace_id;
  audit.push({id:id('audit'),action,resource_type:'subscription',resource_id,actor_id:people[as],trace_id:recorded,ts:new Date(clock).toISOString(),result:'success'});
  clock+=7;
 };
 // Audit filter semantics as documented, with faults.
 const query=(params,channel)=>{
  const p=Object.fromEntries(Object.entries(params).map(([k,v])=>[k,String(v)]));
  const mcp=channel==='mcp';
  return audit.filter(row=>{
   if(p.resource_type&&row.resource_type!==p.resource_type) return false;
   if(p.resource_id&&!(mcp&&fault==='resource-ignored')&&row.resource_id!==p.resource_id) return false;
   if(p.trace_id&&!(mcp&&fault==='trace-ignored')) {
    if(mcp&&fault==='trace-other-event') {if(row.trace_id===p.trace_id||row.action!=='subscription.updated') return false;}
    else if(mcp&&fault==='trace-adds-sibling-edit') {if(row.trace_id!==p.trace_id&&row.action!=='subscription.updated') return false;}
    else if(row.trace_id!==p.trace_id) return false;
   }
   return true;
  }).filter(row=>!(mcp&&fault==='resource-drops-edit'&&p.resource_id&&row.action==='subscription.updated'))
   .filter(row=>!(mcp&&fault==='trace-empty'&&p.trace_id))
   .filter((row,index,rows)=>!(mcp&&fault==='trace-other-event'&&index>0))
   .map(row=>mcp&&fault==='resource-mislabeled'?{...row,resource_id:'sub-elsewhere'}:row)
   .map(row=>mcp&&fault==='mcp-entry-differs'?{...row,actor_id:'owner'}:row)
   .filter(row=>!(fault==='http-differs'&&channel==='http'&&p.resource_id&&p.resource_id===(firstHttpResource??=p.resource_id)&&row.action==='subscription.created'))
   .filter(row=>!(fault==='http-differs'&&channel==='http'&&p.trace_id))
   .toReversed();
 };
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture'),method=options.method??'GET',as=options.as;
  if(!as) throw new Error('no principal');
  const t=trace();
  const reply=body=>options.traced?{body,trace:fault==='trace-header-missing'?null:t}:body;
  // The Engine records every authenticated request's key use under the request's trace.
  audit.push({id:id('audit'),action:'api_key.used',resource_type:'api_key',resource_id:'key-'+as,actor_id:null,trace_id:t,ts:new Date(clock).toISOString(),result:'success'});
  if(url.pathname==='/v1/audit-log') {
   if(as!==readerPrincipal) throw new Error('audit read by '+as);
   return reply({items:query(Object.fromEntries(url.searchParams),'http')});
  }
  if(method==='POST'&&url.pathname==='/v1/subscriptions') {
   const row={id:id('sub'),...options.body};subscriptions.set(row.id,row);record('subscription.created',row.id,as,t);return reply(row);
  }
  if(method==='PATCH'&&url.pathname.startsWith('/v1/subscriptions/')) {
   const sid=url.pathname.split('/')[3];record('subscription.updated',sid,as,t);return reply({...subscriptions.get(sid),...options.body});
  }
  throw new Error('unexpected '+method+' '+path);
 };
 const call=async(tool,args)=>{
  if(tool!=='list_audit') throw new Error('unexpected tool '+tool);
  return {entries:query(args,'mcp'),next_cursor:null};
 };
 const pause=async ms=>{clock+=ms;};
 return {request,call,pause,people};
}
test('cases cover exactly the two QA-14496 journeys',()=>expect(ids).toEqual([
 'mcp-integration-audit-finds-http-edit-by-trace',
 'mcp-integration-audit-isolates-subscription-resource',
]));
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14496-mcp');
  expect(journey.source.path).toBe('qa/mcp/qa14496/journey.mjs');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/mcp/qa14496/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'trace-header-missing'],[0,'trace-adds-sibling-edit'],[0,'trace-not-recorded'],[0,'trace-ignored'],[0,'trace-empty'],[0,'trace-other-event'],
 [0,'mcp-entry-differs'],[0,'http-differs'],
 [1,'resource-ignored'],[1,'resource-drops-edit'],[1,'resource-mislabeled'],[1,'sibling-edit-unrecorded'],[1,'mcp-entry-differs'],[1,'http-differs']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
for(const index of [0,1]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of [0,1]) test(`AC-${index+1}: an MCP tool error fails instead of passing`,async()=>{
 const result=await exercise(index,{...ports(),call:async()=>{throw new Error('list_audit returned a protocol error');}});
 expect(result.status).toBe('failed');expect(result.reason).toContain('protocol error');
});
// Readbacks go out as the independent reader; the editors only write fixtures.
for(const index of [0,1]) test(`AC-${index+1}: every HTTP readback runs as the independent reader, writes only as an editor`,async()=>{
 const fixture=ports(),calls=[];
 const result=await exercise(index,{...fixture,request:async(path,options={})=>{calls.push({method:options.method??'GET',path,as:options.as});return fixture.request(path,options);}});
 expect(result.status).toBe('passed');
 const reads=calls.filter(c=>c.method==='GET');
 expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(c=>c.as!==readerPrincipal)).toEqual([]);
 expect(calls.filter(c=>c.method!=='GET'&&!writerPrincipals.includes(c.as))).toEqual([]);
});
test('AC-1: the trace is the one the Engine published for the edit, and a sibling edit carries another trace',async()=>{
 const result=await exercise(0,ports());
 expect(result.actual.trace).toMatch(/^[0-9a-f]{32}$/);
 expect(result.actual.edit.trace_id).toBe(result.actual.trace);
 expect(result.actual.sibling.trace).not.toBe(result.actual.trace);
 expect(result.actual.match.mcp.map(row=>row.id)).toEqual([result.actual.edit.id]);
});
test('AC-2: the other subscription has its own creation and edit, and none of them is selected',async()=>{
 const result=await exercise(1,ports());
 expect(result.actual.other.map(row=>row.action).sort()).toEqual(['subscription.created','subscription.updated']);
 const selected=new Set(result.actual.selected.mcp.map(row=>row.id));
 expect(result.actual.other.filter(row=>selected.has(row.id))).toEqual([]);
});
test('AC-1: a selection that contains the edit plus another event fails',()=>{
 const edit={id:'e',action:'subscription.updated',resource_id:'x',actor_id:'b',trace_id:'t',ts:'2026-12-25T10:00:00.000Z'};
 const extra={...edit,id:'f',resource_id:'y'};
 const result=judge(0,{trace:'t',edit,sibling:{trace:'u'},match:{mcp:[edit,extra],http:[edit,extra]}});
 expect(result.status).toBe('failed');
});
test('AC-1: the authentication entry of the same request is allowed, another subscription event in the trace is not',()=>{
 const edit={id:'e',action:'subscription.updated',resource_type:'subscription',resource_id:'x',actor_id:'b',trace_id:'t',ts:'2026-12-25T10:00:00.000Z'};
 const used={...edit,id:'k',action:'api_key.used',resource_type:'api_key',resource_id:'key',actor_id:null};
 const base={trace:'t',edit,sibling:{trace:'u'},match:{mcp:[edit],http:[edit]}};
 expect(judge(0,{...base,wide:{mcp:[edit,used],http:[edit,used]}}).status).toBe('passed');
 const created={...edit,id:'c',action:'subscription.created'};
 const result=judge(0,{...base,wide:{mcp:[created,edit,used],http:[created,edit,used]}});
 expect(result.status).toBe('failed');expect(result.diagnostic).toContain('no subscription event other than the edit');
});
