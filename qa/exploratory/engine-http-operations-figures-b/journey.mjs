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
  const create=(slug, expression)=>ok(route,{...author,method:'POST',body:{
    name:slug,slug,steps:[{kind:'transform',id:'compute',language:'javascript',expression}],
  }},201);
  const workflow=await create('qa-figures-welcome','return {depot:"Zürich · 東京",units:4};');
  const failing=await create('qa-figures-synthetic-stop','throw new Error("Synthetic stock-count exception");');
  async function run(flow, expected) {
    const result=await ok(endpoint,{...author,method:'POST',body:{source:'saved',workflow_id:flow.id,input:{}}});
    assert.equal(result.status,expected);
    const fixed=await ok(endpoint+'/'+result.execution_id,reader);
    assert.equal(fixed.status,expected);
    assert.ok(Number.isFinite(Date.parse(fixed.started_at)));
    return {id:result.execution_id,status:fixed.status,started:fixed.started_at,output:result.output};
  }
  const good=await run(workflow,'succeeded');
  const bad=await run(failing,'failed');
  const to=now();
  const reservation=JSON.parse(readFileSync(env.QA_RESULTS+'/reservation.json','utf8'));
  const statsPath='/v1/stats/operating-figures';
  const figures=(start=from,end=to,who=reader)=>ok(statsPath+'?'+new URLSearchParams({from:start,to:end}),who);
  const main=await figures();
  const list=(options)=>ok(endpoint+'?'+new URLSearchParams(options),reader);
  async function check(id, fn) {
    const name='engine-http-operations-'+id;
    return goal(name,reservation.doc_proof[name],reservation.goals[name],fn);
  }

  await check('run-timestamp-half-open',async row=>{
    const equal=await figures(good.started,bad.started);
    const earlier=await figures(from,good.started);
    row.actual={execution:good,other:bad.id,equal:equal.runs,earlier:earlier.runs};
    row.execution_id=good.id;
    assert.ok(Date.parse(good.started)>Date.parse(from));
    assert.ok(Date.parse(bad.started)>Date.parse(good.started));
    assert.equal(equal.runs.total,1);
    assert.equal(equal.runs.succeeded,1);
    assert.equal(earlier.runs.total,0);
  });
  await check('run-success-rate-matches-terminal-receipts',async row=>{
    row.actual={good,bad,counts:main.runs};
    row.execution_id=bad.id;
    assert.deepEqual([main.runs.total,main.runs.succeeded,main.runs.failed,main.runs.finished,main.runs.success_rate_percent],[2,1,1,2,50]);
  });
  await check('failed-link-matches-run-list-window',async row=>{
    const href=new URL(main.runs.failed_href,base);
    const supplied={status:href.searchParams.get('runs_status'),started_from:href.searchParams.get('runs_from'),started_to:href.searchParams.get('runs_to')};
    const stock=await list(supplied);
    const all=await list({started_from:from,started_to:to});
    const ids=x=>(x.items??x.executions??x.data??[]).map(i=>i.id??i.execution_id).sort();
    row.actual={link:href.pathname+href.search,supplied,filtered:ids(stock),all:ids(all),bad:bad.id,good:good.id};
    row.execution_id=bad.id;
    assert.deepEqual(supplied,{status:'failed',started_from:from,started_to:to});
    assert.deepEqual(ids(stock),[bad.id]);assert.deepEqual(ids(all),[bad.id,good.id].sort());
  });
  await check('empty-confirmation-turn-ratio-is-null',async row=>{
    const past=await figures('2000-01-01T00:00:00.000Z','2000-01-02T00:00:00.000Z',author);
    row.actual={controlRun:good.id,active:main.confirmations.per_turn,past:past.confirmations.per_turn};
    assert.ok(main.runs.total>0);
    for(const x of [row.actual.active,row.actual.past])assert.deepEqual([x.turns,x.turns_with_ask,x.asked_per_turn],[0,0,null]);
  });
  await check('plain-workflow-does-not-inflate-task-run-metric',async row=>{
    const again=await figures(from,to,author);
    row.actual={execution:good,workflowRuns:main.runs.total,taskRuns:main.task_runs,reread:again.task_runs};
    row.execution_id=good.id;
    assert.equal(main.runs.total,2);
    assert.deepEqual(main.task_runs,{total:0,completed:0,failed:0});assert.deepEqual(again.task_runs,main.task_runs);
  });
  await check('transform-only-workflow-does-not-create-prompt-cache-flow',async row=>{
    const again=await figures(from,to,author);
    row.actual={execution:good,workflowRuns:main.runs.total,cache:main.prompt_cache,reread:again.prompt_cache};
    row.execution_id=good.id;
    assert.deepEqual(good.output,{depot:"Zürich · 東京",units:4});
    assert.deepEqual(main.prompt_cache.flows,[]);assert.deepEqual(again.prompt_cache,main.prompt_cache);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
