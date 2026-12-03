import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const trace = () => randomBytes(16).toString('hex');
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
    headers: { 'x-trace-id': trace(), ...(body ? { 'content-type': 'application/json' } : {}),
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
  const client=new Client(base,'integration operator',admin,wire,trace);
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
  await goal('mcp-workflow-schedule-cron-edit-updates-next-fire',
    'apps/engine/src/api/operations/workflows.ts:291-299; apps/engine/src/api/operations/workflow-schedules.ts:343-360',
    'Editing the cron updates the upcoming run instant in an existing MCP session while preserving the bound schedule and timezone.',async row=>{
    const workflow=await ok(route,{...author,method:'POST',body:definition('cron-edit-readback',1)},201);
    const timezone='Asia/Kathmandu';
    const schedule=await ok('/v1/schedules',{...author,method:'POST',body:{
      workflow_id:workflow.id,cron:'0 8 1 1 *',timezone,execution_mode:'dev',input:{},
    }},201);
    const read=async()=>{
      const mcp=(await readTool('get_workflow',{id:workflow.id})).workflow.schedule;
      const http=(await ok(route+'/'+workflow.id,independent)).schedule;
      const view=({id,cron,timezone,next_fire_at,state})=>({id,cron,timezone,next_fire_at,state});
      return {mcp:view(mcp),http:view(http)};
    };
    const before=await read();
    await ok('/v1/schedules/'+schedule.id,{...author,method:'PUT',body:{cron:'30 9 1 1 *'}});
    const after=await read();
    row.actual={before,after};
    assert.deepEqual(before.mcp,before.http);
    assert.deepEqual(after.mcp,after.http);
    assert.equal(before.mcp.timezone,timezone);
    assert.equal(before.mcp.id,schedule.id);
    assert.match(before.mcp.next_fire_at,/-01-01T02:15:00\.000Z$/);
    assert.deepEqual(after.mcp,{...before.mcp,cron:'30 9 1 1 *',
      next_fire_at:new Date(Date.parse(before.mcp.next_fire_at)+90*60000).toISOString()});
  });
  await goal('mcp-workflow-list-accepts-larger-page-limit-than-http',
    'apps/engine/src/api/operations/workflows.ts:31-38,60-69,209-240',
    'MCP accepts the documented 1000-entry page limit. HTTP accepts 200 but rejects 201, with the catalog unchanged.',async row=>{
    const item=await ok(route,{...author,method:'POST',body:definition('page-limit-fixture',1)},201);
    const http=async limit=>api(route+'?'+new URLSearchParams({limit}),independent);
    const before=await http(200);
    const denied=await http(201);
    const mcp=await readTool('list_workflows',{limit:1000});
    const after=await http(200);
    const project=result=>({ids:result.items.map(x=>x.id).sort(),total:result.total});
    row.actual={before:project(before.result),after:project(after.result),mcp:project(mcp),
      rejected:{status:denied.status,code:denied.result?.code}};
    assert.equal(before.status,200);
    assert.equal(after.status,200);
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.ok(row.actual.before.ids.includes(item.id));
    assert.deepEqual(row.actual.after,row.actual.before);
    assert.deepEqual(row.actual.mcp,row.actual.before);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
