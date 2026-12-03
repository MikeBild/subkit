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
  await goal('mcp-template-unknown-vendor-returns-no-suggestion',
    'apps/engine/src/conversations/tools/suggest-connector-templates.ts:18-32,61-67',
    'An unmatched vendor yields an empty suggestion roster, while a known vendor still gives its template.',async row=>{
    const inventory=async()=>(await ok('/v1/connectors',independent)).items.map(x=>x.id).sort();
    const before=await inventory();
    const ask=async query=>{
      const reply=await call('suggest_connector_templates',{query,limit:1});
      const data=projection(reply);
      return {error:reply.protocol_error,suggested:data.suggested,slugs:data.templates?.map(x=>x.slug)};
    };
    const missing=await ask('Qzxvplmno');
    const known=await ask('Stripe');
    const catalog=await ok('/v1/connector-templates',independent);
    const after=await inventory();
    row.actual={missing,known,independentStripe:catalog.items.some(x=>x.slug==='stripe'),before,after};
    assert.deepEqual(missing,{error:false,suggested:false,slugs:[]});
    assert.deepEqual(known,{error:false,suggested:true,slugs:['stripe']});
    assert.equal(row.actual.independentStripe,true);
    assert.deepEqual(after,before);
  });
  await goal('mcp-workflow-unknown-slug-recovers-to-known-workflow',
    'apps/engine/src/api/operations/workflows.ts:291-314',
    'An unknown workflow slug returns workflow_not_found, then a known slug succeeds in the same session.',async row=>{
    const seed=await save('known-workflow-detail');
    const list=async()=> (await ok(route,independent)).items.map(x=>x.id).sort();
    const before=await list();
    const missing=await call('get_workflow',{slug:'qa-absent-workflow'});
    const found=await get({slug:seed.slug});
    const http=await item(seed.id);
    const after=await list();
    row.actual={error:projection(missing).error??missing.error_code,mcp:found.workflow.id,http:http.id,before,after};
    assert.equal(row.actual.error,'workflow_not_found');
    assert.equal(found.workflow.id,seed.id);
    assert.equal(http.id,seed.id);
    assert.ok(before.includes(seed.id));
    assert.deepEqual(after,before);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
