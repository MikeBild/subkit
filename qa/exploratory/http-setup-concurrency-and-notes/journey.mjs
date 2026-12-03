import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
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
  report.http.push({ at: now(), path: new URL(path,base).pathname, query: new URL(path,base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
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
  },body:{device_id:randomUUID(),device_label:'Synthetic setup preferences',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const signedInOwner=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Setup preferences write key',
  }},201)).plaintext_key;
  const route='/v1/identity/me/setup';
  const put=body=>ok(route,{method:'PUT',key:owner,body});
  const read=()=>ok(prefix+route,session);
  const secondKey=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Second setup preference credential',
  }},201)).plaintext_key;
  await goal('http-setup-parallel-disjoint-preference-writes',
    'apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:161-169',
    'Two successful overlapping updates to distinct setup fields preserve both requested values.',async row=>{
    const pick=({timezone,notifications})=>({timezone,notifications});
    await put({timezone:'UTC',notifications:{mode:'immediately'}});
    const before=pick(await read());
    const desired={timezone:'Asia/Kathmandu',notifications:{mode:'daily_digest',at:'07:35'}};
    const [zone,schedule]=await Promise.all([
      api(route,{method:'PUT',key:owner,body:{timezone:desired.timezone}}),
      api(route,{method:'PUT',key:secondKey,body:{notifications:desired.notifications}}),
    ]);
    const after=pick(await read());
    row.actual={before,after,statuses:[zone.status,schedule.status]};
    assert.deepEqual(before,{timezone:'UTC',notifications:{mode:'immediately'}});
    assert.deepEqual(row.actual.statuses,[200,200]);
    assert.deepEqual(after,desired);
  });
  await goal('http-setup-notes-preference-survives-credential-change',
    'apps/engine/src/api/operations/identity-setup.ts:149-154,190-194,522',
    'The same account reads its saved learning preference through a different credential after turning it off and on.',async row=>{
    const independent=()=>ok(route,{key:secondKey});
    const initial=(await independent()).save_new_notes;
    await put({save_new_notes:false});
    const disabled=[(await independent()).save_new_notes,(await read()).save_new_notes];
    await put({save_new_notes:true});
    const enabled=[(await independent()).save_new_notes,(await read()).save_new_notes];
    row.actual={initial,disabled,enabled};
    assert.equal(initial,true);
    assert.deepEqual(disabled,[false,false]);
    assert.deepEqual(enabled,[true,true]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
