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
  const stats='/v1/stats/executions';
  const url=(bucket,from,to,options={})=>stats+'?'+new URLSearchParams({bucket,from,to,...options});
  const points=result=>result.groups.flatMap(group=>group.buckets).map(item=>[item.ts,item.executions]);
  await goal('http-execution-stats-empty-window-fill-selection',
    'packages/cli-core/src/engine-api/openapi.json:52793-52805',
    'Default fill includes empty hours with zero counts, and fill=none omits all empty buckets.',async row=>{
    const from='2026-03-02T00:00:00Z';
    const to='2026-03-02T02:00:00Z';
    const reportUrl=url('hour',from,to);
    const filled=await ok(reportUrl,{key:owner});
    const readback=await ok(prefix+reportUrl,session);
    const sparse=await ok(prefix+url('hour',from,to,{fill:'none'}),session);
    row.actual={filled:points(filled),readback:points(readback),sparse:points(sparse)};
    assert.deepEqual(row.actual.filled,[['2026-03-02T00:00:00.000Z',0],['2026-03-02T01:00:00.000Z',0]]);
    assert.deepEqual(row.actual.readback,row.actual.filled);
    assert.deepEqual(row.actual.sparse,[]);
  });
  await goal('http-execution-stats-minute-window-cap-and-coarser-recovery',
    'packages/cli-core/src/engine-api/openapi.json:52676-52690,52819-52825; apps/engine/src/api/stats/bucket-window.ts:18,57-61',
    'Minute reports accept 24 hours, reject a longer window, and the same window remains readable with hour resolution.',async row=>{
    const from='2026-03-02T00:00:00Z';
    const edge='2026-03-03T00:00:00Z';
    const over='2026-03-03T00:01:00Z';
    const options={fill:'none'};
    const boundary=await ok(url('minute',from,edge,options),{key:owner});
    const denied=await api(url('minute',from,over,options),{key:owner});
    const coarser=await ok(prefix+url('hour',from,over,options),session);
    row.actual={boundary:{bucket:boundary.bucket,to:boundary.to},denied:{
      status:denied.status,code:denied.result?.code,reason:denied.result?.details?.reason},
      coarser:{bucket:coarser.bucket,to:coarser.to,points:points(coarser)}};
    assert.deepEqual(row.actual.boundary,{bucket:'minute',to:'2026-03-03T00:00:00.000Z'});
    assert.deepEqual(row.actual.denied,{status:400,code:'bad_request',reason:'bucket_window_too_large'});
    assert.deepEqual(row.actual.coarser,{bucket:'hour',to:'2026-03-03T00:01:00.000Z',points:[]});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
