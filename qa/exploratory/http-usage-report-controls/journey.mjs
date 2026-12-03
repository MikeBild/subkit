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
  const route='/v1/stats/http';
  const day=86400000;
  const end=Date.now()-3600000;
  const iso=milliseconds=>new Date(milliseconds).toISOString();
  const params={bucket:'day',from:iso(end-day),to:iso(end)};
  const query=options=>route+'?'+new URLSearchParams(options);
  await goal('http-usage-report-discloses-retention-truncation',
    'packages/cli-core/src/engine-api/openapi.json:2231-2240,2673-2677; apps/engine/src/api/operations/stats-usage.ts:46-55',
    'An overlapping report declares its retention-adjusted start in both from and truncated_at.',async row=>{
    const recent=await ok(prefix+query(params),session);
    const retention=recent.quality.retention_days;
    assert.ok(Number.isInteger(retention)&&retention>0);
    const from=iso(end-(retention+2)*day);
    const wide={bucket:'year',from,to:params.to};
    const before=Date.now();
    const result=await ok(query(wide),{key:owner});
    const independent=await ok(prefix+query(wide),session);
    const after=Date.now();
    row.actual={retention,requested:wide,reported:{from:result.from,to:result.to,truncated_at:result.truncated_at},
      readback:{from:independent.from,to:independent.to,truncated_at:independent.truncated_at}};
    for(const observed of [row.actual.reported,row.actual.readback]){
      assert.equal(observed.from,observed.truncated_at);
      assert.ok(Date.parse(observed.from)>Date.parse(from));
      assert.ok(Date.parse(observed.from)>=before-retention*day-2000);
      assert.ok(Date.parse(observed.from)<=after-retention*day+2000);
      assert.equal(observed.to,wide.to);
    }
  });
  await goal('http-usage-report-two-dimension-grouping-recovery',
    'packages/cli-core/src/engine-api/openapi.json:53689-53720; apps/engine/src/api/operations/stats-usage.ts:31-42',
    'Three grouping dimensions are refused and the same report is available with two supported dimensions.',async row=>{
    const corrected=query({...params,group_by:'operation,outcome'});
    const before=await ok(prefix+corrected,session);
    const denied=await api(query({...params,group_by:'operation,outcome,platform'}),{key:owner});
    const recovered=await ok(corrected,{key:owner});
    const after=await ok(prefix+corrected,session);
    row.actual={status:denied.status,code:denied.result?.code,reason:denied.result?.details?.reason,
      window:{from:recovered.from,to:recovered.to},calls:recovered.totals.calls};
    assert.deepEqual([row.actual.status,row.actual.code,row.actual.reason],[400,'bad_request','group_by_too_many']);
    assert.deepEqual(row.actual.window,{from:params.from,to:params.to});
    assert.deepEqual(before,after);
    assert.deepEqual(recovered,after);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
