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
  const endpoint='/v1/connectors';
  const seed=slug=>ok(endpoint,{...author,method:'POST',body:{
    slug,name:slug,driver:'http',auth_type:'none',environment:'dev',
    base_url:'https://supplier.example.test/'+slug,
  }},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;
  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  }
  await goal('mcp-operating-figures-follow-connector-enable-cycle',
    'packages/cli-core/src/engine-api/openapi.json:53365-53372,71146-71237',
    'The enabled connector count follows disable and enable operations and matches the HTTP figures.',async row=>{
    const target=await seed('status-target');
    const sample=async()=>({
      mcp:(await readTool('get_operating_figures',{window:'24h'})).connectors.enabled,
      http:(await ok(prefix+'/v1/stats/operating-figures?window=24h',session)).connectors.enabled,
    });
    const before=await sample();
    const disabled=await ok(endpoint+'/'+target.id+'/disable',{...author,method:'POST'});
    const off=await sample();
    const enabled=await ok(endpoint+'/'+target.id+'/enable',{...author,method:'POST'});
    const on=await sample();
    row.actual={before,off,on,enabledFlags:[disabled.enabled,enabled.enabled]};
    assert.equal(before.mcp,before.http);
    assert.ok(before.mcp>=1);
    assert.deepEqual(row.actual.enabledFlags,[false,true]);
    assert.deepEqual(off,{mcp:before.mcp-1,http:before.http-1});
    assert.deepEqual(on,before);
  });
  await goal('mcp-connector-detail-retires-deleted-integration',
    'packages/cli-core/src/engine-api/openapi.json:70990-71036,71108-71145; apps/engine/src/api/operations/connectors.ts:335-380',
    'Deleting a connector makes its detail unavailable in the same MCP session and leaves its sibling readable.',async row=>{
    const target=await seed('retired-supplier');
    const peer=await seed('retained-supplier');
    const before=(await readTool('get_connector',{id:target.id})).connector.id;
    const deleted=await api(endpoint+'/'+target.id,{...author,method:'DELETE'});
    const absent=await call('get_connector',{id:target.id});
    const independentAbsence=await api(endpoint+'/'+target.id,independent);
    const peerMcp=(await readTool('get_connector',{id:peer.id})).connector.id;
    const peerHttp=(await ok(endpoint+'/'+peer.id,independent)).id;
    row.actual={before,deleted:deleted.status,mcpError:projection(absent).error??absent.error_code,
      httpMissing:{status:independentAbsence.status,code:independentAbsence.result?.code},peerMcp,peerHttp};
    assert.deepEqual(row.actual,{before:target.id,deleted:204,mcpError:'connector_not_found',
      httpMissing:{status:404,code:'not_found'},peerMcp:peer.id,peerHttp:peer.id});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
