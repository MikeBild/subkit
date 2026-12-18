import {test,expect} from 'bun:test';
import {exercise,ids,timezone,httpPrincipal} from '../mcp/qa14473/cases.mjs';
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
const at='2026-11-27T10:00:00.000Z';
const budget={bucket:'qa14473-east-bucket',day:'2026-11-27',tz:timezone,resets_at:'2026-11-27T18:15:00.000Z',consumed:0,reserved:0,refusals_today:0};
function ports(fault) {
 const connectors=[],sources=[],products={};
 const guarded=new Set();
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture'),query=url.searchParams;
  if(options.method==='POST'&&url.pathname==='/v1/connectors') {const row={...options.body,id:'c'+(connectors.length+1),enabled:true,health_state:'ok'};connectors.push(row);return row;}
  if(options.method==='POST'&&url.pathname.endsWith('/disable')) {connectors.find(r=>url.pathname.includes(r.id)).enabled=false;return {};}
  if(url.pathname==='/v1/connectors') {
   let items=connectors.filter(r=>r.category===query.get('category'));
   if(query.get('enabled')) items=items.filter(r=>String(r.enabled)===query.get('enabled')&&fault!=='disabled-missing');
   if(query.get('health')==='not_ok') items=items.filter(r=>fault==='health-ignored'||r.health_state!=='ok');
   if(query.get('environment')) items=items.filter(r=>r.environment===query.get('environment')||fault==='environment-ignored');
   return {items,total:fault==='wrong-total'&&query.get('health')?1:items.length};
  }
  if(options.method==='POST'&&url.pathname==='/v1/knowledge-sources/inline') {const row={...options.body,id:'k'+(sources.length+1)};sources.push(row);return row;}
  if(url.pathname==='/v1/knowledge-sources') return {items:sources.filter(r=>r.category===query.get('category')).map(r=>({...r,description:fault==='http-description'?'Other':r.description}))};
  if(url.pathname==='/v1/settings/products') {if(options.method==='PUT') Object.assign(products,options.body.value);return {value:{...products}};}
  if(options.method==='POST'&&url.pathname==='/v1/workflows') {if(options.body.execution_guards) guarded.add(options.body.product_id);return {id:options.body.id};}
  if(url.pathname.startsWith('/v1/apps/')) {
   const id=url.pathname.split('/').pop();
   const result={id,configured:id in products,budget_today:guarded.has(id)?{...budget,...(fault==='http-budget'?{consumed:1}:{})}:null};
   return options.raw?{status:200,result}:result;
  }
  throw new Error('unexpected '+path);
 };
 const mcp=async(name,args)=>{
  if(name==='list_connectors') return {items:connectors.filter(r=>r.category===args.category&&(fault!=='mcp-hides-disabled'||r.enabled))};
  if(name==='get_connector') {const connector={...connectors.find(r=>r.id===args.id)};if(fault==='mcp-environment') connector.environment='dev';return {connector};}
  if(name==='list_knowledge_sources') {
   let rows=sources.filter(r=>r.category===args.category);
   if(fault==='category-ignored') rows=[...sources];
   if(fault==='mcp-description') rows=rows.map(r=>({...r,description:'Generated'}));
   return {sources:rows};
  }
  if(name==='get_app') {
   if(!guarded.has(args.id)) return {budget_today:fault==='neighbor-budget'?budget:null};
   const shift={'utc-day':{day:'2026-11-26',resets_at:'2026-11-28T00:00:00.000Z'},'utc-midnight':{resets_at:'2026-11-28T00:00:00.000Z'},
    'wrong-tz':{tz:'UTC'},'past-reset':{day:'2026-11-26',resets_at:'2026-11-26T18:15:00.000Z'},'skipped-day':{day:'2026-11-28',resets_at:'2026-11-28T18:15:00.000Z'}}[fault]??{};
   return {budget_today:fault==='no-budget'?null:{...budget,...shift}};
  }
  throw new Error('unexpected tool '+name);
 };
 const tools=async()=>fault==='no-category-argument'?[{name:'list_knowledge_sources',inputSchema:{properties:{}}}]:
  fault==='not-advertised'?[]:[{name:'list_knowledge_sources',inputSchema:{properties:{category:{type:'string'}}}}];
 return {request,mcp,tools,now:()=>at,wait:async()=>{}};
}
test('cases cover exactly the four QA-14473 journeys',()=>expect(ids).toEqual([
 'integration-disabled-connectors-excluded-from-unhealthy-inventory',
 'integration-environment-filter-selects-independent-mcp-detail',
 'knowledge-mcp-reader-matches-category-to-http-catalog',
 'mcp-app-budget-day-follows-assistant-timezone',
]));
for(const index of [0,1,2,3]) test(`AC-${index+1}: observed correct behavior passes`,async()=>{
 const result=await exercise(index,ports());
 expect(result.diagnostic).toBeUndefined();expect(result.status).toBe('passed');
});
const faults=[[0,'disabled-missing'],[0,'health-ignored'],[0,'wrong-total'],[0,'mcp-hides-disabled'],
 [1,'environment-ignored'],[1,'mcp-environment'],
 [2,'not-advertised'],[2,'no-category-argument'],[2,'category-ignored'],[2,'mcp-description'],[2,'http-description'],
 [3,'no-budget'],[3,'http-budget'],[3,'wrong-tz'],[3,'utc-day'],[3,'utc-midnight'],[3,'past-reset'],[3,'skipped-day'],[3,'neighbor-budget']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
});
for(const index of [0,1,2,3]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
// The receipt names one independent HTTP principal per case; every read must go out as exactly that person.
test('independent HTTP principals follow the journeys: member reader for AC-1..3, administrator for AC-4',()=>expect(httpPrincipal).toEqual(['reader','reader','reader','admin']));
for(const index of [0,1,2,3]) test(`AC-${index+1}: every HTTP readback runs as the named independent principal`,async()=>{
 const fixture=ports(),reads=[];
 const result=await exercise(index,{...fixture,request:async(path,options={})=>{if(options.as!=='writer') reads.push({path,as:options.as});return fixture.request(path,options);}});
 expect(result.status).toBe('passed');expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(read=>read.as!==httpPrincipal[index])).toEqual([]);
});
