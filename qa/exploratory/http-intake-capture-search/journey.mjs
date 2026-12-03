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

  await goal('clipper-http-capture-time-preserves-original',
    'apps/engine/src/api/operations/intake-representation.ts:10-20,121-136; apps/engine/src/api/operations/intake.ts:539-576',
    'Capture time remains in the immutable original when the clip title is edited later.',async row=>{
    const captured='2026-10-25T00:30:00.123Z';
    const created=await post({...baseBody('Synthetic clip','Original synthetic content'),captured_at:captured,
      source_url:'https://fixture.example.test/timestamp'});
    assert.equal(created.status,201);
    const before=await reopen(created.result.id);
    const edited=await patch(created.result.id,{expected_version:before.version,title:'Bearbeitet · 東京'});
    const after=await reopen(created.result.id);
    row.actual={status:edited.status,before:before.original_snapshot,after:after.original_snapshot,title:after.title};
    assert.equal(edited.status,200);
    assert.equal(before.original_snapshot.captured_at,captured);
    assert.deepEqual(after.original_snapshot,before.original_snapshot);
    assert.equal(after.title,'Bearbeitet · 東京');
  });
  await goal('desktop-http-mention-finds-literal-punctuation',
    'apps/engine/src/api/operations/intake.ts:72-75,401-435',
    'An encoded title substring with a plus sign and Unicode matches only the exact note title, case-insensitively.',async row=>{
    const target=await post(baseBody('Café + 東京','Synthetic target contents'));
    const control=await post(baseBody('Café 東京','Synthetic peer contents'));
    assert.equal(target.status,201);
    assert.equal(control.status,201);
    const search=async q=>ok(route+'/mentions?'+new URLSearchParams({q}),{key:first.key});
    const found=await search('CAFÉ + 東京');
    const absent=await search('CAFÉ ++ 東京');
    const saved=await reopen(target.result.id);
    row.actual={found:found.items.map(x=>x.id),absent:absent.items.map(x=>x.id),peer:control.result.id,title:saved.title};
    assert.deepEqual(row.actual.found,[target.result.id]);
    assert.deepEqual(row.actual.absent,[]);
    assert.equal(saved.title,'Café + 東京');
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
