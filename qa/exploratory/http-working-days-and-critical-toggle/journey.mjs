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
  },body:{device_id:randomUUID(),device_label:'Synthetic notification settings',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const signedInOwner=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Notification preferences write key',
  }},201)).plaintext_key;
  const route='/v1/identity/me/setup';
  const put=body=>ok(route,{method:'PUT',key:owner,body});
  const snapshot=async()=>{
    const {notifications,timezone,critical_breakthrough}=await ok(prefix+route,session);
    return {notifications,timezone,critical_breakthrough};
  };
  const custom={mode:'working_hours',from:'22:30',to:'06:15',days:[6,7]};
  await goal('http-notifications-omitted-working-days-default-to-weekdays',
    'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md:85',
    'Replacing a working-hours schedule without days restores Monday to Friday and saves the supplied hours.',async row=>{
    await put({notifications:custom});
    const before=await snapshot();
    const replacement={mode:'working_hours',from:'09:15',to:'17:45'};
    await put({notifications:replacement});
    const after=await snapshot();
    row.actual={before,after};
    assert.deepEqual(before.notifications,custom);
    assert.deepEqual(after.notifications,{...replacement,days:[1,2,3,4,5]});
  });
  await goal('http-notifications-disable-critical-breakthrough-keeps-schedule',
    'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md:85-87; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:163',
    'Turning critical breakthrough off changes only the toggle and retains the working-hours schedule and personal timezone.',async row=>{
    await put({notifications:custom,timezone:'Asia/Kathmandu',critical_breakthrough:true});
    const before=await snapshot();
    await put({critical_breakthrough:false});
    const after=await snapshot();
    row.actual={before,after};
    assert.deepEqual(before,{notifications:custom,timezone:'Asia/Kathmandu',critical_breakthrough:true});
    assert.deepEqual(after,{...before,critical_breakthrough:false});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
