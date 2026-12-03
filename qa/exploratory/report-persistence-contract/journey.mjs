import assert from 'node:assert/strict';
import { spawnSync } from "node:child_process";
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP with independent CLI persistence readback', executions: [], cli: [], http: [], attempts: [] };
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
  const docs='apps/engine/src/http/reference/reference-files-results-signals.en.md';

  await goal('http-result-markdown-marks-ascii-one-byte-over-limit',
    docs+':62-69,82-85',
    'Exactly 65536 ASCII bytes are stored untruncated. One extra byte is removed and sets the truncation flag.',async row=>{
      const fixture=await create('qa-exact-report-size',
        'return {result_markdown: "# QA\\n" + "a".repeat(input.input.length - 5)};',
        {input_schema:{type:'object',properties:{length:{type:'integer'}},required:['length']}});
      const receipts=[];
      row.actual={receipts};
      for(const length of [65536,65537]) {
        const result=await run(fixture.id,{length});
        const receipt={length,status:result.status,executionId:result.result?.execution_id,runStatus:result.result?.status};
        receipts.push(receipt);
        assert.equal(result.status,200);
        assert.equal(result.result.status,'succeeded');
        report.executions.push(receipt.executionId);
        const saved=await ok(endpoint+'/'+receipt.executionId,reader);
        const text=saved.result_markdown;
        Object.assign(receipt,{storedBytes:typeof text==='string'?Buffer.byteLength(text):null,
          truncated:saved.result_markdown_truncated,correct:text==='# QA\n'+'a'.repeat(65531)});
      }
      assert.deepEqual(receipts.map(item=>item.storedBytes),[65536,65536]);
      assert.deepEqual(receipts.map(item=>item.truncated),[false,true]);
      assert.ok(receipts.every(item=>item.correct));
    });

  await goal('http-result-markdown-selects-first-of-two-declared-fields',
    docs+':64-69',
    'When two fields are marked as Markdown, the first declared field becomes the stored report.',async row=>{
      const first='# First · Zürich';
      const second='# Second · 東京';
      const output={a:first,b:second};
      const fixture=await create('qa-declared-markdown-order','return '+JSON.stringify(output)+';',
        {output_schema:{type:'object',properties:{a:type,b:type}}});
      const result=await run(fixture.id,{});
      row.actual={status:result.status,result:result.result};
      assert.equal(result.status,200);
      assert.equal(result.result.status,'succeeded');
      assert.deepEqual(result.result.output,output);
      row.execution_id=result.result.execution_id;
      report.executions.push(row.execution_id);
      const saved=await ok(endpoint+'/'+row.execution_id,reader);
      row.actual.stored=saved.result_markdown;
      assert.equal(saved.result_markdown,first);
      assert.equal(saved.result_markdown_truncated,false);
    });
  async function measured(id, options={}) {
    const reply=await run(id,{});
    assert.equal(reply.status,200);
    const executionId=reply.result.execution_id;
    assert.ok(executionId);
    report.executions.push(executionId);
    return {executionId,saved:await ok(endpoint+'/'+executionId,reader),reply:reply.result};
  }
  await goal('run-markdown-unicode-cutoff-preserves-valid-text',docs+':83-85',
    'A multibyte character spanning the 64 KiB boundary is excluded entirely, without a replacement character.',async row=>{
      const fixture=await create('qa-unicode-report-limit','return {result_markdown:"a".repeat(65535)+"😀"};');
      const x=await measured(fixture.id);
      const m=x.saved.result_markdown;
      row.actual={executionId:x.executionId,bytes:Buffer.byteLength(m??''),truncated:x.saved.result_markdown_truncated,replacement:m?.includes('\uFFFD')};
      assert.equal(x.saved.status,'succeeded');
      assert.equal(m,'a'.repeat(65535));
      assert.equal(x.saved.result_markdown_truncated,true);
    });
  await goal('run-markdown-remains-after-workflow-output-edit',docs+':82-83',
    'A successful report is stored once and remains byte-identical after the workflow changes and runs again.',async row=>{
      const slug='qa-report-once';
      const fixture=await create(slug,'return {result_markdown:"# Original"};');
      const previous=await measured(fixture.id);
      await ok(route+'/'+fixture.id,{...author,method:'PUT',body:{name:slug,slug,steps:[
        {kind:'transform',id:'report',language:'javascript',expression:'return {result_markdown:"# Revised"};'},
      ]}});
      const next=await measured(fixture.id);
      const reopened=await ok(endpoint+'/'+previous.executionId,reader);
      const args=['executions','show',previous.executionId,'--json'];
      const cli=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
        PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:reader.key,
        NO_COLOR:'1',NO_UPDATE_CHECK:'1',
      }});
      report.cli.push({args,exit:cli.status,stderr:cli.stderr});
      assert.equal(cli.status,0);
      report.http.push({at:now(),path:endpoint+'/'+previous.executionId,method:'GET',status:200,surface:'CLI'});
      assert.equal(JSON.parse(cli.stdout).result_markdown,'# Original');
      row.actual={before:previous.saved.result_markdown,after:reopened.result_markdown,revised:next.saved.result_markdown};
      assert.notEqual(previous.executionId,next.executionId);
      assert.deepEqual(row.actual,{before:'# Original',after:'# Original',revised:'# Revised'});
    });
  await goal('run-markdown-not-persisted-after-workflow-failure',docs+':82-83; apps/engine/src/http/reference/http-api.en.md:161-177',
    'A valid intermediate Markdown is retained by a successful control but never published by a run that failed at a following step.',async row=>{
      const marker='Synthetic second step failure';
      const expression='return {result_markdown:"# Staged report"};';
      const control=await create('qa-successful-report-control',expression);
      const wf=await create('qa-failed-report',expression,{steps:[
        {kind:'transform',id:'report',language:'javascript',expression},
        {kind:'transform',id:'stop',language:'javascript',depends_on:['report'],expression:'throw new Error('+JSON.stringify(marker)+');'},
      ]});
      const a=await measured(control.id);
      const b=await measured(wf.id);
      const steps=await ok(endpoint+'/'+b.executionId+'/steps',reader);
      row.actual={control:a.saved.result_markdown,status:b.saved.status,markdown:b.saved.result_markdown,
        truncated:b.saved.result_markdown_truncated,step:b.saved.outcome?.failed_step?.step_key,
        markerPresent:JSON.stringify(steps).includes(marker)};
      assert.deepEqual(row.actual,{control:'# Staged report',status:'failed',markdown:null,truncated:false,step:'stop',markerPresent:true});
    });
  await goal('run-markdown-removes-link-credentials-before-readback',docs+':82-84',
    'A stored Markdown link omits the synthetic password and token without removing the public query field or link text.',async row=>{
      const raw='[Open report](https://fake-user:synthetic-pass@example.test/view?access_token=synthetic-token&page=2)';
      const fixture=await create('qa-report-link-clean','return '+JSON.stringify({result_markdown:raw})+';');
      const x=await measured(fixture.id);
      const m=x.saved.result_markdown;
      row.actual={status:x.saved.status,hasPassword:m?.includes('synthetic-pass'),hasToken:m?.includes('synthetic-token'),
        hasPublicQuery:m?.includes('page=2'),hasLabel:m?.includes('[Open report]'),truncated:x.saved.result_markdown_truncated};
      assert.deepEqual(row.actual,{status:'succeeded',hasPassword:false,hasToken:false,hasPublicQuery:true,hasLabel:true,truncated:false});
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
