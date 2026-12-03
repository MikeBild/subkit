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
  await goal('http-setup-existing-teammate-resolves-without-invitation',
    'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md:84,91',
    'An existing eligible member is resolved as the personal approver, without issuing a new invitation.',async row=>{
    const email='fixture-approver@example.test';
    const user=await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
      email,display_name:'Synthetic approver',role:'member',invite:{},
    }},201);
    await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
    await put({approver:{kind:'self'}});
    const before=(await read()).approver;
    const reply=await put({approver:{kind:'teammate',email}});
    const after=(await read()).approver;
    row.actual={before,after,createdInvitation:reply.invitation!=null};
    assert.deepEqual(before,{kind:'self'});
    assert.equal(after.kind,'teammate');
    assert.equal(after.user_id,user.id);
    assert.equal(after.invitation,'member');
    assert.equal(after.can_approve,true);
    assert.deepEqual(after.missing_permissions,[]);
    assert.equal(row.actual.createdInvitation,false);
  });
  await goal('http-setup-service-slug-length-boundary',
    'apps/engine/src/api/operations/identity-setup.ts:123-128,147-148',
    'The setup API accepts an 80-character connector slug and rejects an 81-character replacement without changing the selection.',async row=>{
    const edge='a'.repeat(80);
    await put({services:[edge]});
    const before=(await read()).services;
    const denied=await api(route,{method:'PUT',key:owner,body:{services:[edge+'z']}});
    const after=(await read()).services;
    row.actual={before,after,rejected:{status:denied.status,code:denied.result?.code}};
    assert.deepEqual(before,[edge]);
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(after,before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
