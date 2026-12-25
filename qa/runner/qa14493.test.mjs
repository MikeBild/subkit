import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,judge,ids,digestUri,readerPrincipal,writerPrincipals} from '../mcp/qa14493/cases.mjs';
const people={editorA:'actor-a',editorB:'actor-b'};
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 let clock=Date.parse('2026-12-24T10:00:00.000Z'),next=0;
 const audit=[],workflows=new Map(),subscriptions=new Map(),failures=[];
 const id=prefix=>prefix+'-'+String(++next).padStart(4,'0');
 const record=(action,resource_id,as)=>{
  // Faults that misattribute or omit an event on the way in.
  const actor=fault==='actor-recorded-as-owner'&&action==='subscription.updated'?'owner':people[as];
  audit.push({id:id('audit'),action,resource_type:'subscription',resource_id,actor_id:actor,ts:new Date(clock).toISOString(),result:'success'});
  clock+=7;
 };
 const digest=(channel)=>{
  const groups=failures.map(workflow_id=>({signature:'sig-'+workflow_id,workflow_id,count:1,cause:'transform threw'}));
  const stale=channel==='mcp'&&fault==='digest-stale-failures';
  return {
   generated_at:new Date(clock+(channel==='mcp'?3:0)).toISOString(),
   window_hours:fault==='digest-window-zero'?0:24,
   headline:channel==='mcp'&&fault==='digest-headline-differs'?'All clear':groups.length+' failing run group(s)',
   all_clear:stale?true:groups.length===0,
   failure_groups:stale?[]:groups,
   patch_candidates:{open:channel==='mcp'&&fault==='digest-patch-differs'?1:0,items:[]},
   risk:channel==='mcp'&&fault==='digest-risk-differs'?[{kind:'budget',severity:'warn'}]:[],
   attention:{actions:[channel]},
   rendered:'rendered for '+channel,
  };
 };
 // Audit filter semantics as documented, with faults.
 const query=(params,channel)=>{
  const p=Object.fromEntries(Object.entries(params).map(([k,v])=>[k,String(v)]));
  return audit.filter(row=>{
   if(p.resource_type&&row.resource_type!==p.resource_type) return false;
   if(p.resource_id&&row.resource_id!==p.resource_id) return false;
   if(p.actor_id) {
    if(fault==='actor-ignored'&&channel==='mcp') {}
    else if(fault==='actor-by-subscription'&&channel==='mcp') {
     const created=audit.filter(x=>x.action==='subscription.created'&&x.actor_id===p.actor_id).map(x=>x.resource_id);
     if(!created.includes(row.resource_id)) return false;
    } else if(row.actor_id!==p.actor_id) return false;
   }
   if(p.ts_to) {
    const bound=Date.parse(p.ts_to),at=Date.parse(row.ts);
    if(fault==='ts-inclusive'&&channel==='mcp') {if(at>bound) return false;}
    else if(fault==='ts-stuck'&&channel==='mcp') {if(at>=bound-1000) return false;}
    else if(fault==='ts-ignored'&&channel==='mcp') {}
    else if(at>=bound) return false;
   }
   return true;
  }).filter((row,index,rows)=>!(fault==='actor-drops-own-event'&&channel==='mcp'&&p.actor_id&&index===rows.length-1))
   .filter(row=>!(fault==='http-differs'&&channel==='http'&&row.action==='subscription.created'))
   .toReversed();
 };
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture'),method=options.method??'GET',as=options.as;
  if(!as) throw new Error('no principal');
  if(method==='POST'&&url.pathname==='/v1/workflows') {const row={id:id('wf'),...options.body};workflows.set(row.id,row);return row;}
  if(method==='POST'&&url.pathname==='/v1/executions') {
   const execution=id('run');failures.push(options.body.workflow_id);clock+=5;
   return {execution_id:execution,status:'running'};
  }
  if(method==='GET'&&url.pathname.startsWith('/v1/executions/')) return {id:url.pathname.split('/')[3],status:'failed'};
  if(url.pathname==='/v1/operator/health-digest') return digest('http');
  if(url.pathname==='/v1/audit-log') {
   if(as!==readerPrincipal) throw new Error('audit read by '+as);
   return {items:query(Object.fromEntries(url.searchParams),'http')};
  }
  if(method==='POST'&&url.pathname==='/v1/subscriptions') {
   const row={id:id('sub'),...options.body};subscriptions.set(row.id,row);record('subscription.created',row.id,as);return row;
  }
  if(url.pathname.startsWith('/v1/subscriptions/')) {
   const sid=url.pathname.split('/')[3];
   if(method==='PATCH') {record('subscription.updated',sid,as);return {...subscriptions.get(sid),...options.body};}
   if(method==='DELETE') {record('subscription.deleted',sid,as);subscriptions.delete(sid);return {deleted:true};}
  }
  throw new Error('unexpected '+method+' '+path);
 };
 const resources=async()=>fault==='digest-unadvertised'?[]:[
  {uri:'file://other',name:'other.md',mimeType:'text/markdown'},
  {uri:digestUri,name:'Operator health digest',title:fault==='digest-title'?'Digest':'Operator health digest',mimeType:fault==='digest-media-listed'?'text/plain':'application/json'},
 ];
 const read=async uri=>{
  if(uri!==digestUri) throw new Error('resource not found '+uri);
  return {uri,mimeType:fault==='digest-read-media'?'text/plain':'application/json',text:fault==='digest-not-json'?'Operator health: fine':JSON.stringify(digest('mcp'))};
 };
 const call=async(tool,args)=>{
  if(tool!=='list_audit') throw new Error('unexpected tool '+tool);
  return {entries:query(args,'mcp'),next_cursor:null};
 };
 const pause=async ms=>{clock+=ms;};
 return {request,resources,read,call,pause,people};
}
test('cases cover exactly the three QA-14493 journeys',()=>expect(ids).toEqual([
 'mcp-health-resource-matches-independent-operator-digest',
 'mcp-integration-audit-compares-editors-by-actor',
 'mcp-integration-audit-excludes-entry-at-time-upper-bound',
]));
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14493-mcp');
  expect(journey.source.path).toBe('qa/mcp/qa14493/journey.mjs');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/mcp/qa14493/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'digest-unadvertised'],[0,'digest-title'],[0,'digest-media-listed'],[0,'digest-read-media'],[0,'digest-not-json'],
 [0,'digest-stale-failures'],[0,'digest-headline-differs'],[0,'digest-window-zero'],[0,'digest-patch-differs'],[0,'digest-risk-differs'],
 [1,'actor-ignored'],[1,'actor-by-subscription'],[1,'actor-drops-own-event'],[1,'actor-recorded-as-owner'],[1,'http-differs'],
 [2,'ts-inclusive'],[2,'ts-stuck'],[2,'ts-ignored'],[2,'http-differs']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
