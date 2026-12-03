import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  const from='2026-03-02T00:00:00.000Z';
  const to='2026-03-03T00:00:00.000Z';
  const query=(route,params)=>route+'?'+new URLSearchParams(params);
  await goal('http-operating-figures-explicit-bounds-override-preset',
    'packages/cli-core/src/engine-api/openapi.json:53377-53413',
    'Explicit reporting bounds take precedence over a preset supplied in the same request.',async row=>{
    const route='/v1/stats/operating-figures';
    const fixed=await ok(query(route,{window:'30d',from,to}),{key:owner});
    const independent=await ok(prefix+query(route,{from,to}),session);
    const preset=await ok(prefix+query(route,{window:'30d'}),session);
    row.actual={fixed:fixed.window,independent:independent.window,preset:preset.window};
    assert.notDeepEqual(row.actual.preset,{from,to});
    assert.deepEqual(row.actual.fixed,{from,to});
    assert.deepEqual(row.actual.independent,row.actual.fixed);
    assert.deepEqual(fixed.runs,independent.runs);
  });
  await goal('http-execution-stats-refuse-unrecognized-timezone',
    'packages/cli-core/src/engine-api/openapi.json:52707-52713,52819-52825 and apps/engine/src/api/stats/bucket-window.ts:69-73',
    'Execution statistics refuse an unrecognized time zone and accept a corrected IANA identifier.',async row=>{
    const route='/v1/stats/executions';
    const params={from,to,bucket:'day',fill:'none'};
    const reportPath=query(route,{...params,tz:'Asia/Kathmandu'});
    const before=await ok(prefix+reportPath,session);
    const rejected=await api(query(route,{...params,tz:'QA/Unknown'}),{key:owner});
    const recovery=await ok(reportPath,{key:owner});
    const after=await ok(prefix+reportPath,session);
    row.actual={rejected:{status:rejected.status,code:rejected.result?.code,
      reason:rejected.result?.details?.reason},timezone:recovery.tz,from:recovery.from,to:recovery.to};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request',reason:'tz_invalid'});
    assert.equal(recovery.tz,'Asia/Kathmandu');
    assert.deepEqual({from:recovery.from,to:recovery.to},{from,to});
    assert.deepEqual(after,before);
    assert.deepEqual(recovery,after);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
