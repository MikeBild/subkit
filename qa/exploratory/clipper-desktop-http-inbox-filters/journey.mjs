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


  const collect=async (title,category,extra={})=>ok(route,{method:'POST',key:first.key,
    body:{...baseBody(title,'Synthetic inbox body'),category,...extra}},201);
  const query=params=>route+'?'+new URLSearchParams(params);
  const ids=result=>result.items.map(item=>item.id).sort();
  await goal('clipper-http-capture-filter-includes-restored-drafts',
    'packages/cli-core/src/engine-api/openapi.json:75210-75258',
    'The capture origin filter includes recovered and fresh source captures, and excludes notes without a source address.',async row=>{
    const category='qa-clipper-origin-filter';
    const restored=await collect('Recovered article',category,{source_url:'https://archive.example.test/recovered',
      original_snapshot:{origin:'restored_draft'}});
    const fresh=await collect('Fresh article',category,{source_url:'https://archive.example.test/fresh'});
    const note=await collect('Quick note',category);
    const captures=ids(await ok(query({category,origin:'capture'}),reader));
    const notes=ids(await ok(query({category,origin:'note'}),reader));
    const original=await reopen(restored.id);
    row.actual={captures,notes,restoredOrigin:original.original_snapshot.origin};
    assert.deepEqual(captures,[fresh.id,restored.id].sort());
    assert.deepEqual(notes,[note.id]);
    assert.equal(row.actual.restoredOrigin,'restored_draft');
  });
  await goal('desktop-http-invalid-inbox-state-recovers-with-corrected-filter',
    'packages/cli-core/src/engine-api/openapi.json:75210-75246; apps/engine/src/api/operations/intake.ts:61-70',
    'An unsupported state filter is refused instead of returning an unfiltered inbox. A corrected filter returns the original quick note.',async row=>{
    const category='qa-note-state-filter';
    const note=await collect('Synthetic query recovery note',category);
    const before=await reopen(note.id);
    const rejected=await api(query({category,origin:'note',state:'reviewed'}),{key:first.key});
    const corrected=ids(await ok(query({category,origin:'note',state:'collected'}),reader));
    const after=await reopen(note.id);
    row.actual={rejected:{status:rejected.status,code:rejected.result?.code},corrected,
      before:{state:before.state,version:before.version},after:{state:after.state,version:after.version}};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(corrected,[note.id]);
    assert.equal(before.state,'collected');
    assert.deepEqual(row.actual.after,row.actual.before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
