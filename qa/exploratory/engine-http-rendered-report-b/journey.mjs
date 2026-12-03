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
  const type={type:'string',contentMediaType:'text/markdown'};
  const create=(slug,expression,options={})=>ok(route,{...author,method:'POST',body:{
    name:slug,slug,steps:[{kind:'transform',id:'report',language:'javascript',expression}],...options,
  }},201);
  const run=(id,input)=>api(endpoint,{...author,method:'POST',body:{source:'saved',workflow_id:id,input}});
  const docs='reference-files-results-signals.en.md';

  async function execute(row, fixture, input={}) {
    const result=await run(fixture.id,input);
    assert.equal(result.status,200);
    assert.equal(result.result.status,'succeeded');
    const id=result.result.execution_id;
    row.execution_id=id;
    const saved=await ok(endpoint+'/'+id,reader);
    assert.equal(saved.status,'succeeded');
    return {id,text:saved.result_markdown,truncated:saved.result_markdown_truncated,output:result.result.output};
  }
  await goal('engine-http-report-blank-declared-retains-run-output',docs+':64-69','A blank declared report is absent while the original workflow output is unchanged',async row=>{
    const body=' \t\n ';
    const fixture=await create('qa-empty-declared-report','return '+JSON.stringify({summary:body})+';',
      {output_schema:{type:'object',properties:{summary:type}}});
    row.actual=await execute(row,fixture);
    assert.deepEqual(row.actual.output,{summary:body});
    assert.equal(row.actual.text,null);assert.equal(row.actual.truncated,false);
  });
  await goal('engine-http-report-media-type-case-insensitive',docs+':64-69','The declared Markdown media type is matched independently of letter case',async row=>{
    const body='# Prêt · 倉庫';
    const fixture=await create('qa-media-type-casing','return '+JSON.stringify({summary:body})+';',
      {output_schema:{type:'object',properties:{summary:{...type,contentMediaType:'Text/Markdown'}}}});
    row.actual=await execute(row,fixture);
    assert.equal(row.actual.text,body);assert.equal(row.actual.truncated,false);
  });
  await goal('engine-http-report-discarded-by-final-transform',docs+':82-85','An output transform that removes the Markdown field leaves no report in run detail',async row=>{
    const fixture=await create('qa-final-transform-removes-report','return {result_markdown:"# Intermediate",selected:{units:3}};',
      {output_transform:'$scope.report.data.selected'});
    row.actual=await execute(row,fixture);
    assert.deepEqual(row.actual.output,{units:3});
    assert.equal(row.actual.text,null);assert.equal(row.actual.truncated,false);
  });
  await goal('engine-http-report-parallel-run-readback',docs+':64-85','Parallel executions retain distinct Markdown reports under their own run IDs',async row=>{
    const fixture=await create('qa-parallel-report','return {result_markdown:"# Depot · "+input.input.depot};',
      {input_schema:{type:'object',properties:{depot:{type:'string'}},required:['depot']}});
    const [first,second]=await Promise.all([execute({},fixture,{depot:'São Paulo'}),execute({},fixture,{depot:'東京'})]);
    row.actual={first,second};row.execution_id=first.id;
    assert.notEqual(first.id,second.id);
    assert.deepEqual([first.text,second.text],['# Depot · São Paulo','# Depot · 東京']);
    assert.deepEqual([first.truncated,second.truncated],[false,false]);
  });
  await goal('engine-http-report-unannotated-alias-not-published',docs+':64-69','An ordinary field named markdown remains in the workflow output without becoming a report',async row=>{
    const alias='# Ordinary output';
    const fixture=await create('qa-unmarked-output-alias','return '+JSON.stringify({markdown:alias})+';',
      {output_schema:{type:'object',properties:{markdown:{type:'string'}}}});
    row.actual=await execute(row,fixture);
    assert.deepEqual(row.actual.output,{markdown:alias});
    assert.equal(row.actual.text,null);assert.equal(row.actual.truncated,false);
  });
  await goal('engine-http-report-reopen-retains-distinct-final-step',docs+':82-85','An earlier report-shaped intermediate does not replace the final step report',async row=>{
    const fixture=await create('qa-distinct-final-step','return null;',{
      steps:[
        {kind:'transform',id:'prepare',language:'javascript',expression:'return {result_markdown:"# Earlier · Zürich"};'},
        {kind:'transform',id:'finish',language:'javascript',expression:'return {result_markdown:"# Final · 東京"};'},
      ],
    });
    row.actual=await execute(row,fixture);
    assert.deepEqual(row.actual.output,{result_markdown:'# Final · 東京'});
    assert.equal(row.actual.text,'# Final · 東京');assert.equal(row.actual.truncated,false);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
