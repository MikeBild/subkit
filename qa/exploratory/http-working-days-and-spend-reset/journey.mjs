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
  await goal('http-notifications-empty-working-days-keeps-schedule',
    'apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:45,161-169; apps/engine/src/api/operations/identity-setup.ts:49-64',
    'At least one working day is required. Rejection leaves the previously saved schedule intact.',async row=>{
    const schedule={mode:'working_hours',from:'13:25',to:'22:35',days:[7]};
    await put({notifications:schedule});
    const before=(await read()).notifications;
    const denied=await api(route,{method:'PUT',key:owner,body:{
      notifications:{...schedule,from:'09:15',days:[]},
    }});
    const after=(await read()).notifications;
    row.actual={before,after,rejected:{status:denied.status,code:denied.result?.code}};
    assert.deepEqual(before,schedule);
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(after,schedule);
  });
  await goal('http-setup-zero-monthly-spend-clears-workspace-limit',
    'apps/engine/src/api/operations/identity-setup.ts:155-162; apps/engine/src/api/operations/spend-limit.ts:20-41',
    'A zero monthly limit in setup clears the prior USD limit and restores unlimited workspace state.',async row=>{
    const budgetPath=prefix+'/v1/workspace/spend-limit';
    const snapshot=async()=>{
      const {limit_usd,state,currency}=await ok(budgetPath,session);
      return {limit_usd,state,currency};
    };
    await put({monthly_spend_usd:37.25});
    const configured=await snapshot();
    await put({monthly_spend_usd:0});
    const cleared=await snapshot();
    row.actual={configured,cleared};
    assert.deepEqual(configured,{limit_usd:37.25,state:'ok',currency:'USD'});
    assert.deepEqual(cleared,{limit_usd:null,state:'unlimited',currency:'USD'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
