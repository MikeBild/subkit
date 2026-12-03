import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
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
  const client=new Client(base,'integration operator',admin,wire,()=>randomBytes(16).toString("hex"));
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
  await goal('mcp-workflow-removing-schedule-restores-request-trigger',
    'apps/engine/src/api/operations/workflows.ts:291-299; apps/engine/src/scheduler/trigger-bindings.ts:151-175',
    'Removing a bound schedule restores the original request declaration as the effective trigger.',async row=>{
    const workflow=await ok(route,{...author,method:'POST',body:{
      ...definition('schedule-removal-fixture',1),trigger:{kind:'request'},
    }},201);
    const schedule=await ok('/v1/schedules',{...author,method:'POST',body:{
      workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',execution_mode:'dev',input:{},
    }},201);
    const read=async()=>{
      const mcp=(await readTool('get_workflow',{id:workflow.id})).workflow;
      const http=await ok(route+'/'+workflow.id,independent);
      const project=x=>({trigger:x.effective_trigger,schedule:x.schedule?.id??null});
      return {mcp:project(mcp),http:project(http)};
    };
    const before=await read();
    await ok('/v1/schedules/'+schedule.id,{...author,method:'DELETE'});
    const after=await read();
    row.actual={before,after};
    assert.deepEqual(before.mcp,{trigger:{kind:'schedule',source:'binding',state:'active'},schedule:schedule.id});
    assert.deepEqual(after.mcp,{trigger:{kind:'request',source:'definition',state:'active'},schedule:null});
    assert.deepEqual(before.http,before.mcp);
    assert.deepEqual(after.http,after.mcp);
  });
  await goal('mcp-workflow-slug-rename-updates-existing-session-lookup',
    'apps/engine/src/api/operations/workflows.ts:291-329,379-401',
    'After a workflow slug changes, the existing MCP session finds the same workflow by the new slug and reports the old slug absent.',async row=>{
    const oldSlug='workflow-before-rename';
    const newSlug='workflow-after-rename';
    const workflow=await ok(route,{...author,method:'POST',body:definition(oldSlug,1)},201);
    const before=(await readTool('get_workflow',{slug:oldSlug})).workflow;
    await ok(route+'/'+workflow.id+'/metadata',{...author,method:'PATCH',body:{slug:newSlug}});
    const absent=await call('get_workflow',{slug:oldSlug});
    const after=(await readTool('get_workflow',{slug:newSlug})).workflow;
    const http=await ok(route+'/'+workflow.id,independent);
    const view=x=>({id:x.id,slug:x.slug,version:x.current_version_id});
    row.actual={before:view(before),after:view(after),http:view(http),oldError:projection(absent).error??absent.error_code};
    assert.equal(before.id,workflow.id);
    assert.equal(before.slug,oldSlug);
    assert.equal(row.actual.oldError,'workflow_not_found');
    assert.deepEqual(row.actual.after,{...row.actual.before,slug:newSlug});
    assert.deepEqual(row.actual.http,row.actual.after);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
