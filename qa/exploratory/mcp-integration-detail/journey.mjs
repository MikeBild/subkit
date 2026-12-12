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
  const save=slug=>ok(route,{...author,method:'POST',body:definition(slug,1)},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;
  const patch=(id,body)=>ok(route+'/'+id+'/metadata',{...author,method:'PATCH',body});
  const item=id=>ok(route+'/'+id,independent);

  const get=async args=>{
    const reply=await call('get_workflow',args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  };
  await goal('mcp-workflow-declared-schedule-is-unbound',
    'apps/engine/src/api/operations/workflows.ts:291-299; apps/engine/src/scheduler/trigger-bindings.ts:152-175',
    'A declared schedule without a binding is reported as declared_unbound while an ordinary workflow has a request trigger.',async row=>{
    const base=await save('trigger-default-control');
    const scheduled=await ok(route,{...author,method:'POST',body:{
      ...definition('trigger-declared-schedule',1),trigger:{kind:'schedule',cron:'0 7 * * *',tz:'Europe/Berlin'},
    }},201);
    const initial=await item(scheduled.id);
    row.initialTrigger=initial.effective_trigger;
    assert.deepEqual(row.initialTrigger,{kind:'schedule',source:'binding',state:'active'});
    assert.ok(initial.schedule?.id);
    await ok('/v1/schedules/'+initial.schedule.id,{...author,method:'DELETE'});
    const declared=(await get({id:scheduled.id})).workflow;
    const control=(await get({id:base.id})).workflow;
    const http=await item(scheduled.id);
    row.actual={declared:declared.effective_trigger,binding:declared.schedule,http:http.effective_trigger,control:control.effective_trigger};
    assert.deepEqual(row.actual.declared,{kind:'schedule',source:'definition',state:'declared_unbound'});
    assert.equal(row.actual.binding,null);
    assert.equal(http.schedule,null);
    assert.deepEqual(row.actual.http,row.actual.declared);
    assert.equal(row.actual.control.kind,'request');
  });
  await goal('mcp-connector-rename-retains-identity',
    'apps/engine/src/connectors/types.ts:169-183; apps/engine/src/api/operations/connectors.ts:338-392,401-427',
    'Renaming a synthetic connector changes its display name across MCP and HTTP while retaining its connector ID and slug.',async row=>{
    const endpoint='/v1/connectors';
    const seed=await ok(endpoint,{...author,method:'POST',body:{slug:'synthetic-supplier',name:'Synthetic baseline',
      driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test'}},201);
    const inspect=async()=>{
      const reply=await call('get_connector',{id:seed.id});
      assert.equal(reply.protocol_error,false);
      return projection(reply).connector;
    };
    const before=await inspect();
    const target='Lieferung Zürich · 東京';
    await ok(endpoint+'/'+seed.id,{...author,method:'PATCH',body:{name:target}});
    const after=await inspect();
    const http=await ok(endpoint+'/'+seed.id,independent);
    const view=x=>({name:x.display_name,id:x.id,slug:x.slug});
    row.actual={before:view(before),after:view(after),http:view(http)};
    assert.equal(row.actual.before.name,'Synthetic baseline');
    assert.deepEqual(row.actual.after,{id:seed.id,slug:seed.slug,name:target});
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
