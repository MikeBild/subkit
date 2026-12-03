import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/workflows';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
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
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP workflow checks',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session = { session: true };
  const owner = await ok(prefix+'/v1/identity/whoami', session);
  const authorKey = (await ok(prefix+'/v1/identity/api-keys', {
    ...session, method:'POST', body:{owner_kind:'user',owner_id:owner.id,name:'Workflow fixture author'},
  },201)).plaintext_key;
  const independent = await identity('reader');
  assert.notEqual(owner.id, independent.id);
  const reader = {key: independent.key};
  const author = {key: authorKey};
  const endpoint='/v1/executions';
  const step=(id,expression)=>({kind:'transform',id,language:'javascript',expression});
  const create=(slug,steps)=>ok(route,{...author,method:'POST',body:{name:slug,slug,steps}},201);
  const run=(id,body={},headers={})=>api(endpoint,{...author,method:'POST',headers,
    body:{source:'saved',workflow_id:id,input:{},...body}});

  const model='apps/engine/src/api/operations/execution-representation.ts';
  async function submit(row,fixture,input={},headers={}) {
    const response=await run(fixture.id,{input},headers);
    assert.equal(response.status,200);
    assert.equal(response.result.status,'succeeded');
    row.execution_id=response.result.execution_id;
    assert.ok(row.execution_id);
    return response;
  }
  const execution=id=>ok(endpoint+'/'+id,reader);
  const stepsFor=async id=>{
    const response=await ok(endpoint+'/'+id+'/steps',reader);
    return response.items??response.steps??response;
  };
  await goal('http-execution-transform-only-has-zero-model-and-external-cost',
    'apps/engine/src/api/operations/executions.ts:364-381; execution-cost-representation.ts:17-45',
    'A pure local transform execution has no model calls, tokens, external calls or charges.',async row=>{
    const fixture=await create('qa-readback-cost',[step('zero','return 42;')]);
    await submit(row,fixture);
    const stored=await execution(row.execution_id);
    const cost=await ok(endpoint+'/'+row.execution_id+'/cost',reader);
    row.actual={terminal:stored.status,llmCalls:cost.llm.calls,weighted:cost.llm.weighted_tokens,amount:cost.llm.cost.amount,external:cost.external.calls,externalCost:cost.external.cost_usd};
    assert.deepEqual(row.actual,{terminal:'succeeded',llmCalls:0,weighted:0,amount:0,external:0,externalCost:0});
  });
  await goal('http-execution-step-previews-retain-independent-results',
    'apps/engine/src/http/reference/http-api.en.md:163-170',
    'Each saved step preview reflects its own synthetic output rather than the final step output for both.',async row=>{
    const fixture=await create('qa-readback-previews',[
      step('first','return {marker:"FIRST-RESULT-2026"};'),
      {...step('second','return {marker:"SECOND-RESULT-2026"};'),depends_on:['first']},
    ]);
    await submit(row,fixture);
    const steps=await stepsFor(row.execution_id);
    row.actual={previews:Object.fromEntries(steps.map(x=>[x.step_key,x.output_preview??x.result_preview]))};
    assert.match(JSON.stringify(row.actual.previews.first??null),/FIRST-RESULT-2026/);
    assert.match(JSON.stringify(row.actual.previews.second??null),/SECOND-RESULT-2026/);
    assert.doesNotMatch(JSON.stringify(row.actual.previews.first),/SECOND-RESULT-2026/);
  });
  await goal('http-execution-reopened-input-retains-nested-unicode-values',
    model+':35-41; apps/engine/src/http/reference/http-api.en.md:152-161',
    'Reopening a saved execution retains the exact nested Unicode request input, including empty and false values.',async row=>{
    const input={message:'Zürich · 東京',options:{enabled:false,labels:['é','']},count:0};
    const fixture=await create('qa-readback-unicode',[step('reply','return "ready";')]);
    await submit(row,fixture,input);
    const stored=await execution(row.execution_id);
    row.actual={input:stored.input,workflow:stored.workflow_id};
    assert.deepEqual(stored.input,input);
    assert.equal(stored.workflow_id,fixture.id);
  });
  await goal('http-execution-outcome-conserves-fixed-step-counts',
    model+':72-94; apps/engine/src/http/reference/http-api.en.md:172-178',
    'The completed outcome accounts for every planned step of a fixed three-step execution.',async row=>{
    const fixture=await create('qa-readback-totals',[step('a','return 3;'),
      {...step('b','return 7;'),depends_on:['a']},{...step('c','return 11;'),depends_on:['b']}]);
    await submit(row,fixture);
    const stored=await execution(row.execution_id);
    const observed=await stepsFor(row.execution_id);
    row.actual={kind:stored.outcome.kind,planned:stored.outcome.planned_steps,count:stored.outcome.steps,observed:observed.map(x=>x.status)};
    assert.deepEqual(row.actual,{kind:'succeeded',planned:3,count:{total:3,succeeded:3,failed:0,held:0,skipped:0},observed:['succeeded','succeeded','succeeded']});
  });
  await goal('http-execution-retains-version-id-after-workflow-edit',
    model+':15-22; apps/engine/src/http/routes/workflow-versions.ts:36-56',
    'After editing a workflow, the previous execution still identifies its original version while the next run identifies the new one.',async row=>{
    const slug='qa-readback-version';
    const fixture=await create(slug,[step('reply','return 101;')]);
    await submit(row,fixture);
    const firstId=row.execution_id;
    const before=await execution(firstId);
    await ok(route+'/'+fixture.id,{...author,method:'PUT',body:{slug,name:slug,steps:[step('reply','return 202;')]}});
    const next={};
    await submit(next,fixture);
    const old=await execution(firstId), newest=await execution(next.execution_id);
    const versions=(await ok(route+'/'+fixture.id+'/history',reader)).items.map(x=>x.id);
    row.actual={before:before.workflow_version_id,old:old.workflow_version_id,next:newest.workflow_version_id,versions};
    assert.equal(old.workflow_version_id,before.workflow_version_id);
    assert.deepEqual([newest.workflow_version_id,old.workflow_version_id],versions);
    assert.notEqual(newest.workflow_version_id,old.workflow_version_id);
  });
  await goal('http-execution-detail-correlates-original-trace-not-readback-request',
    model+':112-119',
    'Retrieving a run under a fresh trace ID reports the original execution-start trace rather than the readback trace.',async row=>{
    const start='d0'.repeat(16), readback='e1'.repeat(16);
    const fixture=await create('qa-readback-trace',[step('reply','return 6;')]);
    const began=await submit(row,fixture,{}, {'x-trace-id':start});
    const reply=await api(endpoint+'/'+row.execution_id,{...reader,headers:{'x-trace-id':readback}});
    row.actual={start:began.response.headers.get('x-trace-id'),readback:reply.response.headers.get('x-trace-id'),recorded:reply.result?.trace_id,status:reply.status};
    assert.equal(reply.status,200);
    assert.equal(row.actual.start,start);
    assert.equal(row.actual.readback,readback);
    assert.equal(row.actual.recorded,start);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
