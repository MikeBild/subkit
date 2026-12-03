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
  await goal('integration-environment-filter-selects-independent-mcp-detail',
    'packages/cli-core/src/engine-api/openapi.json:70760-70773 and apps/engine/src/api/operations/connectors.ts:335-391',
    'The production filter selects only the production integration, and MCP detail reports the same environment.',async row=>{
    const category='qa-environment-filter';
    const dev=await seed('qa-dev-environment',{category,environment:'dev'});
    const prod=await seed('qa-prod-environment',{category,environment:'prod'});
    const development=await list({category,environment:'dev'});
    const production=await list({category,environment:'prod'});
    const detail=(await readTool('get_connector',{id:prod.id})).connector;
    row.actual={dev:development.items.map(item=>item.id),prod:production.items.map(item=>item.id),
      detail:{id:detail.id,environment:detail.environment}};
    assert.deepEqual(row.actual,{dev:[dev.id],prod:[prod.id],detail:{id:prod.id,environment:'prod'}});
  });
  await goal('integration-catalog-category-counts-cover-full-inventory',
    'packages/cli-core/src/engine-api/openapi.json:31106-31144,70876-70900 and apps/engine/src/api/operations/connectors.ts:167-188',
    'A one-row integration page still returns complete category counts that agree with separate MCP lists.',async row=>{
    const north='qa-summary-north';
    const south='qa-summary-south';
    await seed('qa-summary-first',{category:north});
    await seed('qa-summary-second',{category:north});
    await seed('qa-summary-third',{category:south});
    const page=await list({limit:'1'});
    const read=async category=>(await readTool('list_connectors',{category})).items.length;
    const counts=Object.fromEntries(page.categories.filter(item=>[north,south].includes(item.category))
      .map(item=>[item.category,item.count]));
    row.actual={rows:page.items.length,counts,mcp:{[north]:await read(north),[south]:await read(south)}};
    assert.equal(row.actual.rows,1);
    assert.deepEqual(counts,{[north]:2,[south]:1});
    assert.deepEqual(row.actual.mcp,counts);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
