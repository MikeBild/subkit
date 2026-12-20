import assert from 'node:assert/strict';
export const ids=[
 'mcp-app-displays-updated-budget-bucket',
 'mcp-app-missing-sign-in-shows-next-action',
 'mcp-app-new-app-users-start-empty',
];
export const expected=[
 'After the products setting moves only the edited app to a new budget bucket, reopening it with MCP get_app and the independent HTTP GET /v1/apps/{id} both show the new bucket, while the neighboring app keeps its bucket and settings unchanged in MCP and HTTP.',
 'For an app without a sign-in provider, MCP get_app reports the sign_in_provider check as failing with a message and a next action that names auth.providers, HTTP GET /v1/apps/{id} reports the same check, both inventories list sign_in_provider among its failing checks and the app is not ready; the sibling app with a provider passes that check without a next action.',
 'Right after an app is created, MCP get_app, MCP list_apps, HTTP GET /v1/apps/{id} and HTTP GET /v1/apps all report zero signed-in users and no last-seen time, and HTTP GET /v1/identity/users?product_id= lists nobody, although the workspace already has members who signed in.',
];
// Every judged readback goes through the independent HTTP administrator; fixtures are written by the workspace owner.
export const httpPrincipal='admin';
const empty={count:0,last_seen_at:null};
const check=(view,key)=>view?.checks?.find(row=>row.key===key)??null;
const row=(list,id)=>list?.items?.find(item=>item.id===id)??null;
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  if(index===0) {
   assert.equal(a.before.mcp,a.bucket,'MCP get_app must show the original bucket before the edit');
   assert.equal(a.before.http,a.bucket,'HTTP must show the original bucket before the edit');
   assert.equal(a.after.mcp,a.next,'reopened MCP get_app must show the edited bucket');
   assert.equal(a.after.http,a.next,'independent HTTP readback must show the edited bucket');
   assert.equal(a.neighbor.after.mcp?.budget_bucket,a.neighborBucket,'the neighboring app must keep its bucket in MCP');
   assert.equal(a.neighbor.after.http?.budget_bucket,a.neighborBucket,'the neighboring app must keep its bucket in HTTP');
   assert.deepEqual(a.neighbor.after.mcp,a.neighbor.before.mcp,'the neighboring app settings must not change in MCP');
   assert.deepEqual(a.neighbor.after.http,a.neighbor.before.mcp,'the neighboring app settings must not change in HTTP');
  } else if(index===1) {
   const {missing,http,present}=a;
   assert.ok(missing,'MCP get_app must report a sign_in_provider check for the app without a provider');
   assert.equal(missing.ok,false,'the sign_in_provider check must fail without a provider');
   assert.ok(typeof missing.message==='string'&&missing.message.length>0,'the failing check must explain itself');
   assert.ok(typeof missing.next_action==='string'&&missing.next_action.length>0,'the failing check must name a next action');
   assert.match(missing.next_action,/auth\.providers/,'the next action must point to auth.providers');
   assert.deepEqual(http,missing,'HTTP must report the same sign_in_provider check as MCP');
   assert.equal(a.ready.mcp,false,'an app without a sign-in provider must not be ready');
   assert.equal(a.ready.http,false,'HTTP must agree that the app is not ready');
   assert.ok(a.summary.mcp?.includes('sign_in_provider'),'MCP list_apps must list sign_in_provider among the failing checks');
   assert.deepEqual(a.summary.http,a.summary.mcp,'HTTP GET /v1/apps must list the same failing checks as MCP');
   assert.equal(present?.ok,true,'the app with a provider must pass the sign_in_provider check');
   assert.equal(present?.next_action,null,'a passing check has no next action');
   assert.ok(!a.summary.present?.includes('sign_in_provider'),'the app with a provider must not list sign_in_provider as failing');
  } else {
   assert.ok(a.members>0,'the workspace must already have members who signed in');
   assert.equal(a.configured,true,'the created app must be configured');
   assert.deepEqual(a.users,{mcp:empty,inventory:empty,http:empty,httpInventory:empty},'a new app must report zero users and no last-seen time on every channel');
   assert.deepEqual(a.appUsers,{total:0,items:[]},'the user list filtered by the new app must be empty');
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
// I/O through injected ports: Engine HTTP (as writer or the independent admin) and MCP (app administrator).
export async function exercise(index,{request,mcp,wait=ms=>new Promise(done=>setTimeout(done,ms))}) {
 const actual={};
 const as=httpPrincipal;
 const app=id=>request('/v1/apps/'+id,{as});
 // Setup probe: an app that is not active yet may answer 404, so the probe reads the raw response.
 const configured=async id=>{const probe=await request('/v1/apps/'+id,{as,raw:true});return probe.status===200?probe.result:null;};
 const products=async()=>(await request('/v1/settings/products',{as:'writer'})).value??{};
 const setProducts=value=>request('/v1/settings/products',{method:'PUT',as:'writer',body:{value}});
 const entry=bucket=>({assistant_workflow_id:crypto.randomUUID(),execution_environment:'dev',budget_bucket:bucket});
 // An app shows up once a workspace workflow carries its product ID (onboarding steps 2 to 5): create its assistant workflow.
 let connector;
 const assistant=async(product,config)=>{
  connector??=await request('/v1/connectors',{method:'POST',as:'writer',body:{slug:'qa14478-receiver-'+index,name:'Synthetic receiver '+index,driver:'http',environment:'dev',auth_type:'none',base_url:'https://receiver.example.test'}});
  return request('/v1/workflows',{method:'POST',as:'writer',body:{id:config.assistant_workflow_id,slug:product+'-assistant',name:product+' assistant',
   product_id:product,required_caller_kind:'user',execution_privacy:'sensitive',
   input_schema:{type:'object',required:['unit'],properties:{unit:{type:'string'}}},
   steps:[{id:'meter',kind:'request',method:'GET',connector_id:connector.id,path:'/stock'},{id:'result',kind:'transform',language:'javascript',expression:'return {units:1};'}]}});
 };
 try {
  if(index===0) {
   const east='qa14478-bucket-east',west='qa14478-bucket-west';
   Object.assign(actual,{app:east,neighborApp:west,bucket:'qa14478-east',next:'qa14478-east-next',neighborBucket:'qa14478-west'});
   const prior=await products();
   const config={...prior,[east]:entry(actual.bucket),[west]:entry(actual.neighborBucket)};
   await setProducts(config);
   await assistant(east,config[east]);await assistant(west,config[west]);
   // Settings activate asynchronously; wait only until both apps are configured.
   await until(()=>configured(west),view=>view?.configured===true,wait);
   await until(()=>configured(east),view=>view?.configured===true,wait);
   const opened=await mcp('get_app',{id:east});
   actual.before={mcp:opened.settings?.budget_bucket??null,http:(await app(east)).settings?.budget_bucket??null};
   actual.neighbor={before:{mcp:(await mcp('get_app',{id:west})).settings??null}};
   await setProducts({...(await products()),[east]:{...config[east],budget_bucket:actual.next}});
   // Reopen until the edit is visible or the activation window ends; the last view is judged.
   const reopened=await until(()=>mcp('get_app',{id:east}),view=>view?.settings?.budget_bucket===actual.next,wait);
   actual.after={mcp:reopened.settings?.budget_bucket??null,http:(await app(east)).settings?.budget_bucket??null};
   actual.neighbor.after={mcp:(await mcp('get_app',{id:west})).settings??null,http:(await app(west)).settings??null};
  } else if(index===1) {
   const east='qa14478-signin-east',west='qa14478-signin-west';
   Object.assign(actual,{withProvider:east,app:west});
   const {tenant_slug}=await request('/v1/identity/whoami',{as:'writer'});
   const providers=(await request('/v1/settings/auth.providers',{as:'writer'})).value??[];
   const config={[east]:entry('qa14478-signin-east'),[west]:entry('qa14478-signin-west')};
   await setProducts({...(await products()),...config});
   await assistant(east,config[east]);await assistant(west,config[west]);
   await request('/v1/settings/auth.providers',{method:'PUT',as:'writer',body:{value:[...providers,{
    protocol:'oidc_bearer',id:east,label:'Synthetic east sign-in',issuer_url:'https://idp.example.test/'+east,
    jwks_uri:'https://idp.example.test/'+east+'/jwks',audience:east,algorithms:['ES256'],
    required_claims:[{path:'tier',equals:'member'}],product_id:east,tenant_slug,reject_anonymous:true}]}});
   await until(()=>configured(east),view=>view?.configured===true&&view.sign_in_count===1,wait);
   await until(()=>configured(west),view=>view?.configured===true,wait);
   const missing=await mcp('get_app',{id:west}),present=await mcp('get_app',{id:east});
   const direct=await app(west);
   const list=await mcp('list_apps',{}),httpList=await request('/v1/apps',{as});
   actual.missing=check(missing,'sign_in_provider');actual.http=check(direct,'sign_in_provider');
   actual.present=check(present,'sign_in_provider');
   actual.ready={mcp:missing.ready??null,http:direct.ready??null};
   actual.summary={mcp:row(list,west)?.failing_checks??null,http:row(httpList,west)?.failing_checks??null,present:row(list,east)?.failing_checks??null};
  } else {
   const fresh='qa14478-users-new';
   actual.app=fresh;
   actual.members=(await request('/v1/identity/users',{as})).total??null;
   const config=entry('qa14478-users');
   await setProducts({...(await products()),[fresh]:config});
   await assistant(fresh,config);
   actual.configured=(await until(()=>configured(fresh),view=>view?.configured===true,wait))?.configured??null;
   const detail=await mcp('get_app',{id:fresh}),list=await mcp('list_apps',{});
   const direct=await app(fresh),httpList=await request('/v1/apps',{as});
   actual.users={mcp:detail.users??null,inventory:row(list,fresh)?.users??null,http:direct.users??null,httpInventory:row(httpList,fresh)?.users??null};
   const people=await request('/v1/identity/users?'+new URLSearchParams({product_id:fresh}),{as});
   actual.appUsers={total:people.total??null,items:(people.items??[]).map(person=>person.id)};
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
