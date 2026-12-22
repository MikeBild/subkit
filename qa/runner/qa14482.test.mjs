import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,ids,httpPrincipal} from '../mcp/qa14482/cases.mjs';
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 let products={},providers=[{protocol:'api_key',id:'api-key',label:'SubKit API key'}];
 const workflows=[],connectors=new Map();let next=0;
 const visible=()=>[...new Set([...workflows.map(w=>w.product_id),...providers.filter(p=>p.product_id).map(p=>p.product_id)])];
 const signIn=(id,channel)=>{
  if(fault==='sign-in-leaks'&&channel==='mcp') return providers.filter(p=>p.product_id);
  if(fault==='http-sign-in-missing'&&channel==='http') return [];
  return providers.filter(p=>p.product_id===id);
 };
 const flows=(id,channel)=>{
  const own=fault==='neighbor-workflows'&&channel==='mcp'?workflows.filter(w=>w.product_id):workflows.filter(w=>w.product_id===id);
  return own.map(w=>({id:w.id,slug:w.slug,is_assistant:fault==='marker-lost'&&channel==='http'?false:fault==='every-workflow-assistant'?true:products[id]?.assistant_workflow_id===w.id}));
 };
 const view=(id,channel)=>({id,configured:id in products,sign_in:signIn(id,channel).map(p=>({id:p.id,label:p.label,protocol:p.protocol})),workflows:flows(id,channel)});
 const summary=(id,channel)=>{const v=view(id,channel);
  return {id,configured:v.configured,sign_in_count:fault==='inventory-sign-in-count'&&channel==='http'?0:v.sign_in.length,
   workflow_count:fault==='inventory-workflow-count'&&channel==='mcp'?workflows.length:v.workflows.length};};
 const tokens=row=>{
  const paths=Object.keys(row.config??{});
  if(fault==='blank-placeholder'&&!paths.length) return ['${connector.'+row.slug+'.config.}'];
  if(fault==='timeout-token-missing') return [];
  if(fault==='foreign-token') return [...connectors.values()].flatMap(other=>Object.keys(other.config??{}).map(path=>'${connector.'+other.slug+'.config.'+path+'}'));
  return paths.map(path=>'${connector.'+row.slug+'.config.'+path+'}');
 };
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture');
  if(url.pathname==='/v1/settings/products') {if(options.method==='PUT') products={...options.body.value};return {value:{...products}};}
  if(url.pathname==='/v1/settings/auth.providers') {if(options.method==='PUT') providers=[...options.body.value];return {value:[...providers]};}
  if(url.pathname==='/v1/identity/whoami') return {tenant_slug:'synthetic'};
  if(options.method==='POST'&&url.pathname==='/v1/workflows') {workflows.push(options.body);return {id:options.body.id};}
  if(options.method==='POST'&&url.pathname==='/v1/connectors') {
   const row={id:'c'+(++next),config:{},...options.body};
   if(fault==='http-config-dropped') row.config={};
   connectors.set(row.id,row);return row;
  }
  if(url.pathname.startsWith('/v1/connectors/')) {
   const id=url.pathname.split('/').pop();
   if(options.method==='DELETE') {if(fault!=='delete-ignored') connectors.delete(id);return options.raw?{status:fault==='delete-200'?200:204,result:null}:null;}
   const row=connectors.get(id);
   if(!row) {if(options.raw) return {status:404,result:{code:fault==='deleted-code'?'gone':'not_found'}};throw new Error('GET '+path+' HTTP 404');}
   const body={id:row.id,slug:row.slug,config:fault==='blank-config-null'&&!Object.keys(row.config).length?null:row.config};
   return options.raw?{status:200,result:body}:body;
  }
  if(url.pathname==='/v1/apps') return {items:visible().map(id=>summary(id,'http'))};
  if(url.pathname.startsWith('/v1/apps/')) {
   const id=url.pathname.split('/').pop();
   if(!visible().includes(id)) {if(options.raw) return {status:404,result:{code:'not_found'}};throw new Error('GET '+path+' HTTP 404');}
   const result=view(id,'http');
   return options.raw?{status:200,result}:result;
  }
  throw new Error('unexpected '+path);
 };
 const removed=new Set();
 const mcp=async(name,args)=>{
  if(name==='get_app') return view(args.id,'mcp');
  if(name==='list_apps') return {items:visible().map(id=>summary(id,'mcp'))};
  if(name==='get_connector') {const row=connectors.get(args.id);return {connector:{id:row.id,slug:row.slug},placeholders:{url:null,credentials:[],config:tokens(row)}};}
  throw new Error('unexpected tool '+name);
 };
 const seen=new Set();
 const resources=async session=>{
  const uris=[...connectors.keys()].map(id=>'connector://'+id);
  for(const uri of uris) seen.add(uri);
  // stale-picker keeps every connector the session has ever listed; stale-fresh does so for a reopened session too.
  if(fault==='stale-picker'&&session==='same'||fault==='stale-fresh'&&session==='fresh') return [...new Set([...seen,...uris])];
  if(fault==='sibling-dropped'&&removed.size) return [];
  return uris;
 };
 const wrapped=async(path,options={})=>{
  if(options.method==='DELETE') removed.add(path);
  return request(path,options);
 };
 return {request:wrapped,mcp,resources,wait:async()=>{}};
}
test('cases cover exactly the four QA-14482 journeys',()=>expect(ids).toEqual([
 'mcp-app-sign-in-provider-readback-by-product',
 'mcp-app-workflow-catalog-retains-assistant-marker',
 'mcp-connector-empty-config-has-no-config-placeholders',
 'mcp-connector-picker-forgets-deleted-destination',
]));
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14482-mcp');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'sign-in-leaks'],[0,'http-sign-in-missing'],[0,'inventory-sign-in-count'],
 [1,'neighbor-workflows'],[1,'marker-lost'],[1,'every-workflow-assistant'],[1,'inventory-workflow-count'],
 [2,'blank-placeholder'],[2,'timeout-token-missing'],[2,'foreign-token'],[2,'http-config-dropped'],[2,'blank-config-null'],
 [3,'stale-picker'],[3,'stale-fresh'],[3,'sibling-dropped'],[3,'delete-ignored'],[3,'delete-200'],[3,'deleted-code']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();expect(result.diagnostic).toBeTruthy();
});
for(const index of [0,1,2,3]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
// Readbacks go out as the case's independent person; only fixtures are written by the owner.
for(const index of [0,1,2,3]) test(`AC-${index+1}: every HTTP readback runs as the independent person`,async()=>{
 const fixture=ports(),reads=[];
 const result=await exercise(index,{...fixture,request:async(path,options={})=>{if(options.as!=='writer') reads.push({path,as:options.as});return fixture.request(path,options);}});
 expect(result.status).toBe('passed');expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(read=>read.as!==httpPrincipal[index])).toEqual([]);
});
test('the picker is reopened in a fresh MCP session after the deletion',async()=>{
 const fixture=ports(),sessions=[];
 const result=await exercise(3,{...fixture,resources:async session=>{sessions.push(session);return fixture.resources(session);}});
 expect(result.status).toBe('passed');expect(sessions).toEqual(['same','same','fresh']);
});
