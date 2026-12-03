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
    email:label+'@example.test',display_name:label,role:'admin',invite:{},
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
  const from=now();
  const create=(slug,expression)=>ok(route,{...author,method:'POST',body:{
    name:slug,slug,input_schema:{type:'object',properties:{fail:{type:'boolean'}},required:['fail']},
    steps:[{kind:'transform',id:'compute',language:'javascript',expression}],
  }},201);
  const alpha=await create('qa-quality-alpha','if(input.input.fail) throw new Error("Synthetic inventory exception"); return {units: 3};');
  const beta=await create('qa-quality-beta','return {units: 9};');
  async function run(flow,fail,status){
    const result=await ok(endpoint,{...author,method:'POST',body:{source:'saved',workflow_id:flow.id,input:{fail}}});
    const fixed=await ok(endpoint+'/'+result.execution_id,reader);
    assert.equal(fixed.status,status);
    return {id:result.execution_id,status:fixed.status,started:fixed.started_at,workflow:flow.id};
  }
  const first=await run(alpha,false,'succeeded'), second=await run(alpha,false,'succeeded');
  const failed=await run(alpha,true,'failed'), sibling=await run(beta,false,'succeeded');
  const to=now();
  const res=JSON.parse(readFileSync(env.QA_RESULTS+'/reservation.json','utf8'));
  const metrics='/v1/stats/quality';
  const params=extra=>new URLSearchParams({bucket:'day',from,to,tz:'UTC',...extra});
  const quality=(extra={},who=reader)=>ok(metrics+'?'+params(extra),who);
  const [whole,only,neighbor]=await Promise.all([quality(),quality({workflow_id:alpha.id}),quality({workflow_id:beta.id})]);
  const check=(tail,fn)=>{const id='engine-http-quality-'+tail;return goal(id,res.doc_proof[id],res.goals[id],fn);};
  await check('workflow-filter-separates-sibling-outcomes',async row=>{
    row.actual={whole:whole.one_shot,alpha:only.one_shot,beta:neighbor.one_shot,ids:[first.id,second.id,failed.id,sibling.id]};
    row.execution_id=sibling.id;
    assert.deepEqual([whole.one_shot.total,only.one_shot.total,neighbor.one_shot.total],[4,3,1]);
    assert.deepEqual([only.one_shot.failed,neighbor.one_shot.failed],[1,0]);
  });
  await check('one-shot-rate-matches-three-terminal-runs',async row=>{
    row.actual={receipts:[first,second,failed],report:only.one_shot};
    row.execution_id=failed.id;
    assert.deepEqual(only.one_shot,{succeeded:2,failed:1,total:3,success_rate:0.667});
  });
  await check('failure-reasons-match-failed-step-code',async row=>{
    const response=await ok(endpoint+'/'+failed.id+'/steps',reader);
    const step=(response.items??response.steps??response).find(x=>x.status==='failed');
    row.actual={step:{status:step?.status,code:step?.error?.code},quality:only.failure_reasons,neighbor:neighbor.failure_reasons};
    row.execution_id=failed.id;
    assert.ok(row.actual.step.code);
    assert.deepEqual(only.failure_reasons,[{code:row.actual.step.code,count:1}]);
    assert.deepEqual(neighbor.failure_reasons,[]);
  });
  await check('ordinary-failures-do-not-populate-post-repair',async row=>{
    row.actual={failed:only.one_shot.failed,postRepair:only.post_repair,independent:(await quality({workflow_id:alpha.id},author)).post_repair};
    row.execution_id=failed.id;
    assert.equal(row.actual.failed,1);
    assert.deepEqual(row.actual.postRepair,{successes:0,failures:0,success_rate:0});
    assert.deepEqual(row.actual.independent,row.actual.postRepair);
  });
  await check('offset-bounds-resolve-to-same-quality-report',async row=>{
    const shifted=iso=>new Date(Date.parse(iso)+345*60000).toISOString().replace('Z','+05:45');
    const local=await quality({from:shifted(from),to:shifted(to),workflow_id:alpha.id});
    row.actual={from:local.from,to:local.to,counts:local.one_shot,reference:only.one_shot};
    assert.equal(local.from,from);assert.equal(local.to,to);
    assert.deepEqual(local.one_shot,only.one_shot);
  });
  await check('malformed-window-recovers-to-proven-positive-report',async row=>{
    const rejected=await api(metrics+'?'+params({from:'not-a-date',workflow_id:alpha.id}),author);
    const corrected=await quality({workflow_id:alpha.id});
    row.actual={refusal:{status:rejected.status,code:rejected.result?.code},corrected:corrected.one_shot,known:[first.id,second.id,failed.id]};
    assert.deepEqual(row.actual.refusal,{status:400,code:'bad_request'});
    assert.deepEqual(corrected.one_shot,only.one_shot);assert.equal(corrected.one_shot.total,3);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
