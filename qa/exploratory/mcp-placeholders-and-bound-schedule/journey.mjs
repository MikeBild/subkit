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
  const save=slug=>ok(route,{...author,method:'POST',body:definition(slug,1)},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;

  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  }
  await goal('mcp-connector-detail-lists-config-placeholders',
    'apps/engine/src/api/operations/connectors.ts:368-377; apps/engine/src/llm/substitution/resolver.ts:205-227',
    'Connector detail lists the base URL and saved non-secret configuration paths as placeholder tokens usable in workflow authoring.',async row=>{
    const endpoint='/v1/connectors';
    const slug='catalog-token-fixture';
    const base_url='https://supplier.example.test';
    const config={timeout_ms:4000};
    const create=(slug,settings)=>ok(endpoint,{...author,method:'POST',body:{
      slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url,config:settings,
    }},201);
    const target=await create(slug,config);
    const control=await create('catalog-no-config',{});
    const mcp=await readTool('get_connector',{id:target.id});
    const plain=await readTool('get_connector',{id:control.id});
    const http=await ok(endpoint+'/'+target.id,independent);
    const token=value=>'$'+'{connector.'+value+'}';
    row.actual={target:mcp.placeholders,control:plain.placeholders,http:{base_url:http.base_url,config:http.config}};
    assert.deepEqual(row.actual.http,{base_url,config});
    assert.deepEqual(mcp.placeholders,{url:token(slug+'.base_url'),credentials:[],
      config:[token(slug+'.config.timeout_ms')]});
    assert.deepEqual(plain.placeholders,{url:token('catalog-no-config.base_url'),credentials:[],config:[]});
  });
  await goal('mcp-workflow-bound-schedule-overrides-request-trigger',
    'apps/engine/src/api/operations/workflows.ts:291-299; apps/engine/src/scheduler/trigger-bindings.ts:151-175',
    'Binding an active schedule makes it the effective workflow trigger while the original request declaration remains intact.',async row=>{
    const workflow=await ok(route,{...author,method:'POST',body:{
      ...definition('scheduled-readback-fixture',1),trigger:{kind:'request'},
    }},201);
    const read=async()=>{
      const mcp=(await readTool('get_workflow',{id:workflow.id})).workflow;
      const http=await ok(route+'/'+workflow.id,independent);
      const project=x=>({effective:x.effective_trigger,declared:x.definition.trigger,schedule:x.schedule});
      return {mcp:project(mcp),http:project(http)};
    };
    const before=await read();
    const scheduled=await ok('/v1/schedules',{...author,method:'POST',body:{
      workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'Asia/Kathmandu',execution_mode:'dev',input:{},
    }},201);
    const after=await read();
    row.actual={before,after,scheduleId:scheduled.id};
    assert.deepEqual(before.mcp,{effective:{kind:'request',source:'definition',state:'active'},
      declared:{kind:'request'},schedule:null});
    assert.deepEqual(before.http,before.mcp);
    assert.deepEqual(after.mcp.effective,{kind:'schedule',source:'binding',state:'active'});
    assert.deepEqual(after.mcp.declared,before.mcp.declared);
    assert.equal(after.mcp.schedule.id,scheduled.id);
    assert.deepEqual(after.http,after.mcp);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
