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
  const slim=({notifications,timezone,critical_breakthrough,updated_at})=>({notifications,timezone,critical_breakthrough,updated_at});
  const docs='apps/engine/src/http/reference/';
  async function checkBoundary(row,field,valid,oversize){
    const accepted=await put({[field]:valid});
    const before=await read();
    const rejected=await put({[field]:oversize});
    const after=await read();
    row.actual={accepted:accepted.status,rejected:{http:rejected.status,code:rejected.result?.code},
      before:before[field],after:after[field],unchangedTimestamp:before.updated_at===after.updated_at};
    assert.equal(accepted.status,200);
    assert.deepEqual(before[field],valid);
    assert.deepEqual(row.actual.rejected,{http:400,code:'bad_request'});
    assert.deepEqual(after[field],before[field]);
    assert.equal(row.actual.unchangedTimestamp,true);
  }
  await goal('http-setup-first-job-boundary',
    docs+'reference-desktop-rules-schedules.en.md:88',
    'A 120-character first-job suggestion round-trips exactly; a 121-character replacement is rejected and preserves it.',async row=>{
    const firstJob='É'.repeat(119)+'界';
    await checkBoundary(row,'first_job',firstJob,firstJob+'Z');
  });
  await goal('http-setup-connector-suggestions-boundary',
    docs+'reference-desktop-rules-schedules.en.md:89',
    'A 50-slug service selection round-trips; a 51-slug replacement is rejected and preserves the previous selection.',async row=>{
    const services=Array.from({length:50},(_,i)=>'synthetic-service-'+String(i).padStart(2,'0'));
    await checkBoundary(row,'services',services,[...services,'synthetic-service-extra']);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
