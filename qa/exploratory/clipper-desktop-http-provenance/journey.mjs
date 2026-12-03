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


  await goal('clipper-http-restored-draft-preserves-origin',
    'apps/engine/src/api/intake-schemas.ts:140-147 and apps/engine/src/api/operations/intake-representation.ts:11-22',
    'Reopening a recovered browser draft preserves its restored_draft origin and original source URL.',async row=>{
    const source_url='https://archive.example.test/restored';
    const restored=await post({...baseBody('Synthetic recovered draft','Recovered article'),
      source_url,original_snapshot:{origin:'restored_draft'}});
    assert.equal(restored.status,201);
    const fresh=await post({...baseBody('Synthetic fresh capture','Fresh article'),
      source_url:'https://archive.example.test/fresh'});
    assert.equal(fresh.status,201);
    const saved=await reopen(restored.result.id);
    const control=await reopen(fresh.result.id);
    row.actual={origin:saved.original_snapshot.origin,source:saved.original_snapshot.source_url,
      controlOrigin:control.original_snapshot.origin};
    assert.deepEqual(row.actual,{origin:'restored_draft',source:source_url,controlOrigin:'capture'});
  });
  await goal('desktop-http-editor-does-not-replace-quick-note-collector',
    'apps/engine/src/api/operations/intake-representation.ts:46-54,153-165',
    'Editing a quick note changes its working title while attribution still names the original collector.',async row=>{
    const created=await post(baseBody('Synthetic quick note','Initial note body'));
    assert.equal(created.status,201);
    const before=await reopen(created.result.id);
    const edited=await api(route+'/'+before.id,{method:'PATCH',key:observer.key,
      body:{expected_version:before.version,title:'Updated by teammate'}});
    assert.equal(edited.status,200);
    const after=await ok(route+'/'+before.id,{key:first.key});
    row.actual={before:before.collected_by,after:after.collected_by,title:after.title,
      versionChanged:after.version!==before.version,origin:after.original_snapshot.origin};
    const attribution={kind:'user',id:first.id};
    assert.deepEqual(row.actual,{before:attribution,after:attribution,title:'Updated by teammate',
      versionChanged:true,origin:'note'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
