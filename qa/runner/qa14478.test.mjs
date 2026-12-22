import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,ids,httpPrincipal} from '../mcp/qa14478/cases.mjs';
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 let products={},providers=[{protocol:'api_key',id:'api-key',label:'SubKit API key'}],stale=null;
 const workflows=[],connectors=[];
 const members=[{id:'u1'},{id:'u2'},{id:'u3'}];
 const visible=()=>[...new Set([...workflows.map(w=>w.product_id),...providers.filter(p=>p.product_id).map(p=>p.product_id)])];
 const view=(id,channel)=>{
  const settings=(stale&&channel==='mcp'&&id===stale.id?stale.settings:products[id])??null;
  const signIn=providers.filter(p=>p.product_id===id);
  const failing=signIn.length===0&&fault!=='sign-in-passes';
  const check={key:'sign_in_provider',ok:!failing,message:failing?'No sign-in provider carries product_id '+id:'1 sign-in provider carries product_id '+id,
   next_action:failing?(fault==='no-next-action'?null:fault==='vague-next-action'?'Fix the app':'Add an oidc_bearer provider with product_id '+id+' under auth.providers'):(fault==='next-action-on-pass'?'Nothing':null)};
  if(channel==='http'&&fault==='http-check-differs'&&failing) check.message='Different';
  const users={count:fault==='workspace-users-counted'?members.length:0,last_seen_at:fault==='last-seen-set'&&channel==='http'?'2026-12-20T00:00:00.000Z':null};
  return {id,configured:id in products,ready:fault==='ready-without-sign-in'?true:!failing,
   settings:settings&&{execution_environment:settings.execution_environment,budget_bucket:settings.budget_bucket,assistant_workflow:{id:settings.assistant_workflow_id},daily_limit:null},
   sign_in_count:signIn.length,users,checks:[check,{key:'execution_authority',ok:false,message:'No approval',next_action:'Approve'}]};
 };
 const summary=(id,channel)=>{const v=view(id,channel);const failing=v.checks.filter(c=>!c.ok).map(c=>c.key);
  return {id,configured:v.configured,ready:v.ready,settings:v.settings,sign_in_count:v.sign_in_count,users:fault==='inventory-users'&&channel==='mcp'?{count:1,last_seen_at:null}:v.users,
   failing_checks:fault==='summary-differs'&&channel==='http'?failing.slice(1):fault==='summary-omits'&&channel==='mcp'?failing.filter(k=>k!=='sign_in_provider'):failing};};
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture');
  if(url.pathname==='/v1/settings/products') {
   if(options.method==='PUT') {
    const next=options.body.value;
    for(const [id,entry] of Object.entries(next)) if(products[id]&&products[id].budget_bucket!==entry.budget_bucket&&fault==='mcp-stale') stale={id,settings:products[id]};
    if(fault==='neighbor-changed') for(const [id,entry] of Object.entries(next)) if(products[id]&&id.endsWith('west')) next[id]={...entry,budget_bucket:'moved'};
    if(fault==='edit-ignored'&&Object.keys(products).length) return {value:products};
    products={...next};
   }
   return {value:{...products}};
  }
  if(url.pathname==='/v1/settings/auth.providers') {if(options.method==='PUT') providers=[...options.body.value];return {value:[...providers]};}
  if(url.pathname==='/v1/identity/whoami') return {tenant_slug:'synthetic'};
  if(url.pathname==='/v1/identity/users') return url.searchParams.get('product_id')
   ?(fault==='app-user-listed'?{items:[members[0]],total:1}:{items:[],total:0}):{items:members,total:members.length};
  if(options.method==='POST'&&url.pathname==='/v1/connectors') {const row={...options.body,id:'c'+(connectors.length+1)};connectors.push(row);return row;}
  if(options.method==='POST'&&url.pathname==='/v1/workflows') {workflows.push(options.body);return {id:options.body.id};}
  if(url.pathname==='/v1/apps') return {items:visible().map(id=>summary(id,'http'))};
  if(url.pathname.startsWith('/v1/apps/')) {
   const id=url.pathname.split('/').pop();
   if(!visible().includes(id)) {if(options.raw) return {status:404,result:{code:'not_found'}};throw new Error('GET '+path+' HTTP 404');}
   const result=view(id,'http');
   if(fault==='http-stale'&&id.endsWith('east')&&result.settings?.budget_bucket?.endsWith('next')) result.settings.budget_bucket='qa14478-east';
   return options.raw?{status:200,result}:result;
  }
  throw new Error('unexpected '+path);
 };
 const mcp=async(name,args)=>{
  if(name==='get_app') return view(args.id,'mcp');
  if(name==='list_apps') return {items:visible().map(id=>summary(id,'mcp'))};
  throw new Error('unexpected tool '+name);
 };
 return {request,mcp,wait:async()=>{}};
}
test('cases cover exactly the three QA-14478 journeys',()=>expect(ids).toEqual([
 'mcp-app-displays-updated-budget-bucket',
 'mcp-app-missing-sign-in-shows-next-action',
 'mcp-app-new-app-users-start-empty',
]));
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14478-mcp');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'mcp-stale'],[0,'http-stale'],[0,'neighbor-changed'],[0,'edit-ignored'],
 [1,'sign-in-passes'],[1,'no-next-action'],[1,'vague-next-action'],[1,'http-check-differs'],[1,'ready-without-sign-in'],[1,'summary-differs'],[1,'summary-omits'],[1,'next-action-on-pass'],
 [2,'workspace-users-counted'],[2,'last-seen-set'],[2,'inventory-users'],[2,'app-user-listed']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();expect(result.diagnostic).toBeTruthy();
});
for(const index of [0,1,2]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
// Readbacks go out as the independent administrator; only fixtures are written by the owner.
for(const index of [0,1,2]) test(`AC-${index+1}: every HTTP readback runs as the independent administrator`,async()=>{
 const fixture=ports(),reads=[];
 const result=await exercise(index,{...fixture,request:async(path,options={})=>{if(options.as!=='writer') reads.push({path,as:options.as});return fixture.request(path,options);}});
 expect(result.status).toBe('passed');expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(read=>read.as!==httpPrincipal)).toEqual([]);
});
