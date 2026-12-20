import assert from 'node:assert/strict';
export const ids=[
 'mcp-app-sign-in-provider-readback-by-product',
 'mcp-app-workflow-catalog-retains-assistant-marker',
 'mcp-connector-empty-config-has-no-config-placeholders',
 'mcp-connector-picker-forgets-deleted-destination',
];
export const expected=[
 'MCP get_app and the independent HTTP GET /v1/apps/{id} list exactly the sign-in provider assigned to the chosen app and none for the neighbouring app without a provider; MCP list_apps and HTTP GET /v1/apps report sign_in_count 1 and 0.',
 'MCP get_app and the independent HTTP GET /v1/apps/{id} list the chosen app\'s two workflows with is_assistant true only for its configured assistant, the neighbouring app only its own assistant, and both inventories count 2 and 1 workflows.',
 'As a workspace member, MCP get_connector lists no config tokens for a connector without config and exactly ${connector.<slug>.config.timeout_ms} for the configured control; the independent member reader sees config {} and {timeout_ms: 4000} over HTTP.',
 'After a connector is deleted (204), the member\'s MCP resources/list in the same and in a freshly opened session no longer lists it while its sibling stays listed; the independent member reader gets 404 not_found for the deleted connector and 200 for the sibling.',
];
// The independent HTTP person who reads each case back: the administrator for the app cases, the member reader for the connector cases.
export const httpPrincipal=['admin','admin','reader','reader'];
// The MCP person of each case: the app administrator for the app cases, the workspace member for the connector cases.
export const mcpPrincipal=['appAdmin','appAdmin','member','member'];
const sorted=list=>[...list].sort();
const pairs=view=>(view?.workflows??[]).map(w=>[w.id,w.is_assistant]).sort((a,b)=>a[0].localeCompare(b[0]));
const providerIds=view=>sorted((view?.sign_in??[]).map(entry=>entry.id));
const row=(list,id)=>list?.items?.find(item=>item.id===id)??null;
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  if(index===0) {
   const want={east:[a.provider],west:[]};
   assert.deepEqual(a.mcp,want,'MCP get_app must list only the provider assigned to each app');
   assert.deepEqual(a.http,want,'independent HTTP GET /v1/apps/{id} must list only the provider assigned to each app');
   assert.deepEqual(a.inventory,{mcp:[1,0],http:[1,0]},'both inventories must count one provider for the chosen app and none for its neighbour');
  } else if(index===1) {
   const east=[[a.assistant,true],[a.extra,false]].sort((x,y)=>x[0].localeCompare(y[0])),west=[[a.neighborAssistant,true]];
   assert.deepEqual(a.mcp,{east,west},'MCP get_app must mark only the configured assistant and keep the neighbouring app apart');
   assert.deepEqual(a.http,{east,west},'independent HTTP GET /v1/apps/{id} must mark only the configured assistant and keep the neighbouring app apart');
   assert.deepEqual(a.counts,{mcp:[2,1],http:[2,1]},'both inventories must count 2 and 1 workflows');
  } else if(index===2) {
   assert.deepEqual(a.blank.mcp,[],'an unconfigured connector must list no config tokens');
   assert.deepEqual(a.configured.mcp,['${connector.'+a.configured.slug+'.config.timeout_ms}'],'the configured control must list exactly its timeout token');
   assert.deepEqual(a.blank.http,{},'HTTP must show the unconfigured connector without config');
   assert.deepEqual(a.configured.http,{timeout_ms:4000},'HTTP must show the control\'s timeout config');
  } else {
   assert.deepEqual(a.before,[true,true],'both connectors must appear in the picker before the deletion');
   assert.equal(a.deleted,204,'the deletion must answer 204');
   assert.deepEqual(a.after,[false,true],'the same MCP session must drop the deleted connector and keep its sibling');
   assert.deepEqual(a.reopened,[false,true],'a freshly opened MCP session must drop the deleted connector and keep its sibling');
   assert.deepEqual(a.http,{deleted:[404,'not_found'],sibling:200},'HTTP must answer 404 not_found for the deleted connector and 200 for its sibling');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// Poll a setup readback until it is ready; the last value is returned either way and judged by the caller.
async function until(probe,ready,wait,attempts=30) {
 let value;
 for(let attempt=0;attempt<attempts;attempt++) {
  value=await probe();
  if(ready(value)) return value;
  await wait(1000);
 }
 return value;
}
// I/O through injected ports: Engine HTTP (as a named principal), MCP tools and the MCP resource picker ('same' or 'fresh' session).
export async function exercise(index,{request,mcp,resources,wait=ms=>new Promise(done=>setTimeout(done,ms))}) {
 const actual={};
 const as=httpPrincipal[index];
 const tag='qa14482-'+index;
 try {
  if(index<2) {
   const east=tag+'-east',west=tag+'-west';
   const products=(await request('/v1/settings/products',{as:'writer'})).value??{};
   const entry=bucket=>({assistant_workflow_id:crypto.randomUUID(),execution_environment:'dev',budget_bucket:bucket});
   const config={[east]:entry(east),[west]:entry(west)};
   await request('/v1/settings/products',{method:'PUT',as:'writer',body:{value:{...products,...config}}});
   const connector=await request('/v1/connectors',{method:'POST',as:'writer',body:{slug:tag+'-receiver',name:'Synthetic receiver '+index,driver:'http',environment:'dev',auth_type:'none',base_url:'https://receiver.example.test'}});
   // Workflows of an app follow the onboarding guide: the product_id ties a workflow to the app, the products entry names its assistant.
   const flow=(id,slug,product)=>request('/v1/workflows',{method:'POST',as:'writer',body:{id,slug,name:slug,product_id:product,required_caller_kind:'user',execution_privacy:'sensitive',
    input_schema:{type:'object',required:['unit'],properties:{unit:{type:'string'}}},
    steps:[{id:'meter',kind:'request',method:'GET',connector_id:connector.id,path:'/stock'},{id:'result',kind:'transform',language:'javascript',expression:'return {units:1};'}]}});
   await flow(config[east].assistant_workflow_id,east+'-assistant',east);
   await flow(config[west].assistant_workflow_id,west+'-assistant',west);
   const configured=async id=>{const probe=await request('/v1/apps/'+id,{as,raw:true});return probe.status===200?probe.result:null;};
   if(index===0) {
    actual.provider=east+'-sign-in';
    const {tenant_slug}=await request('/v1/identity/whoami',{as:'writer'});
    const providers=(await request('/v1/settings/auth.providers',{as:'writer'})).value??[];
    await request('/v1/settings/auth.providers',{method:'PUT',as:'writer',body:{value:[...providers,{
     protocol:'oidc_bearer',id:actual.provider,label:'Synthetic east sign-in',issuer_url:'https://idp.example.test/'+east,
     jwks_uri:'https://idp.example.test/'+east+'/jwks',audience:east,algorithms:['ES256'],
     required_claims:[{path:'tier',equals:'member'}],product_id:east,tenant_slug,reject_anonymous:true}]}});
    // Settings activate asynchronously; wait only until both apps are configured and the provider is active.
    await until(()=>configured(east),view=>view?.configured===true&&(view.sign_in??[]).length>0,wait);
    await until(()=>configured(west),view=>view?.configured===true,wait);
   } else {
    Object.assign(actual,{assistant:config[east].assistant_workflow_id,neighborAssistant:config[west].assistant_workflow_id});
    actual.extra=(await flow(crypto.randomUUID(),east+'-control',east)).id;
    await until(()=>configured(east),view=>view?.configured===true,wait);
    await until(()=>configured(west),view=>view?.configured===true,wait);
   }
   const view={mcp:{east:await mcp('get_app',{id:east}),west:await mcp('get_app',{id:west})},
    http:{east:await request('/v1/apps/'+east,{as}),west:await request('/v1/apps/'+west,{as})}};
   const list={mcp:await mcp('list_apps',{}),http:await request('/v1/apps',{as})};
   const count=key=>Object.fromEntries(['mcp','http'].map(channel=>[channel,[row(list[channel],east)?.[key]??null,row(list[channel],west)?.[key]??null]]));
   const read=shape=>Object.fromEntries(['mcp','http'].map(channel=>[channel,{east:shape(view[channel].east),west:shape(view[channel].west)}]));
   if(index===0) Object.assign(actual,read(providerIds),{inventory:count('sign_in_count')});
   else Object.assign(actual,read(pairs),{counts:count('workflow_count')});
  } else if(index===2) {
   const seed=(slug,extra={})=>request('/v1/connectors',{method:'POST',as:'writer',body:{slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test/'+slug,...extra}});
   const blank=await seed(tag+'-empty-config'),control=await seed(tag+'-timeout-config',{config:{timeout_ms:4000}});
   const tokens=async id=>(await mcp('get_connector',{id})).placeholders?.config??null;
   const config=async id=>(await request('/v1/connectors/'+id,{as})).config??null;
   actual.blank={slug:blank.slug,mcp:await tokens(blank.id),http:await config(blank.id)};
   actual.configured={slug:control.slug,mcp:await tokens(control.id),http:await config(control.id)};
  } else {
   const connect=slug=>request('/v1/connectors',{method:'POST',as:'writer',body:{slug,name:'Synthetic '+slug,driver:'http',environment:'dev',auth_type:'none',base_url:'https://supplier.example.test/catalog'}});
   const removed=await connect(tag+'-removed'),kept=await connect(tag+'-kept');
   const uris=['connector://'+removed.id,'connector://'+kept.id];
   const pair=async session=>{const listed=new Set(await resources(session));return uris.map(uri=>listed.has(uri));};
   actual.before=await pair('same');
   actual.deleted=(await request('/v1/connectors/'+removed.id,{method:'DELETE',as:'writer',raw:true})).status;
   actual.after=await pair('same');
   actual.reopened=await pair('fresh');
   const gone=await request('/v1/connectors/'+removed.id,{as,raw:true});
   actual.http={deleted:[gone.status,gone.result?.code??null],sibling:(await request('/v1/connectors/'+kept.id,{as,raw:true})).status};
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
