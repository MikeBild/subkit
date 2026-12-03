import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP + CLI', cli: [], executions: [], http: [], attempts: [] };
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

  const reference='apps/engine/src/http/reference/reference-files-results-signals.en.md';
  const proj=r=>({status:r.status,markdown:r.result_markdown,truncated:r.result_markdown_truncated});
  const expected=markdown=>({status:'succeeded',markdown,truncated:false});
  async function receipt(slug,output,schema) {
    const wf=await create(slug,'return '+JSON.stringify(output)+';',schema?{output_schema:schema}:{});
    const reply=await run(wf.id,{});
    const id=reply.result?.execution_id;
    if(!id)return {http:reply.status,code:reply.result?.code,output:reply.result?.output};
    report.executions.push(id);
    const saved=await ok(endpoint+'/'+id,reader);
    const args=['executions','show',id,'--json'];
    const cli=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
      PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:reader.key,
      NO_COLOR:'1',NO_UPDATE_CHECK:'1',
    }});
    report.cli.push({args,exit:cli.status,stdout:cli.stdout,stderr:cli.stderr});
    if(cli.status!==0)throw new Error('Independent CLI execution read failed.');
    report.http.push({at:now(),path:endpoint+'/'+id,method:'GET',status:200,surface:'CLI'});
    return {id,http:reply.status,output:reply.result.output,runStatus:reply.result.status,httpReceipt:proj(saved),cliReceipt:proj(JSON.parse(cli.stdout))};
  }
  function exact(r,output,markdown) {
    assert.equal(r.http,200);
    assert.equal(r.runStatus,'succeeded');
    assert.deepEqual(r.output,output);
    assert.deepEqual(r.httpReceipt,expected(markdown));
    assert.deepEqual(r.cliReceipt,expected(markdown));
  }

  await goal('run-markdown-root-schema-publishes-string',reference+':62-69',
    'A succeeded run with a root Markdown media type publishes its whole string output.',async row=>{
      const text='# Dispatch report';
      row.actual=await receipt('qa-markdown-root',text,type);
      exact(row.actual,text,text);
    });
  await goal('run-markdown-nested-field-is-not-promoted',reference+':64-69',
    'A declaration and fallback name nested beneath a detail object do not create a top-level report.',async row=>{
      const output={detail:{result_markdown:'# Nested sample'}};
      const schema={type:'object',properties:{detail:{type:'object',properties:{result_markdown:type}}}};
      row.actual={nested:await receipt('qa-markdown-nested',output,schema),
        positive:await receipt('qa-markdown-top-level-control',{result_markdown:'# Nested sample'})};
      exact(row.actual.positive,{result_markdown:'# Nested sample'},'# Nested sample');
      exact(row.actual.nested,output,null);
    });
  await goal('run-markdown-numeric-fallback-is-not-coerced',reference+':64-69',
    'A numeric result_markdown field is not turned into report text. The same data as a string is report text.',async row=>{
      row.actual={number:await receipt('qa-markdown-number',{result_markdown:42}),
        positive:await receipt('qa-markdown-string-control',{result_markdown:'42'})};
      exact(row.actual.positive,{result_markdown:'42'},'42');
      exact(row.actual.number,{result_markdown:42},null);
    });
  await goal('run-markdown-preserves-layout-and-unicode-bytes',reference+':64-69,82-85',
    'A short report preserves leading indentation, CRLF, combining marks and final newline on independent reads.',async row=>{
      const text='  # Zürich · 東京\r\n\r\n    Nächste Zeile 🟦\r\n';
      row.actual=await receipt('qa-markdown-layout',{result_markdown:text});
      exact(row.actual,{result_markdown:text},text);
    });
  await goal('run-markdown-plain-root-output-is-not-a-report',reference+':64-69',
    'An unmarked root string is still the execution output, but has no Markdown report.',async row=>{
      const text='# Plain output';
      row.actual={plain:await receipt('qa-unmarked-output',text,{type:'string'}),
        positive:await receipt('qa-marked-output-control',text,type)};
      exact(row.actual.positive,text,text);
      exact(row.actual.plain,text,null);
    });
  await goal('run-markdown-missing-declared-field-does-not-fall-back',reference+':64-69',
    'When a marked optional field is omitted, the fallback name cannot substitute for the declared source.',async row=>{
      const schema={type:'object',properties:{summary:type,result_markdown:{type:'string'}}};
      const output={result_markdown:'# Work in progress'};
      const present={...output,summary:'# Approved report'};
      row.actual={missing:await receipt('qa-marked-field-absent',output,schema),
        positive:await receipt('qa-marked-field-present',present,schema)};
      exact(row.actual.positive,present,present.summary);
      exact(row.actual.missing,output,null);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
