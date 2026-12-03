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

  await goal('clipper-http-encoded-source-link-roundtrips',
    'apps/engine/src/api/operations/intake-representation.ts:10-20,121-136; apps/engine/src/api/operations/intake.ts:418-434',
    'The stored clip and mention both return the exact encoded source address for reopening.',async row=>{
    const url='https://fixture.example.test/%E6%9D%B1%E4%BA%AC?tag=a%2Bb&tag=c%20d#part%202';
    const created=await post({...baseBody('QA encoded source','Synthetic article content'),source_url:url});
    assert.equal(created.status,201);
    const details=await reopen(created.result.id);
    const mentions=await ok(route+'/mentions?'+new URLSearchParams({id:created.result.id}),reader);
    row.actual={detail:details.original_snapshot.source_url,mention:mentions.items.map(x=>({id:x.id,url:x.source_url}))};
    assert.equal(row.actual.detail,url);
    assert.deepEqual(row.actual.mention,[{id:created.result.id,url}]);
  });
  await goal('desktop-http-stale-restore-keeps-note-discarded',
    'apps/engine/src/api/operations/intake.ts:539-588; apps/engine/src/api/operations/intake-representation.ts:155-170',
    'A stale restore returns 409 and leaves a note discarded. A fresh version restores the note to collected.',async row=>{
    const created=await post(baseBody('Synthetische Notiz · 東京','Saved note text'));
    assert.equal(created.status,201);
    const id=created.result.id;
    const discarded=await patch(id,{expected_version:created.result.version,state:'discarded'});
    assert.equal(discarded.status,200);
    const stale=await patch(id,{expected_version:created.result.version,state:'collected'});
    const saved=await reopen(id);
    const restored=await patch(id,{expected_version:saved.version,state:'collected'});
    const final=await reopen(id);
    row.actual={stale:status(stale),afterStale:saved.state,restored:status(restored),final:final.state};
    assert.deepEqual(row.actual.stale,{http:409,code:'conflict'});
    assert.equal(saved.state,'discarded');
    assert.equal(saved.version,discarded.result.version);
    assert.equal(restored.status,200);
    assert.equal(final.state,'collected');
    assert.equal(final.body,'Saved note text');
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
