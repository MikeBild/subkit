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
  await goal('http-workflow-quality-empty-interval-remains-numeric',
    'packages/cli-core/src/engine-api/openapi.json:2126-2171,53440-53513',
    'A window without runs or repairs returns numeric zero quality metrics and no failure reasons.',async row=>{
    const path=query('/v1/stats/quality',{from,to,bucket:'day'});
    const project=({one_shot,post_repair,failure_reasons})=>({one_shot,post_repair,failure_reasons});
    const first=project(await ok(path,{key:owner}));
    const readback=project(await ok(prefix+path,session));
    row.actual={first,readback};
    assert.deepEqual(first,{one_shot:{succeeded:0,failed:0,total:0,success_rate:0},
      post_repair:{successes:0,failures:0,success_rate:0},failure_reasons:[]});
    assert.deepEqual(readback,first);
  });
  await goal('http-operating-figures-reject-reversed-window-and-recover',
    'packages/cli-core/src/engine-api/openapi.json:53390-53435; apps/engine/src/api/operations/stats-operating-figures.ts:162',
    'Operating figures reject a reversed interval and accept its corrected explicit bounds.',async row=>{
    const route='/v1/stats/operating-figures';
    const good=query(route,{from,to});
    const before=await ok(prefix+good,session);
    const rejected=await api(query(route,{from:to,to:from}),{key:owner});
    const after=await ok(prefix+good,session);
    row.actual={before:before.window,after:after.window,rejected:{status:rejected.status,
      code:rejected.result?.code,reason:rejected.result?.details?.reason}};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request',reason:'window_invalid'});
    assert.deepEqual(row.actual.before,{from,to});
    assert.deepEqual(row.actual.after,row.actual.before);
    assert.deepEqual(after.runs,before.runs);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
