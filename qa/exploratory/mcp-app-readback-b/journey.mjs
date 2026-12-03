import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'MCP with independent Engine HTTP readback', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');
let cookie, prefix, csrf;

async function http(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? '') + ' ' + String(out.result?.message ?? '').slice(0,200));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

try {
  const local = await http('/v1/identity/local-session', { method:'POST', headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  }, body:{device_id:randomUUID(),device_label:'Synthetic task catalog',owner:{name:'Fixture owner'}} });
  assert.equal(local.status,200);
  cookie = local.response.headers.getSetCookie()[0].split(';')[0];
  prefix = '/cockpit/i/' + local.result.installation_id + '/api';
  const session = {session:true};
  csrf = (await ok(prefix+'/v1/cockpit/bootstrap',session)).csrf_token;
  const owner = await ok(prefix+'/v1/identity/whoami',session);
  async function keyFor(id, name) {
    return (await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
      owner_kind:'user',owner_id:id,name,scopes:['*','mcp:authoring','mcp:admin'],
    }},201)).plaintext_key;
  }
  const author = {key:await keyFor(owner.id,'Fixture curator')};
  const reader = await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
    email:'knowledge-observer@example.test',display_name:'Independent knowledge reader',role:'admin',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
  assert.notEqual(owner.id,reader.id);
  const peer = {key:await keyFor(reader.id,'Independent knowledge reader')};
  const client = new Client(base,'Synthetic task operator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const {doc_proof,goals}=JSON.parse(readFileSync(env.QA_RESULTS+'/reservation.json','utf8'));
  const detail=id=>ok('/v1/apps/'+id,peer);
  const inventory=()=>ok('/v1/apps',peer);
  const mcp=id=>tool('get_app',{id});
  const setting=(name,value)=>ok('/v1/settings/'+name,value===undefined?author:{...author,method:'PUT',body:{value}});
  const ident=await ok('/v1/identity/whoami',peer);
  assert.ok(ident.tenant_slug);
  async function active(name,ready){
    const started=Date.now();
    while(Date.now()-started<25000){
      const current=await setting(name);
      if(ready(current.value))return;
      await new Promise(resolve=>setTimeout(resolve,750));
    }
    throw Error('Runtime setting did not activate: '+name);
  }
  const a='qa-stock-east', b='qa-stock-west', timezone='Asia/Kathmandu';
  const provider=id=>({protocol:'oidc_bearer',id,label:id,issuer_url:'https://example.test/'+id,jwks_uri:'https://example.test/'+id+'/jwks',
    audience:id,algorithms:['ES256'],required_claims:[{path:'tier',equals:'member'}],product_id:id,tenant_slug:ident.tenant_slug,reject_anonymous:true});
  const prior=await setting('products');
  const providers=await setting('auth.providers');
  const assistant=randomUUID(), neighbor=randomUUID();
  const config={...prior.value,[a]:{assistant_workflow_id:assistant,execution_environment:'dev',budget_bucket:'stock-east'},
    [b]:{assistant_workflow_id:neighbor,execution_environment:'dev',budget_bucket:'stock-west'}};
  await setting('products',config);
  await setting('auth.providers',[...providers.value,provider(a)]);
  await active('auth.providers',value=>value.some(x=>x.id===a&&x.tenant_slug===ident.tenant_slug));
  const conn=await ok('/v1/connectors',{...author,method:'POST',body:{
    slug:'stock-qa-fixture',name:'Stock QA synthetic receiver',driver:'http',
    environment:'dev',auth_type:'none',base_url:env.QA_RECEIVER,
  }},201);
  const flow=(id,slug,product,guard)=>ok('/v1/workflows',{...author,method:'POST',body:{
    id,slug,name:slug,product_id:product,required_caller_kind:'user',execution_privacy:'sensitive',
    input_schema:{type:'object',required:['unit'],properties:{unit:{type:'string'}}},
    steps:[{id:'meter',kind:'request',method:'GET',connector_id:conn.id,path:'/stock'},{id:'result',kind:'transform',language:'javascript',expression:'return {units:1};'}],
    ...(guard?{execution_guards:{caller_daily_limit:{bucket:'stock-east',limit:3,tz:timezone,unit:'stock',
      billable_steps:['meter'],max_metered:1,commit_when:'true'},input_bytes:{unit:40}}}:{}),
  }},201);
  const east=await flow(assistant,'qa-east-assistant',a,true);
  const eastExtra=await flow(randomUUID(),'qa-east-control',a,false);
  const west=await flow(neighbor,'qa-west-assistant',b,false);
  const list=await tool('list_apps',{});
  const httpList=await inventory();
  const eastDetail=await mcp(a), westDetail=await mcp(b);
  const eastHttp=await detail(a), westHttp=await detail(b);
  const select=(inventory,id)=>inventory.items.find(item=>item.id===id);
  const ids=items=>items.map(x=>x.id).sort();
  async function check(short,fn){
    const id='mcp-app-'+short;
    await goal(id,doc_proof[id],goals[id],fn);
  }
  await check('sign-in-provider-readback-by-product',async row=>{
    row.actual={east:ids(eastDetail.sign_in),west:ids(westDetail.sign_in),httpEast:ids(eastHttp.sign_in),httpWest:ids(westHttp.sign_in),
      inventory:[select(list,a).sign_in_count,select(list,b).sign_in_count]};
    assert.deepEqual(row.actual,{east:[a],west:[],httpEast:[a],httpWest:[],inventory:[1,0]});
  });
  await check('workflow-catalog-retains-assistant-marker',async row=>{
    const shape=item=>item.workflows.map(x=>[x.id,x.is_assistant]).sort();
    row.actual={east:shape(eastDetail),west:shape(westDetail),httpEast:shape(eastHttp),httpWest:shape(westHttp),
      counts:[select(list,a).workflow_count,select(list,b).workflow_count]};
    const expectedEast=[[east.id,true],[eastExtra.id,false]].sort(),expectedWest=[[west.id,true]];
    assert.deepEqual(row.actual,{east:expectedEast,west:expectedWest,httpEast:expectedEast,httpWest:expectedWest,counts:[2,1]});
  });
  await check('missing-sign-in-shows-next-action',async row=>{
    const find=item=>item.checks.find(x=>x.key==='sign_in_provider');
    row.actual={east:find(eastDetail),west:find(westDetail),http:find(westHttp),
      summary:select(list,b).failing_checks,httpSummary:select(httpList,b).failing_checks};
    assert.equal(row.actual.east.ok,true);
    assert.equal(row.actual.west.ok,false);
    assert.match(row.actual.west.next_action,/auth\.providers/);
    assert.deepEqual(row.actual.west,row.actual.http);
    assert.ok(row.actual.summary.includes('sign_in_provider'));
    assert.deepEqual(row.actual.summary,row.actual.httpSummary);
  });
  await check('new-app-users-start-empty',async row=>{
    row.actual={east:eastDetail.users,west:westDetail.users,inventory:select(list,a).users,independent:eastHttp.users};
    const empty={count:0,last_seen_at:null};
    assert.deepEqual(row.actual,{east:empty,west:empty,inventory:empty,independent:empty});
    assert.equal(select(list,a).sign_in_count,1);
  });
  await check('budget-day-follows-assistant-timezone',async row=>{
    const budget=eastDetail.budget_today;
    row.actual={budget,http:eastHttp.budget_today,neighbor:westDetail.budget_today,limit:eastDetail.settings.daily_limit};
    assert.deepEqual(budget,eastHttp.budget_today);
    assert.equal(budget.tz,timezone); assert.equal(budget.bucket,'stock-east');
    assert.equal(new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(budget.resets_at)),'00:00');
    assert.ok(Date.parse(budget.resets_at)>Date.now());
    assert.equal(westDetail.budget_today,null);
  });
  await check('displays-updated-budget-bucket',async row=>{
    const changed={...config,[a]:{...config[a],budget_bucket:'stock-east-next'}};
    await setting('products',changed);
    await active('products',value=>value[a]?.budget_bucket==='stock-east-next');
    const [fresh,direct,stable]=await Promise.all([mcp(a),detail(a),mcp(b)]);
    row.actual={before:eastDetail.settings.budget_bucket,after:fresh.settings.budget_bucket,direct:direct.settings.budget_bucket,neighbor:stable.settings.budget_bucket};
    assert.deepEqual(row.actual,{before:'stock-east',after:'stock-east-next',direct:'stock-east-next',neighbor:'stock-west'});
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
