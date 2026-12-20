import assert from 'node:assert/strict';
export const ids=[
 'integration-disabled-connectors-excluded-from-unhealthy-inventory',
 'integration-environment-filter-selects-independent-mcp-detail',
 'knowledge-mcp-reader-matches-category-to-http-catalog',
 'mcp-app-budget-day-follows-assistant-timezone',
];
export const expected=[
 'HTTP enabled=false lists the disabled connector, enabled=false with health=not_ok returns no items and total 0, and MCP list_connectors still lists the connector.',
 'HTTP environment=prod lists only the production connector, environment=dev only the development peer, and MCP get_connector reports environment prod for it.',
 'The advertised MCP list_knowledge_sources tool accepts a category; its selection has the same source IDs, categories and descriptions as HTTP, and the unrelated category returns only its own source.',
 'MCP get_app and HTTP GET /v1/apps/{id} report the same budget_today: the guard bucket, the assistant time zone, the local day in that zone and resets_at at the next local midnight; an app without a guard has no budget.',
];
export const timezone='Asia/Kathmandu';
// The independent HTTP person who reads each case back: the member reader, or the administrator the budget journey names.
export const httpPrincipal=['reader','reader','reader','admin'];
const keys=items=>items.map(row=>row.id);
const sorted=list=>[...list].sort();
const localDay=(at,tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
const localClock=(at,tz)=>new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(at));
const summary=rows=>rows.map(({id,category,description})=>({id,category,description})).sort((a,b)=>a.id.localeCompare(b.id));
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  assert.ok(a.ids.length>0&&a.ids.every(id=>typeof id==='string'&&id.length>0));
  assert.equal(new Set(a.ids).size,a.ids.length);
  const [target,peer,control]=a.ids;
  if(index===0) {
   assert.deepEqual(keys(a.disabled.items),[target],'enabled=false must list the disabled connector');
   assert.deepEqual(a.combined.items,[],'disabled and not_ok health must return no items');
   assert.equal(a.combined.total,0,'disabled and not_ok health must report total 0');
   assert.deepEqual(keys(a.mcp.items),[target],'MCP inventory must keep the disabled connector');
  } else if(index===1) {
   assert.deepEqual(keys(a.prod.items),[target],'environment=prod must select only the production connector');
   assert.deepEqual(keys(a.dev.items),[peer],'environment=dev must select only the development connector');
   assert.equal(a.detail.id,target);assert.equal(a.detail.environment,'prod','MCP detail must report the production environment');
  } else if(index===2) {
   const tool=a.tools.find(entry=>entry.name==='list_knowledge_sources');
   assert.ok(tool,'list_knowledge_sources must be advertised');
   assert.ok(tool.inputSchema?.properties?.category,'list_knowledge_sources must advertise a category argument');
   assert.deepEqual(sorted(keys(a.selected.sources)),sorted([target,peer]),'MCP category must select exactly its two sources');
   assert.deepEqual(summary(a.selected.sources),summary(a.http.items),'MCP and HTTP must agree on IDs, categories and descriptions');
   assert.ok(a.selected.sources.every(row=>row.category===a.category&&row.description==='Reference for '+a.names[row.id]));
   assert.deepEqual(keys(a.control.sources),[control],'the unrelated category must return only its own source');
  } else {
   const {budget,http,neighbor,before,after}=a;
   assert.ok(budget&&typeof budget==='object','MCP get_app must report budget_today');
   assert.deepEqual(budget,http,'MCP and HTTP must report the same budget_today');
   assert.equal(budget.bucket,a.bucket);assert.equal(budget.tz,timezone);
   assert.ok([localDay(before,timezone),localDay(after,timezone)].includes(budget.day),'budget day must be the local day in '+timezone);
   assert.equal(localClock(budget.resets_at,timezone),'00:00:00','resets_at must be local midnight in '+timezone);
   const resets=Date.parse(budget.resets_at);
   assert.ok(resets>Date.parse(before)&&resets-Date.parse(after)<=86400000,'resets_at must be the next local midnight');
   assert.equal(localDay(resets-1,timezone),budget.day,'resets_at must end the reported day');
   assert.equal(neighbor,null,'an app without a daily guard must report no budget');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected ports: Engine HTTP (as reader, writer or admin) and MCP (member or app administrator).
export async function exercise(index,{request,mcp,tools,now=()=>new Date().toISOString(),wait=ms=>new Promise(done=>setTimeout(done,ms))}) {
 const actual={ids:[]};
 const category='qa14473-'+index;
 const seed=async(slug,extra={})=>request('/v1/connectors',{method:'POST',as:'writer',body:{slug,name:slug,category,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test/'+slug,...extra}});
 const as=httpPrincipal[index];
 const list=extra=>request('/v1/connectors?'+new URLSearchParams({category,...extra}),{as});
 try {
  if(index===0) {
   const target=await seed('qa14473-disabled-health');actual.ids.push(target.id);
   await request('/v1/connectors/'+target.id+'/disable',{method:'POST',as:'writer'});
   actual.disabled=await list({enabled:'false'});
   actual.combined=await list({enabled:'false',health:'not_ok'});
   actual.mcp=await mcp('list_connectors',{category});
  } else if(index===1) {
   actual.ids.push((await seed('qa14473-prod-environment',{environment:'prod'})).id);
   actual.ids.push((await seed('qa14473-dev-environment',{environment:'dev'})).id);
   actual.prod=await list({environment:'prod'});
   actual.dev=await list({environment:'dev'});
   actual.detail=(await mcp('get_connector',{id:actual.ids[0]})).connector;
  } else if(index===2) {
   actual.category='qa14473-terminal-handbooks';
   const other='qa14473-stock-handbooks';
   actual.names={};
   const add=async(name,c)=>{const source=await request('/v1/knowledge-sources/inline',{method:'POST',as:'writer',body:{name,content:'Synthetic handbook.',category:c,description:'Reference for '+name}});actual.names[source.id]=name;actual.ids.push(source.id);};
   await add('Terminal routing guide',actual.category);
   await add('Terminal parking guide',actual.category);
   await add('Stock labeling guide',other);
   actual.tools=(await tools()).map(({name,inputSchema})=>({name,inputSchema}));
   actual.selected=await mcp('list_knowledge_sources',{category:actual.category});
   actual.control=await mcp('list_knowledge_sources',{category:other});
   actual.http=await request('/v1/knowledge-sources?'+new URLSearchParams({category:actual.category}),{as});
  } else {
   const east='qa14473-stock-east',west='qa14473-stock-west';
   actual.bucket='qa14473-east-bucket';
   const products=(await request('/v1/settings/products',{as:'writer'})).value??{};
   const assistant=crypto.randomUUID(),neighbor=crypto.randomUUID();
   await request('/v1/settings/products',{method:'PUT',as:'writer',body:{value:{...products,
    [east]:{assistant_workflow_id:assistant,execution_environment:'dev',budget_bucket:actual.bucket},
    [west]:{assistant_workflow_id:neighbor,execution_environment:'dev',budget_bucket:'qa14473-west-bucket'}}}});
   const connector=await request('/v1/connectors',{method:'POST',as:'writer',body:{slug:'qa14473-stock-receiver',name:'Synthetic stock receiver',driver:'http',environment:'dev',auth_type:'none',base_url:'https://receiver.example.test'}});
   const flow=(id,slug,product,guard)=>request('/v1/workflows',{method:'POST',as:'writer',body:{
    id,slug,name:slug,product_id:product,required_caller_kind:'user',execution_privacy:'sensitive',
    input_schema:{type:'object',required:['unit'],properties:{unit:{type:'string'}}},
    steps:[{id:'meter',kind:'request',method:'GET',connector_id:connector.id,path:'/stock'},{id:'result',kind:'transform',language:'javascript',expression:'return {units:1};'}],
    ...(guard?{execution_guards:{caller_daily_limit:{bucket:actual.bucket,limit:3,tz:timezone,unit:'stock',billable_steps:['meter'],max_metered:1,commit_when:'true'},input_bytes:{unit:40}}}:{}),
   }});
   actual.ids.push((await flow(assistant,'qa14473-east-assistant',east,true)).id,(await flow(neighbor,'qa14473-west-assistant',west,false)).id);
   // Settings activate asynchronously; wait only for the products setting to configure the app, not for the judged budget.
   for(let attempt=0;attempt<30;attempt++) {
    const probe=await request('/v1/apps/'+east,{as,raw:true});
    if(probe.status===200&&probe.result?.configured===true) break;
    await wait(1000);
   }
   actual.before=now();
   const detail=await mcp('get_app',{id:east});
   const http=await request('/v1/apps/'+east,{as});
   actual.neighbor=(await mcp('get_app',{id:west})).budget_today??null;
   actual.after=now();
   actual.budget=detail.budget_today??null;actual.http=http.budget_today??null;
   actual.configured=detail.configured;actual.limit=detail.settings?.daily_limit??null;
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
