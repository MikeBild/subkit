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
  await goal('http-usage-report-default-and-explicit-traffic-classes',
    'packages/cli-core/src/engine-api/openapi.json:2240-2250,53581-53601; apps/engine/src/api/operations/stats-usage.ts:21-28',
    'A default report identifies organic traffic, and an explicit filter identifies the selected synthetic and internal classes.',async row=>{
    const byDefault=await ok(query(params),{key:owner});
    const selected={...params,traffic_class:'synthetic,internal'};
    const explicit=await ok(query(selected),{key:owner});
    const independent=await ok(prefix+query(selected),session);
    row.actual={default:byDefault.traffic_class,explicit:explicit.traffic_class,
      independent:independent.traffic_class,window:{from:explicit.from,to:explicit.to}};
    assert.deepEqual(row.actual,{default:['organic'],explicit:['synthetic','internal'],
      independent:['synthetic','internal'],window:{from:params.from,to:params.to}});
    assert.deepEqual(explicit.totals,independent.totals);
  });
  await goal('http-usage-report-refuses-fully-expired-interval',
    'packages/cli-core/src/engine-api/openapi.json:2673-2677,53708-53728; apps/engine/src/api/operations/stats-usage.ts:46-55',
    'Fully expired data returns a retention error, while a valid interval with no traffic returns a report with zero calls.',async row=>{
    const valid=query(params);
    const before=await ok(prefix+valid,session);
    const retention=before.quality.retention_days;
    assert.ok(Number.isInteger(retention)&&retention>0);
    const expired={bucket:'day',from:iso(end-(retention+3)*day),to:iso(end-(retention+2)*day)};
    const denied=await api(query(expired),{key:owner});
    const after=await ok(prefix+valid,session);
    row.actual={retention,expired,rejected:{status:denied.status,code:denied.result?.code,
      reason:denied.result?.details?.reason},validCalls:after.totals.calls};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request',reason:'from_before_retention_horizon'});
    assert.equal(row.actual.validCalls,0);
    assert.deepEqual(after,before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
