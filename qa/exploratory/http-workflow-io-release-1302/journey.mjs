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
  const declared={type:'object',properties:{city:{type:'string'},batch:{type:'integer'}},required:['city','batch']};
  const steps=[{kind:'transform',id:'out',language:'javascript',
    expression:'return { city: input.input.city, batch: input.input.batch };'}];
  const create=(slug,extra={})=>ok(route,{...author,method:'POST',body:{name:slug,slug,steps,...extra}},201);

  await goal('http-workflow-discovers-declared-and-synthesized-input',
    'http-api.en.md:127; apps/engine/src/api/operations/workflow-input-schema.ts:31-39',
    'HTTP exposes the declared input schema and synthesizes the referenced fields when no schema is stored.',async row=>{
      const explicit=await create('qa-declared',{input_schema:declared});
      const inferred=await create('qa-inferred');
      const schema=id=>ok(route+'/'+id+'/input-schema',reader);
      const [saved,discovered]=await Promise.all([schema(explicit.id),schema(inferred.id)]);
      const [storedExplicit,storedInferred]=await Promise.all([explicit.id,inferred.id].map(id=>ok(route+'/'+id,reader)));
      row.actual={saved,discovered,declaredDefinition:storedExplicit.input_schema,inferredDefinition:storedInferred.input_schema};
      assert.equal(saved.source,'declared');
      assert.deepEqual(saved.schema,declared);
      assert.deepEqual(storedExplicit.input_schema,declared);
      assert.equal(storedInferred.input_schema,null);
      assert.equal(discovered.source,'synthesized');
      assert.deepEqual(Object.keys(discovered.schema.properties).sort(),['batch','city']);
    });

  await goal('http-workflow-synchronous-result-matches-persisted-step',
    'http-api.en.md:114-127,152-169',
    'A synchronous run returns its terminal result and an execution ID; a separate reader opens the same run and sees the final transform step.',async row=>{
      const seeded=await create('qa-synchronous-result',{input_schema:declared});
      const input={city:'Zürich · 東京',batch:7};
      const endpoint='/v1/executions';
      const started=await api(endpoint,{...author,method:'POST',body:{source:'saved',workflow_id:seeded.id,input}});
      row.actual={http:started.status,response:started.result};
      assert.equal(started.status,200);
      assert.equal(started.result.status,'succeeded');
      assert.deepEqual(started.result.output,input);
      const id=started.result.execution_id;
      assert.ok(id);
      row.execution_id=id;
      const saved=await ok(endpoint+'/'+id,reader);
      const stepResult=await ok(endpoint+'/'+id+'/steps',reader);
      const persistedSteps=stepResult.items??stepResult.steps??stepResult;
      Object.assign(row.actual,{saved,persistedSteps});
      assert.equal(saved.id,id);
      assert.equal(saved.status,'succeeded');
      assert.equal(saved.workflow_id,seeded.id);
      assert.equal(persistedSteps.length,1);
      assert.equal(persistedSteps[0].step_key,'out');
      assert.equal(persistedSteps[0].status,'succeeded');
      const preview=persistedSteps[0].output_preview??persistedSteps[0].result_preview;
      assert.deepEqual(typeof preview==='string'?JSON.parse(preview):preview,input);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
