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

  await goal('http-execution-deduplicates-concurrent-async-submissions',
    'http-api.en.md:129-150; apps/engine/src/http/routes/executions/run.ts:286-304',
    'The concurrent requests share one execution ID, one reply indicates replay, and one execution persists.',async row=>{
      const fixture=await create('qa-async-replay',[step('reply','return { acknowledged: true };')]);
      const headers={'idempotency-key':'qa-'+randomUUID()};
      const results=await Promise.all([run(fixture.id,{async:true},headers),run(fixture.id,{async:true},headers)]);
      const inventory=await ok(endpoint+'?workflow_id='+fixture.id,reader);
      row.actual={replies:results.map(result=>({http:result.status,body:result.result})),inventory:inventory.items.map(item=>item.id)};
      assert.ok(results.every(result=>[200,202].includes(result.status)));
      assert.equal(results.filter(result=>result.result.idempotent_replay===true).length,1);
      const id=results[0].result.execution_id;
      assert.ok(id);
      assert.equal(results[1].result.execution_id,id);
      assert.deepEqual(row.actual.inventory,[id]);
      row.execution_id=id;
      for(let attempt=0;attempt<30;attempt++){
        const stored=await ok(endpoint+'/'+id,reader);
        if(!['queued','running'].includes(stored.status)) {
          row.actual.terminal=stored.status;
          break;
        }
        await new Promise(resolve=>setTimeout(resolve,300));
      }
      assert.equal(row.actual.terminal,'succeeded');
      const after=await ok(endpoint+'?workflow_id='+fixture.id,reader);
      assert.deepEqual(after.items.map(item=>item.id),[id]);
    });

  await goal('http-execution-failure-identifies-step-and-prevents-dependent-success',
    'http-api.en.md:152-177',
    'The failed step and its error are available to a separate reader, and a dependent step records no success.',async row=>{
      const marker='Synthetic failure · Zürich';
      const fixture=await create('qa-synchronous-failure',[
        step('validation','throw new Error('+JSON.stringify(marker)+');'),
        {...step('downstream','return { should_not_run: true };'),depends_on:['validation']},
      ]);
      const response=await run(fixture.id);
      row.actual={http:response.status,result:response.result};
      assert.equal(response.status,200);
      const id=response.result.execution_id;
      assert.ok(id);
      row.execution_id=id;
      const [saved,steps]=await Promise.all([ok(endpoint+'/'+id,reader),ok(endpoint+'/'+id+'/steps',reader)]);
      const entries=steps.items??steps.steps??steps;
      Object.assign(row.actual,{saved,entries});
      assert.equal(response.result.status,'failed');
      assert.equal(saved.status,'failed');
      assert.equal(saved.outcome.failed_step.step_key,'validation');
      const failure=entries.find(item=>item.step_key==='validation');
      assert.equal(failure?.status,'failed');
      assert.ok(JSON.stringify(failure.error).includes(marker));
      assert.ok(!entries.some(item=>item.step_key==='downstream'&&item.status==='succeeded'));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