for(const index of [0,1,2]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of [0,1,2]) test(`AC-${index+1}: an MCP tool error fails instead of passing`,async()=>{
 const fixture=ports();
 const result=await exercise(index,{...fixture,
  call:async()=>{throw new Error('list_audit returned a protocol error');},
  read:async()=>{throw new Error('resources/read returned a protocol error');}});
 expect(result.status).toBe('failed');
});
// Readbacks go out as the independent reader; the editors only write fixtures.
for(const index of [0,1,2]) test(`AC-${index+1}: every HTTP readback runs as the independent reader, writes only as an editor`,async()=>{
 const fixture=ports(),calls=[];
 const result=await exercise(index,{...fixture,request:async(path,options={})=>{calls.push({method:options.method??'GET',path,as:options.as});return fixture.request(path,options);}});
 expect(result.status).toBe('passed');
 const reads=calls.filter(c=>c.method==='GET'&&!c.path.startsWith('/v1/executions/'));
 expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(c=>c.as!==readerPrincipal)).toEqual([]);
 expect(calls.filter(c=>c.method!=='GET'&&!writerPrincipals.includes(c.as))).toEqual([]);
});
test('AC-2: both editors touch both subscriptions, so the actor filter cannot be met by a subscription filter',async()=>{
 const result=await exercise(1,ports());
 const touched=as=>new Set(result.actual.byActor[as].mcp.map(row=>row.resource_id));
 expect(touched('editorA').size).toBe(2);expect(touched('editorB').size).toBe(2);
});
test('AC-3: the bound is the published UTC timestamp of the edit and advances by one millisecond',async()=>{
 const result=await exercise(2,ports());
 expect(result.actual.bound).toBe(result.actual.edit.ts);
 expect(Date.parse(result.actual.advanced)-Date.parse(result.actual.bound)).toBe(1);
 expect(result.actual.bound.endsWith('Z')).toBe(true);
});
test('AC-3: a non-UTC published timestamp fails',()=>{
 const result=judge(2,{edit:{id:'e',ts:'2026-12-24T10:00:00.000+01:00'},created:{id:'c',ts:'2026-12-24T08:59:00.000Z'},bound:'x',advanced:'y',
  exclusive:{mcp:[{id:'c'}],http:[{id:'c'}]},later:{mcp:[{id:'c'},{id:'e'}],http:[{id:'c'},{id:'e'}]}});
 expect(result.status).toBe('failed');
});
