import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], attempts: [] };
import { Client } from '../mcp-member-task/client.mjs';
const wire = [];
report.mcp = wire;
let cookie, prefix, csrf;
async function api(path, options = {}) {
  const { method = 'GET', body, key, session, headers, binary } = options;
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
}
async function identity(label) {
  const session = true;
  const user = await ok(prefix+'/v1/identity/users',{session,method:'POST',body:{
    email:label+'@example.test',display_name:label,role:'member',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
  return { id:user.id, key:(await ok(prefix+'/v1/identity/api-keys',{session,method:'POST',body:{
    owner_kind:'user',owner_id:user.id,name:label+' fixture key',
  }},201)).plaintext_key };
}
async function goal(id, contract, expected, check) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status='passed'; }
  catch(error) { row.error=String(error.message).slice(0,800); row.status=error.name==='AssertionError'?'failed':'inconclusive'; }
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic MCP workflow reader',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const owner=await ok(prefix+'/v1/identity/whoami',session);
  const admin=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',
    body:{owner_kind:'user',owner_id:owner.id,name:'Integration fixture author',scopes:['*','mcp:authoring','mcp:admin']},
  },201)).plaintext_key;
  const reader=await identity('independent-reader');
  assert.notEqual(owner.id,reader.id);
  const client=new Client(base,'integration operator',admin,wire);
  await client.initialize();
  await client.refresh();
  const independent={key:reader.key};
  const author={key:admin};
  const route='/v1/workflows';
  const definition=(slug,revision)=>({slug,name:slug,steps:[
    {kind:'transform',id:'out',language:'javascript',expression:'return '+revision+';'},
  ]});
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;

  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  }
  await goal('mcp-schedule-invalid-cron-keeps-bound-next-fire',
    'apps/engine/src/api/operations/workflow-schedules.ts:86-99,343-360; apps/engine/src/api/operations/workflows.ts:291-299',
    'A rejected cron edit preserves the bound schedule and next run shown via MCP. A corrected edit changes the cron.',async row=>{
    const workflow=await ok(route,{...author,method:'POST',body:definition('cron-validation-fixture',1)},201);
    const schedule=await ok('/v1/schedules',{...author,method:'POST',body:{
      workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',execution_mode:'dev',input:{},
    }},201);
    const path='/v1/schedules/'+schedule.id;
    const read=async()=>{
      const mcp=(await readTool('get_workflow',{id:workflow.id})).workflow.schedule;
      const http=(await ok(route+'/'+workflow.id,independent)).schedule;
      return {mcp,http};
    };
    const before=await read();
    const denied=await api(path,{...author,method:'PUT',body:{cron:'60 8 1 1 *'}});
    const unchanged=await read();
    await ok(path,{...author,method:'PUT',body:{cron:'30 8 1 1 *'}});
    const corrected=await read();
    row.actual={before,unchanged,corrected,rejected:{status:denied.status,code:denied.result?.code}};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(before.mcp,before.http);
    assert.deepEqual(unchanged,before);
    assert.deepEqual(corrected.mcp,corrected.http);
    assert.equal(corrected.mcp.id,schedule.id);
    assert.equal(corrected.mcp.cron,'30 8 1 1 *');
    assert.notEqual(corrected.mcp.next_fire_at,before.mcp.next_fire_at);
  });
  await goal('mcp-graphql-connector-detail-keeps-driver-and-url',
    'apps/engine/src/api/operations/connectors.ts:348-392',
    'The GraphQL connector detail identifies its driver and base URL, even beside an HTTP connector on the same host.',async row=>{
    const endpoint='/v1/connectors';
    const seed=(slug,driver,path)=>ok(endpoint,{...author,method:'POST',body:{
      slug,name:slug,driver,auth_type:'none',environment:'dev',base_url:'https://supplier.example.test'+path,
    }},201);
    const target=await seed('graphql-detail-fixture','graphql','/graphql');
    const peer=await seed('rest-detail-fixture','http','/catalog');
    const view=({id,driver,base_url})=>({id,driver,base_url});
    const read=async item=>({
      mcp:view((await readTool('get_connector',{id:item.id})).connector),
      http:view(await ok(endpoint+'/'+item.id,independent)),
    });
    const graph=await read(target);
    const rest=await read(peer);
    row.actual={graph,rest};
    assert.deepEqual(graph.mcp,{id:target.id,driver:'graphql',base_url:'https://supplier.example.test/graphql'});
    assert.deepEqual(rest.mcp,{id:peer.id,driver:'http',base_url:'https://supplier.example.test/catalog'});
    assert.deepEqual(graph.http,graph.mcp);
    assert.deepEqual(rest.http,rest.mcp);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
