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
  const session={session:true};
  const identity=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:identity.id,name:'Workspace locale synthetic write key',
  }},201)).plaintext_key;
  const patch=body=>api('/v1/identity/workspace',{method:'PATCH',key:owner,body});
  const state=async()=>{
    const {tenant}=await ok(prefix+'/v1/cockpit/bootstrap',session);
    return {timezone:tenant.timezone, language:tenant.language, name:tenant.display_name};
  };
  await goal('http-workspace-timezone-rejects-unknown-zone',
    'apps/engine/src/api/operations/identity-workspace.ts:95-125,135-153',
    'A fractional-offset IANA timezone survives readback. An unknown replacement is rejected without overwriting workspace settings.', async row=>{
    const accepted=await patch({timezone:'Asia/Kathmandu'});
    const before=await state();
    const rejected=await patch({timezone:'Invalid/QA',display_name:'Rejected synthetic name'});
    const after=await state();
    row.actual={accepted:accepted.status,rejected:{http:rejected.status,code:rejected.result?.code},before,after};
    assert.equal(accepted.status,200);
    assert.equal(before.timezone,'Asia/Kathmandu');
    assert.deepEqual(row.actual.rejected,{http:422,code:'invalid_timezone'});
    assert.deepEqual(after,before);
  });
  await goal('http-workspace-language-preserves-other-settings',
    'apps/engine/src/api/workspace-schemas.ts:29-38; apps/engine/src/api/operations/identity-workspace.ts:121-153',
    'Changing the workspace language to the other supported setting preserves timezone and display name. An unsupported language is rejected.', async row=>{
    const before=await state();
    const language=before.language==='de'?'en':'de';
    const accepted=await patch({language});
    const saved=await state();
    const rejected=await patch({language:'zz',display_name:'Rejected language fixture'});
    const after=await state();
    row.actual={accepted:accepted.status,rejected:{http:rejected.status,code:rejected.result?.code},before,saved,after};
    assert.equal(accepted.status,200);
    assert.deepEqual(saved,{...before,language});
    assert.deepEqual(row.actual.rejected,{http:400,code:'bad_request'});
    assert.deepEqual(after,saved);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
