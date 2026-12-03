import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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
  report.http.push({ at: now(), path, method, status: response.status,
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
  const member=await identity('notification-operator');
  const observer=await identity('notification-control');
  assert.notEqual(member.id,observer.id);
  async function readKey(label) {
    return (await ok(prefix+'/v1/identity/api-keys',{session:true,method:'POST',body:{
      owner_kind:'user',owner_id:member.id,name:label,
    }},201)).plaintext_key;
  }
  const otherKey=await readKey('independent readback');
  const route='/v1/identity/me/setup';
  const put=body=>api(route,{method:'PUT',body,key:member.key});
  const read=(key=otherKey)=>ok(route,{key});
  const snapshot=async()=>{
    const {first_job,services,notifications}=await read();
    return {first_job,services,notifications};
  };
  const baseline={first_job:'Prüfbericht · 東京',services:['stripe','github'],notifications:{mode:'daily_digest',at:'06:45'}};
  await goal('http-setup-clear-first-job-preserves-other-preferences',
    'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md:85-89; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:161-169',
    'Explicit null clears the first-job suggestion while the selected services and delivery schedule remain intact.',async row=>{
    const seeded=await put(baseline);
    const before=await snapshot();
    const updated=await put({first_job:null});
    const after=await snapshot();
    row.actual={seeded:seeded.status,updated:updated.status,before,after};
    assert.equal(seeded.status,200);
    assert.deepEqual(before,baseline);
    assert.equal(updated.status,200);
    assert.deepEqual(after,{...baseline,first_job:null});
  });
  await goal('http-setup-clear-connector-suggestions',
    'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md:88-89; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:161-169',
    'An empty service selection clears all connector suggestions while retaining the first-job suggestion and delivery schedule.',async row=>{
    const seeded=await put(baseline);
    const before=await snapshot();
    const updated=await put({services:[]});
    const after=await snapshot();
    row.actual={seeded:seeded.status,updated:updated.status,before,after};
    assert.equal(seeded.status,200);
    assert.deepEqual(before,baseline);
    assert.equal(updated.status,200);
    assert.deepEqual(after,{...baseline,services:[]});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
