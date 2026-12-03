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

  const doc='apps/engine/src/http/reference/http-api.en.md:181-193';
  const previewDoc='packages/cli-core/src/engine-api/openapi.json:10350-10370,66307-66348';
  const sched='/v1/schedules';
  const definitions=(slug,body)=>({name:slug,slug,steps:[
    {id:'send',kind:'request',method:'POST',url:'https://example.test/messages',body},
  ]});
  const dynamic={recipient:'${input.to}'};
  const fixed={recipient:'reviewed@example.test'};
  const save=(slug,body)=>ok(route,{...author,method:'POST',body:definitions(slug,body)},201);
  const history=async id=>(await ok(endpoint+'?workflow_id='+id,reader)).items.map(r=>r.id);
  const brief=x=>x?.automation_readiness??null;
  const previewPath=(id,version)=>route+'/'+id+'/versions/'+version+'/authority-preview';
  const cliRead=id=>{
    const args=['workflows','get',id];
    const out=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
      PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:reader.key,
      NO_COLOR:'1',NO_UPDATE_CHECK:'1',
    }});
    report.cli.push({args,exit:out.status,stdout:out.stdout,stderr:out.stderr});
    if(out.status!==0)throw new Error('Independent CLI read failed');
    report.http.push({at:now(),path:route+'/'+id,method:'GET',status:200,surface:'CLI'});
    return JSON.parse(out.stdout);
  };
  const schedule=(wf,environment)=>ok(sched,{...author,method:'POST',body:{
    workflow_id:wf.id,cron:'0 8 1 1 *',timezone:'Europe/Berlin',execution_mode:environment,input:{to:'synthetic@example.test'},
  }},201);
  const scheduled=async id=>(await ok(sched,reader)).schedules.find(x=>x.id===id);

  await goal('workflow-readiness-names-dynamic-step-and-repair',doc,
    'Saving a dynamic outgoing step reports repair_required with the named issue and instruction, while a fixed request is eligible.',async row=>{
      const bad=await save('qa-readiness-dynamic',dynamic);
      const good=await save('qa-readiness-fixed',fixed);
      const definition=cliRead(bad.id);
      row.actual={bad:brief(bad),good:brief(good),version:definition.current_version_id,steps:definition.steps?.map(x=>x.id)};
      assert.equal(brief(bad)?.state,'repair_required');
      assert.deepEqual(brief(bad).issues,[{step_id:'send',code:'dynamic_request'}]);
      assert.ok(brief(bad).repair_guidance.some(x=>x.step_id==='send'&&x.code==='dynamic_request'&&x.instruction.length>0));
      assert.equal(brief(bad).workflow_version_id,definition.current_version_id);
      assert.ok(row.actual.steps.includes('send'));
      assert.equal(brief(good)?.state,'eligible');
      assert.deepEqual(brief(good).issues,[]);
    });
  await goal('workflow-readiness-recovers-after-repairing-definition',doc,
    'Fixing a dynamic step makes the saved successor eligible and associates the verdict with the successor version.',async row=>{
      const slug='qa-readiness-revision';
      const initial=await save(slug,dynamic);
      const changed=await ok(route+'/'+initial.id,{...author,method:'PUT',body:definitions(slug,fixed)});
      const continued=cliRead(initial.id);
      row.actual={before:brief(initial),after:brief(changed),id:continued.id,currentVersion:continued.current_version_id};
      assert.equal(brief(initial)?.state,'repair_required');
      assert.equal(brief(changed)?.state,'eligible');
      assert.notEqual(brief(initial).workflow_version_id,brief(changed).workflow_version_id);
      assert.equal(brief(changed).workflow_version_id,continued.current_version_id);
      assert.equal(continued.id,initial.id);
    });
  await goal('workflow-readiness-schedule-evaluates-configured-environment',doc,
    'A saved schedule reports readiness for its configured production environment while an independent read retains that environment.',async row=>{
      const wf=await save('qa-readiness-scheduled-prod',dynamic);
      const result=await schedule(wf,'prod');
      const saved=await scheduled(result.id);
      row.actual={verdict:brief(result),savedEnvironment:saved?.execution_mode,savedWorkflow:saved?.workflow_id};
      assert.equal(saved?.execution_mode,'prod');
      assert.equal(saved?.workflow_id,wf.id);
      assert.equal(brief(result)?.environment,'prod');
      assert.equal(brief(result)?.state,'repair_required');
      assert.equal(brief(result)?.workflow_version_id,brief(wf)?.workflow_version_id);
    });
  await goal('workflow-readiness-paused-schedule-has-no-verdict',doc,
    'A paused schedule omits readiness. Resuming it reinstates the verdict for the same version and schedule ID.',async row=>{
      const wf=await save('qa-readiness-paused',dynamic);
      const result=await schedule(wf,'dev');
      const change=paused=>ok(sched+'/'+result.id,{...author,method:'PUT',body:{paused}});
      const paused=await change(true);
      const storedPaused=await scheduled(result.id);
      const resumed=await change(false);
      const storedActive=await scheduled(result.id);
      row.actual={before:brief(result),paused:brief(paused),storedPaused:storedPaused?.paused,
        resumed:brief(resumed),storedActive:storedActive?.paused,scheduleId:storedActive?.id};
      assert.equal(brief(result)?.state,'repair_required');
      assert.equal(Object.hasOwn(paused,'automation_readiness'),false);
      assert.equal(storedPaused?.paused,true);
      assert.deepEqual(brief(resumed),brief(result));
      assert.equal(storedActive?.paused,false);
      assert.equal(storedActive?.id,result.id);
    });
  await goal('workflow-authority-preview-keeps-run-history-empty',previewDoc,
    'Reading an authority preview leaves execution history empty; a normal harmless transform run appears independently as a positive control.',async row=>{
      const wf=await create('qa-nonexecuting-preview','return {review:"synthetic"};');
      const before=await history(wf.id);
      const metadata=await ok(route+'/'+wf.id,reader);
      const review=await ok(previewPath(wf.id,metadata.current_version_id),author);
      const after=await history(wf.id);
      const control=await run(wf.id,{});
      const id=control.result?.execution_id;
      if(id)report.executions.push(id);
      const positive=await history(wf.id);
      row.actual={before,after,control:{http:control.status,id,state:control.result?.status},positive,digest:review.digest};
      assert.deepEqual(before,[]);
      assert.deepEqual(after,before);
      assert.ok(typeof review.digest==='string'&&review.digest.length>0);
      assert.equal(control.status,200);
      assert.equal(control.result?.status,'succeeded');
      assert.deepEqual(positive,[id]);
    });
  await goal('workflow-authority-preview-suggests-finite-approval-limits',previewDoc,
    'A read-only review of an eligible version proposes a finite run limit and ordered validity dates.',async row=>{
      const workflow=await save('qa-finite-preview',fixed);
      const version=cliRead(workflow.id).current_version_id;
      const review=await ok(previewPath(workflow.id,version),author);
      const bounds=review.suggested_bounds;
      row.actual={eligible:review.eligible_for_repeated_runs,version,bounds};
      assert.equal(review.eligible_for_repeated_runs,true);
      assert.ok(Number.isInteger(bounds?.max_runs)&&bounds.max_runs>0);
      assert.ok(Date.parse(bounds.valid_until)>Date.parse(bounds.valid_from));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
