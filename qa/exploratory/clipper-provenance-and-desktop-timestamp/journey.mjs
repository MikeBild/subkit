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

  await goal('clipper-http-rename-retains-author-and-publication',
    'apps/engine/src/api/operations/intake-representation.ts:121-136,155-162; apps/engine/src/api/operations/intake.ts:542-564',
    'Renaming a collected page leaves its author, publication text and captured title available as original provenance.',async row=>{
    const title='Archiv · Frühjahr';
    const renamed='Ausstellung · 東京';
    const source_author='Zoë 田中';
    const published_at='22. März 2026';
    const payload={...baseBody(title,'Synthetic exhibition programme'),source_url:'https://museum.example.test/spring',
      source_author,published_at};
    const item=await ok(route,{key:first.key,method:'POST',body:payload},201);
    const before=await reopen(item.id);
    const reply=await patch(item.id,{expected_version:before.version,title:renamed});
    const after=await reopen(item.id);
    const project=x=>({title:x.title,author:x.source_author,publication:x.published_at,url:x.source_url});
    row.actual={status:reply.status,workingTitle:after.title,before:project(before.original_snapshot),after:project(after.original_snapshot)};
    const expected={title,author:source_author,publication:published_at,url:payload.source_url};
    assert.equal(reply.status,200);
    assert.equal(after.title,renamed);
    assert.equal(after.version,before.version+1);
    assert.deepEqual(row.actual.before,expected);
    assert.deepEqual(row.actual.after,expected);
  });
  await goal('desktop-http-capture-time-requires-explicit-zone',
    'apps/engine/src/api/operations/intake-representation.ts:121-135; apps/engine/src/api/operations/intake.ts:457-466',
    'A local timestamp without a timezone is rejected without collecting a note. Retrying with UTC records the supplied instant.',async row=>{
    const category='qa-timestamp-retry';
    const payload={...baseBody('Zeitnotiz · 東京','Synthetic note at an explicit instant'),category,captured_at:'2026-11-25T12:15:00'};
    const inventory=async()=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items.map(x=>x.id);
    const denied=await post(payload);
    const afterDenied=await inventory();
    const utc=payload.captured_at+'Z';
    const corrected=await post({...payload,captured_at:utc});
    const saved=corrected.status===201?await reopen(corrected.result.id):null;
    row.actual={denied:{status:denied.status,code:denied.result?.code},afterDenied,
      corrected:corrected.status,saved:saved?.original_snapshot.captured_at,ids:await inventory()};
    assert.deepEqual(row.actual.denied,{status:400,code:'bad_request'});
    assert.deepEqual(afterDenied,[]);
    assert.equal(corrected.status,201);
    assert.equal(row.actual.saved,utc);
    assert.deepEqual(row.actual.ids,[saved.id]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
