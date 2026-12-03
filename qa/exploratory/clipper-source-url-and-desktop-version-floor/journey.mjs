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

  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  await goal('clipper-http-relative-source-url-rejected-with-corrected-retry',
    'apps/engine/src/api/operations/intake-representation.ts:121-136; apps/engine/src/api/operations/intake.ts:457-466',
    'A relative source URL is rejected without creating an item. The corrected absolute URL is recorded as original provenance.',async row=>{
    const category='qa-source-address';
    const payload={...baseBody('Catalogue entry','Synthetic opening times'),category,source_url:'/guide/berlin'};
    const list=async()=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items.map(x=>x.id);
    const rejected=await post(payload);
    const empty=await list();
    const source_url='https://museum.example.test/guide/berlin';
    const corrected=await post({...payload,source_url});
    const detail=corrected.status===201?await reopen(corrected.result.id):null;
    row.actual={rejected:{status:rejected.status,code:rejected.result?.code},empty,status:corrected.status,
      source:detail?.original_snapshot.source_url,inventory:await list()};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(empty,[]);
    assert.equal(corrected.status,201);
    assert.equal(row.actual.source,source_url);
    assert.deepEqual(row.actual.inventory,[detail.id]);
  });
  await goal('desktop-http-zero-expected-version-is-invalid',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/operations/intake.ts:542-581',
    'Version zero is rejected by input validation. A corrected request with the initial positive version updates the note once.',async row=>{
    const item=await ok(route,{method:'POST',key:first.key,body:baseBody('Zeitplan · 東京','Synthetic initial note')},201);
    const project=({version,body})=>({version,body});
    const before=project(await reopen(item.id));
    const body='Überarbeiteter Termin · Café';
    const denied=await patch(item.id,{expected_version:0,body});
    const unchanged=project(await reopen(item.id));
    const corrected=await patch(item.id,{expected_version:before.version,body});
    const after=project(await reopen(item.id));
    row.actual={before,unchanged,after,status:corrected.status,rejected:{status:denied.status,code:denied.result?.code}};
    assert.equal(before.version,1);
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(unchanged,before);
    assert.equal(corrected.status,200);
    assert.deepEqual(after,{version:2,body});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
