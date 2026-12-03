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
  const define=(slug,schema,code='return input.input;',extra={})=>ok(route,{...author,method:'POST',body:{
    slug,name:slug,...(schema?{input_schema:schema}:{}),steps:[step('answer',code)],...extra}},201);
  const fixtureSchema=(field,spec,required=true)=>({type:'object',properties:{[field]:spec},...(required?{required:[field]}:{})});
  const outcomes=id=>ok(endpoint+'?workflow_id='+id,reader);
  const inputDoc='apps/engine/src/http/reference/http-api.en.md:117-127; apps/engine/src/http/routes/executions/run.ts:396-414';
  const outputDoc='apps/engine/src/api/operations/execution-representation.ts:72-94; apps/engine/src/execution/run/checks.ts:19-67';
  await goal('http-workflow-optional-input-stays-absent-on-success',inputDoc,
    'Submitting an empty object to a workflow with an optional field succeeds without inventing the missing field.',async row=>{
    const w=await define('qa-schema-optional',fixtureSchema('note',{type:'string'},false));
    const r=await submit(row,w,{});
    const stored=await execution(row.execution_id);
    row.actual={output:r.result.output,input:stored.input};
    assert.deepEqual(row.actual,{output:{},input:{}});
  });
  await goal('http-workflow-nullable-input-preserves-explicit-null',inputDoc,
    'A declared nullable property accepts an explicit null and stores it without treating the property as absent.',async row=>{
    const w=await define('qa-schema-nullable',fixtureSchema('label',{type:['string','null']}));
    const r=await submit(row,w,{label:null});
    const stored=await execution(row.execution_id);
    row.actual={output:r.result.output,input:stored.input};
    assert.deepEqual(row.actual,{output:{label:null},input:{label:null}});
  });
  async function rejection(row,w,bad,good){
    const initial=(await outcomes(w.id)).items.map(x=>x.id);
    const rejected=await run(w.id,{input:bad});
    const before=(await outcomes(w.id)).items.map(x=>x.id);
    const accepted=await submit(row,w,good);
    const after=(await outcomes(w.id)).items.map(x=>x.id);
    row.actual={initial,before,after,rejection:{status:rejected.status,code:rejected.result?.code},accepted:accepted.result.output};
    assert.deepEqual(row.actual.rejection,{status:400,code:'input_schema_violation'});
    assert.deepEqual(initial,[]);
    assert.deepEqual(before,initial);
    assert.deepEqual(after,[row.execution_id]);
    assert.deepEqual(accepted.result.output,good);
  }
  await goal('http-workflow-enumeration-rejects-unlisted-business-value',inputDoc,
    'A value outside an input enumeration is refused before a run is stored, while a listed value runs.',async row=>{
    const w=await define('qa-schema-enum',fixtureSchema('delivery',{type:'string',enum:['pickup','postal']}));
    await rejection(row,w,{delivery:'courier'},{delivery:'pickup'});
  });
  await goal('http-workflow-array-cardinality-rejects-underfilled-batch',inputDoc,
    'An underfilled array is refused before a run is stored, and the minimum accepted allocation is executable.',async row=>{
    const w=await define('qa-schema-batch',fixtureSchema('batch',{type:'array',items:{type:'string'},minItems:2}));
    await rejection(row,w,{batch:['red']},{batch:['red','blue']});
  });
  const outputSchema=fixtureSchema('total',{type:'integer'});
  await goal('http-workflow-valid-result-marks-output-contract-passed',outputDoc,
    'A result matching a declared output schema is returned and the persisted outcome marks the contract passed.',async row=>{
    const w=await define('qa-schema-output-pass',null,'return {total:4};',{output_schema:outputSchema});
    const r=await submit(row,w);
    const stored=await execution(row.execution_id);
    row.actual={output:r.result.output,contract:stored.outcome.output_contract,status:stored.status};
    assert.deepEqual(row.actual,{output:{total:4},contract:'passed',status:'succeeded'});
  });
  await goal('http-workflow-output-shape-violation-is-reported-in-run-outcome',outputDoc,
    'A result missing a required output field leaves a persisted failed run with a violated output contract.',async row=>{
    const w=await define('qa-schema-output-fail',null,'return {other:4};',{output_schema:outputSchema});
    const r=await run(w.id);
    assert.equal(r.status,200);
    row.execution_id=r.result.execution_id;
    assert.ok(row.execution_id);
    const stored=await execution(row.execution_id);
    row.actual={response:r.result.status,status:stored.status,kind:stored.outcome.kind,contract:stored.outcome.output_contract};
    assert.deepEqual(row.actual,{response:'failed',status:'failed',kind:'failed',contract:'violated'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
