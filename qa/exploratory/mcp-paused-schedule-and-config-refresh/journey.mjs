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
  await goal('mcp-workflow-reports-paused-schedule-without-reverting-trigger',
    'apps/engine/src/api/operations/workflows.ts:291-299; apps/engine/src/scheduler/trigger-bindings.ts:151-175',
    'Pausing a schedule keeps it as the effective trigger and marks it paused. Resuming restores its active state.',async row=>{
    const workflow=await ok(route,{...author,method:'POST',body:{
      ...definition('schedule-pause-readback',1),trigger:{kind:'request'},
    }},201);
    const schedule=await ok('/v1/schedules',{...author,method:'POST',body:{
      workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'Europe/Berlin',execution_mode:'dev',input:{},
    }},201);
    const change=paused=>ok('/v1/schedules/'+schedule.id,{...author,method:'PUT',body:{paused}});
    const read=async()=>{
      const mcp=(await readTool('get_workflow',{id:workflow.id})).workflow;
      const http=await ok(route+'/'+workflow.id,independent);
      const view=({effective_trigger,schedule})=>({effective_trigger,id:schedule?.id,paused:schedule?.paused});
      return {mcp:view(mcp),http:view(http)};
    };
    const before=await read();
    await change(true);
    const paused=await read();
    await change(false);
    const resumed=await read();
    row.actual={before,paused,resumed};
    function expected(isPaused) {
      const view={effective_trigger:{kind:'schedule',source:'binding',state:isPaused?'paused':'active'},
        id:schedule.id,paused:isPaused};
      return {mcp:view,http:view};
    }
    assert.deepEqual(before,expected(false));
    assert.deepEqual(paused,expected(true));
    assert.deepEqual(resumed,expected(false));
  });
  await goal('mcp-connector-config-placeholder-refresh-after-edit',
    'apps/engine/src/api/operations/connectors.ts:368-377,401-427; apps/engine/src/llm/substitution/resolver.ts:205-227',
    'An existing MCP session reflects a newly saved connector configuration path and retains previously configured paths.',async row=>{
    const slug='config-refresh';
    const endpoint='/v1/connectors';
    const config={timeout_ms:4000};
    const saved=await ok(endpoint,{...author,method:'POST',body:{
      slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test',config,
    }},201);
    const path=endpoint+'/'+saved.id;
    const read=async()=>(await readTool('get_connector',{id:saved.id})).placeholders.config.toSorted();
    const before=await read();
    const next={...config,max_retries:2};
    await ok(path,{...author,method:'PATCH',body:{config:next}});
    const after=await read();
    const http=await ok(path,independent);
    row.actual={before,after,config:http.config};
    const token=field=>'$'+'{connector.'+slug+'.config.'+field+'}';
    assert.deepEqual(before,[token('timeout_ms')]);
    assert.deepEqual(after,[token('max_retries'),token('timeout_ms')]);
    assert.deepEqual(http.config,next);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
