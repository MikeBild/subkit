import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], attempts: [] };
import { Client } from '../mcp-member-task/client.mjs';
const trace = () => randomBytes(16).toString('hex');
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
  await goal('mcp-confirmation-report-empty-denominator-remains-null',
    'packages/cli-core/src/engine-api/openapi.json:1861-1870,1940-1964',
    'An interval with no turns reports zero asks and a null per-turn rate consistently across MCP and HTTP.',async row=>{
    const bounds={from:'2026-03-02T00:00:00Z',to:'2026-03-03T00:00:00Z'};
    const project=({confirmations})=>({asked:confirmations.asked,covered:confirmations.covered,
      ...confirmations.per_turn});
    const mcp=project(await readTool('get_operating_figures',bounds));
    const http=project(await ok(prefix+'/v1/stats/operating-figures?'+new URLSearchParams(bounds),session));
    row.actual={mcp,http};
    assert.deepEqual(mcp,{asked:0,covered:0,turns:0,turns_with_ask:0,asked_per_turn:null});
    assert.deepEqual(http,mcp);
  });
  await goal('integration-inventory-enabled-filters-partition-mcp-catalog',
    'packages/cli-core/src/engine-api/openapi.json:70750-70756,70789-70799; apps/engine/src/api/operations/connectors.ts:207-225',
    'The HTTP active and inactive views isolate the expected connector, while the unfiltered MCP catalog retains both.',async row=>{
    const active=await seed('qa-inventory-active');
    const inactive=await seed('qa-inventory-inactive');
    await ok(endpoint+'/'+inactive.id+'/disable',{...author,method:'POST'});
    const fixtures=new Set([active.id,inactive.id]);
    const ids=({items})=>items.map(item=>item.id).filter(id=>fixtures.has(id)).sort();
    const on=ids(await ok(endpoint+'?enabled=true',independent));
    const off=ids(await ok(endpoint+'?enabled=false',independent));
    const mcp=ids(await readTool('list_connectors',{}));
    row.actual={on,off,mcp};
    assert.deepEqual(on,[active.id]);
    assert.deepEqual(off,[inactive.id]);
    assert.deepEqual(mcp,[active.id,inactive.id].sort());
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
