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
  report.http.push({ at: now(), path: new URL(path,base).pathname, method, status: response.status,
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
  await goal('http-notifications-clear-personal-timezone',
    docs+'reference-desktop-rules-schedules.en.md:85-87; '+docs+'notifications-and-quiet-hours.en.md:58-62,161-169',
    'A null personal time zone is saved for workspace inheritance without changing the daily summary or critical breakthrough.',async row=>{
    const notifications={mode:'daily_digest',at:'07:45'};
    const seeded=await put({notifications,timezone:'Asia/Kathmandu',critical_breakthrough:true});
    const before=slim(await read());
    const cleared=await put({timezone:null});
    const after=slim(await read());
    row.actual={seeded:seeded.status,cleared:cleared.status,before,after};
    assert.equal(seeded.status,200);
    assert.equal(before.timezone,'Asia/Kathmandu');
    assert.equal(cleared.status,200);
    assert.equal(after.timezone,null);
    assert.deepEqual(after.notifications,notifications);
    assert.equal(after.critical_breakthrough,true);
  });
  await goal('http-notifications-reject-duplicate-working-days',
    docs+'reference-desktop-rules-schedules.en.md:80-86; '+docs+'notifications-and-quiet-hours.en.md:157-158',
    'Each weekday is allowed at most once; a rejected duplicate update must leave the saved schedule unchanged.',async row=>{
    const notifications={mode:'working_hours',from:'09:15',to:'17:45',days:[2,4]};
    const valid=await put({notifications});
    const before=slim(await read());
    const rejected=await put({notifications:{...notifications,from:'10:30',days:[2,2]}});
    const after=slim(await read());
    row.actual={valid:valid.status,rejected:{http:rejected.status,code:rejected.result?.code},before,after};
    assert.equal(valid.status,200);
    assert.deepEqual(before.notifications,notifications);
    assert.deepEqual(row.actual.rejected,{http:400,code:'bad_request'});
    assert.deepEqual(after,before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
