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
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  const filter=async params=>(await ok(route+'?'+new URLSearchParams(params),reader)).items.map(item=>item.id).sort();
  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  await goal('clipper-http-capture-title-max-length',
    'apps/engine/src/api/operations/intake-representation.ts:121-136',
    'A 1000-character Unicode title is saved exactly. A 1001-character title is rejected without creating another clip.',async row=>{
    const title='Ö'.repeat(999)+'界';
    const collect=(title,slug)=>post({...baseBody(title,'Synthetic clip text'),source_url:'https://fixture.example.test/'+slug});
    const accepted=await collect(title,'title-limit');
    assert.equal(accepted.status,201);
    const before=await inventory();
    const rejected=await collect(title+'Z','title-over-limit');
    const after=await inventory();
    const saved=await reopen(accepted.result.id);
    row.actual={accepted:status(accepted),rejected:status(rejected),length:saved.title.length,exact:saved.title===title,before,after};
    assert.deepEqual(row.actual.rejected,{http:400,code:'bad_request'});
    assert.equal(row.actual.exact,true);
    assert.deepEqual(after,before);
  });
  await goal('desktop-http-delete-discards-only',
    'apps/engine/src/api/operations/intake.ts:815-852; apps/engine/src/knowledge/intake.ts:521-538',
    'Permanent deletion refuses a collected note, then removes it after discard while leaving the other note intact.',async row=>{
    const target=await post(baseBody('Synthetic deletion target','Disposable synthetic note'));
    const peer=await post(baseBody('Synthetic control note','Keep this synthetic note'));
    assert.equal(target.status,201);
    assert.equal(peer.status,201);
    const path=route+'/'+target.result.id;
    const remove=version=>api(prefix+path,{method:'DELETE',session:true,body:{expected_version:version}});
    const denied=await remove(target.result.version);
    const retained=await reopen(target.result.id);
    const discarded=await api(path,{method:'PATCH',key:first.key,body:{expected_version:retained.version,state:'discarded'}});
    const afterDiscard=await reopen(target.result.id);
    const deleted=await remove(afterDiscard.version);
    const missing=await api(path,reader);
    const remaining=await reopen(peer.result.id);
    row.actual={denied:status(denied),retained:retained.state,discarded:status(discarded),afterDiscard:afterDiscard.state,deleted:status(deleted),missing:status(missing),peer:remaining.id};
    assert.deepEqual(row.actual.denied,{http:409,code:'conflict'});
    assert.equal(retained.state,'collected');
    assert.equal(discarded.status,200);
    assert.equal(afterDiscard.state,'discarded');
    assert.equal(deleted.status,204);
    assert.equal(missing.status,404);
    assert.equal(remaining.id,peer.result.id);
    assert.equal(remaining.version,peer.result.version);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
