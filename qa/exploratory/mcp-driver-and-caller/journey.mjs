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
    owner_kind:'user',owner_id:user.id,name:label+' fixture key',scopes:['*','mcp:read'],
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
  },body:{device_id:randomUUID(),device_label:'Synthetic MCP catalog reader',owner:{name:'Fixture owner'}}});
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
  async function call(mcp,name,args) {
    const reply=await mcp.call(name,args,{includeProtocolStatus:true});
    assert.equal(reply.protocol_error,false);
    return reply.data??reply;
  }
  await goal('mcp-connector-combines-driver-and-category',
    'apps/engine/src/api/operations/connectors.ts:78-91,207-227',
    'The connector catalog returns the intersection of the selected driver and category.',async row=>{
    const route='/v1/connectors';
    const category='qa-vendor-catalog';
    const seed=(slug,driver,block)=>ok(route,{...author,method:'POST',body:{
      slug,name:slug,driver,category:block,auth_type:'none',environment:'dev',
      base_url:'https://supplier.example.test',
    }},201);
    const target=await seed('matching-supplier','http',category);
    const sameCategory=await seed('graphql-supplier','graphql',category);
    const sameDriver=await seed('other-supplier','http','qa-other-catalog');
    const ids=result=>result.items.map(item=>item.id).sort();
    const list=async args=>ids(await call(client,'list_connectors',args));
    const args={category,driver:'http'};
    row.actual={
      category:await list({category}),driver:await list({driver:'http'}),combined:await list(args),
      http:ids(await ok(route+'?'+new URLSearchParams(args),independent)),
    };
    assert.deepEqual(row.actual.category,[target.id,sameCategory.id].sort());
    assert.ok(row.actual.driver.includes(sameDriver.id));
    assert.deepEqual(row.actual.combined,[target.id]);
    assert.deepEqual(row.actual.http,[target.id]);
  });
  await goal('mcp-whoami-distinguishes-two-workspace-members',
    'apps/engine/src/http/reference/mcp-clients.en.md:109; apps/engine/src/conversations/tools/engine-api/identity.ts:13-27',
    'Two signed-in MCP sessions identify their respective accounts inside the same workspace.',async row=>{
    const member=new Client(base,'synthetic workspace member',reader.key,wire,trace);
    await member.initialize();
    await member.refresh();
    const route='/v1/identity/whoami';
    const identity=async (mcp,key)=>{
      const result=await call(mcp,'whoami',{});
      const http=await ok(route,{key});
      return {mcp:{id:result.actor_id,tenant:result.tenant?.id},http:{id:http.id,tenant:http.tenant_id}};
    };
    const first=await identity(client,admin);
    const second=await identity(member,reader.key);
    row.actual={first,second};
    assert.deepEqual(first.mcp,first.http);
    assert.deepEqual(second.mcp,second.http);
    assert.equal(first.mcp.id,owner.id);
    assert.equal(second.mcp.id,reader.id);
    assert.notEqual(first.mcp.id,second.mcp.id);
    assert.equal(first.mcp.tenant,second.mcp.tenant);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
