import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/intake/items';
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
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP intake',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});


  await goal('clipper-http-empty-publication-can-be-omitted-on-retry',
    'apps/engine/src/api/operations/intake-representation.ts:121-136',
    'An empty publication label is rejected. Omitting the optional field allows capture with the source preserved.',async row=>{
    const category='qa-publication-omission';
    const source_url='https://museum.example.test/collection';
    const payload={...baseBody('Annual collection','Synthetic exhibition announcements'),category,source_url};
    const list=async()=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items.map(x=>x.id);
    const rejected=await post({...payload,published_at:''});
    const empty=await list();
    const accepted=await post(payload);
    const item=accepted.status===201?await reopen(accepted.result.id):null;
    row.actual={rejected:{status:rejected.status,code:rejected.result?.code},empty,accepted:accepted.status,
      source:item?.original_snapshot.source_url,publication:item?.original_snapshot.published_at??null,ids:await list()};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(empty,[]);
    assert.equal(accepted.status,201);
    assert.equal(row.actual.source,source_url);
    assert.equal(row.actual.publication,null);
    assert.deepEqual(row.actual.ids,[item.id]);
  });
  await goal('desktop-http-malformed-client-request-id-rejects-capture',
    'apps/engine/src/api/operations/intake-representation.ts:121-135; apps/engine/src/api/operations/intake.ts:457-466',
    'A request without a valid UUID produces no quick note. A corrected request stores exactly one note and its request ID.',async row=>{
    const category='qa-client-request-validation';
    const payload={...baseBody('Besprechung · 東京','Synthetic agenda note'),category};
    const list=async()=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items.map(x=>x.id);
    const denied=await post({...payload,client_request_id:'note-1'});
    const empty=await list();
    const accepted=await post(payload);
    const item=accepted.status===201?await reopen(accepted.result.id):null;
    row.actual={denied:{status:denied.status,code:denied.result?.code},empty,accepted:accepted.status,
      requestId:item?.client_request_id,body:item?.body,ids:await list()};
    assert.deepEqual(row.actual.denied,{status:400,code:'bad_request'});
    assert.deepEqual(empty,[]);
    assert.equal(accepted.status,201);
    assert.equal(row.actual.requestId,payload.client_request_id);
    assert.equal(row.actual.body,payload.body);
    assert.deepEqual(row.actual.ids,[item.id]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
