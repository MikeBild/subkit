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
  const seed=(slug,extra={})=>ok(endpoint,{...author,method:'POST',body:{
    slug,name:slug,driver:'http',auth_type:'none',environment:'dev',
    base_url:'https://supplier.example.test/'+slug,...extra,
  }},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return reply.data??reply;
  }
  const list=params=>ok(endpoint+'?'+new URLSearchParams(params),independent);
  await goal('integration-mcp-driver-precedes-key-classification',
    'packages/cli-core/src/engine-api/openapi.json:70770-70788',
    'A header-authenticated MCP integration is classified under MCP. Only the header-authenticated HTTP integration appears under keys.',async row=>{
    const mcp=await seed('qa-mcp-kind',{driver:'mcp',auth_type:'header',
      config:{mcp:{transport:'http',auth:{kind:'header'}}}});
    const key=await seed('qa-http-key-kind',{auth_type:'header'});
    const open=await seed('qa-http-open-kind');
    const fixture=new Set([mcp.id,key.id,open.id]);
    const ids=({items})=>items.map(x=>x.id).filter(id=>fixture.has(id)).sort();
    row.actual={mcp:ids(await list({kind:'mcp'})),key:ids(await list({kind:'key'})),
      all:ids(await readTool('list_connectors',{}))};
    assert.deepEqual(row.actual,{mcp:[mcp.id],key:[key.id],all:[mcp.id,key.id,open.id].sort()});
  });
  await goal('integration-catalog-category-order-keeps-uncategorized-last',
    'packages/cli-core/src/engine-api/openapi.json:70843-70872',
    'Grouping by category keeps uncategorized connectors at the end, even when an uncategorized connector sorts first by name.',async row=>{
    const other=await seed('aaa-uncategorized');
    const grouped=await seed('zzz-categorized',{category:'qa-ordering'});
    const fixture=new Set([other.id,grouped.id]);
    const ids=({items})=>items.map(x=>x.id).filter(id=>fixture.has(id));
    const byName=ids(await list({sort:'name',order:'asc'}));
    const byCategory=ids(await list({sort:'name',order:'asc',group_by:'category'}));
    const mcp=await readTool('list_connectors',{category:'qa-ordering'});
    row.actual={byName,byCategory,groupedMcp:ids(mcp)};
    assert.deepEqual(row.actual,{byName:[other.id,grouped.id],byCategory:[grouped.id,other.id],groupedMcp:[grouped.id]});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
