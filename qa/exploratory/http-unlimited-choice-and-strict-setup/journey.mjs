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
  await goal('http-setup-explicit-unlimited-records-budget-choice',
    'apps/engine/src/api/operations/identity-setup.ts:155-162; apps/engine/src/api/operations/spend-limit.ts:49-57',
    'Saving zero as the monthly spend limit records an explicit budget choice while keeping unlimited state.',async row=>{
    const state=async()=>{
      const {limit_usd,state,limit_chosen}=await ok(prefix+'/v1/workspace/spend-limit',session);
      return {limit_usd,state,limit_chosen};
    };
    const before=await state();
    await put({monthly_spend_usd:0});
    const after=await state();
    row.actual={before,after};
    assert.deepEqual(before,{limit_usd:null,state:'unlimited',limit_chosen:false});
    assert.deepEqual(after,{...before,limit_chosen:true});
  });
  await goal('http-setup-rejects-unrecognized-field-before-applying-preference',
    'apps/engine/src/api/operations/identity-setup.ts:129-164',
    'The strict setup schema rejects an unrecognized field and preserves the prior valid preference.',async row=>{
    const original='Synthetic inventory reminder';
    const updated='Neue Liste · 東京';
    await put({first_job:original});
    const before=(await read()).first_job;
    const denied=await api(route,{method:'PUT',key:owner,body:{first_job:updated,time_zone:'Europe/Berlin'}});
    const after=(await read()).first_job;
    await put({first_job:updated,timezone:'Europe/Berlin'});
    const corrected=await read();
    row.actual={before,after,corrected:{first_job:corrected.first_job,timezone:corrected.timezone},
      rejected:{status:denied.status,code:denied.result?.code}};
    assert.equal(before,original);
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.equal(after,original);
    assert.deepEqual(row.actual.corrected,{first_job:updated,timezone:'Europe/Berlin'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
