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

  const list=(options={})=>ok(endpoint+'?'+new URLSearchParams(options),reader);
  const ids=x=>x.items.map(row=>row.id).sort();
  const def = slug=>({slug,name:slug,steps:[{kind:'transform',id:'report',language:'javascript',expression:'return {marker:"routine fixture"};'}]});
  const fixture=slug=>ok(route,{...author,method:'POST',body:def(slug)},201);
  function invoke(args) {
    const cli=spawnSync(env.QA_SIGNED_CLI,['workflows','run',...args],{encoding:'utf8',timeout:25000,env:{
      PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:authorKey,
      NO_COLOR:'1',NO_UPDATE_CHECK:'1',
    }});
    report.cli.push({args,exit:cli.status,stdout:cli.stdout,stderr:cli.stderr});
    if(cli.status!==0)throw new Error('Signed CLI launch failed: '+cli.stderr.slice(0,200));
    const out=JSON.parse(cli.stdout);
    report.http.push({at:now(),path:endpoint,method:'POST',status:200,surface:'CLI'});
    return out;
  }
  async function reopen(result) {
    if(!result.execution_id)throw new Error('No execution identifier in launch reply');
    if(!report.executions.includes(result.execution_id))report.executions.push(result.execution_id);
    return ok(endpoint+'/'+result.execution_id,reader);
  }
  const W=await fixture('qa-current-name');
  const V=await fixture('qa-neighbor-workflow');
  const from=new Date(Date.now()-60000).toISOString();
  const A=await reopen(await ok(endpoint,{...author,method:'POST',body:{source:'saved',workflow_id:W.id,input:{}}}));
  const B=await reopen(invoke([W.id]));
  const C=await reopen(invoke([V.id]));
  const to=new Date(Date.now()+60000).toISOString();
  const listBasis='packages/cli-core/src/engine-api/openapi.json:69103-69223; apps/engine/src/api/operations/executions.ts:53-61';
  const summary=row=>({id:row.id,workflow:row.workflow_id,source:row.request_source,status:row.status});

  await goal('execution-history-preserves-original-start-channel',listBasis,
    'A workflow history retains the original CLI and API channels and separates their runs when filtered.',async row=>{
      const all=await list({workflow_id:W.id});
      const cli=await list({workflow_id:W.id,request_source:'cli'});
      const apiRows=await list({workflow_id:W.id,request_source:'api'});
      row.actual={details:[A,B].map(summary),all:ids(all),cli:ids(cli),api:ids(apiRows)};
      assert.equal(A.request_source,'api');
      assert.equal(B.request_source,'cli');
      assert.deepEqual(row.actual.all,[A.id,B.id].sort());
      assert.deepEqual(row.actual.cli,[B.id]);
      assert.deepEqual(row.actual.api,[A.id]);
    });
  await goal('execution-stats-groups-start-channels-without-double-counting',
    'packages/cli-core/src/engine-api/openapi.json:52665-52691,52745-52792',
    'Statistics group two CLI and one direct API run without duplication; the per-channel counts reconcile with the reopened executions.',async row=>{
      const result=await ok('/v1/stats/executions?'+new URLSearchParams({from,to,bucket:'hour',group_by:'request_source',fill:'none'}),author);
      const counts=Object.fromEntries(result.groups.map(g=>[g.key.request_source,g.totals.executions]));
      row.actual={counts,total:result.totals.executions.count,details:[A,B,C].map(summary)};
      assert.equal(new Set([A.id,B.id,C.id]).size,3);
      assert.deepEqual(counts,{api:1,cli:2});
      assert.equal(result.totals.executions.count,3);
    });
  await goal('execution-history-search-reopens-run-after-workflow-display-rename',
    listBasis+'; apps/engine/src/execution/list.ts:70-86',
    'After renaming a workflow without changing its slug, its earlier runs can be found by the new display name with the same IDs.',async row=>{
      const old='Synthetic before display title';
      const replacement='Synthetic updated dispatch title';
      const patch=name=>ok(route+'/'+W.id+'/metadata',{...author,method:'PATCH',body:{name}});
      await patch(old);
      const before=ids(await list({q:old}));
      await patch(replacement);
      const after=ids(await list({q:replacement}));
      const obsolete=ids(await list({q:old}));
      const current=await ok(route+'/'+W.id,reader);
      row.actual={before,after,obsolete,name:current.name,slug:current.slug};
      assert.deepEqual(before,[A.id,B.id].sort());
      assert.deepEqual(after,before);
      assert.deepEqual(obsolete,[]);
      assert.equal(current.name,replacement);
      assert.equal(current.slug,W.slug);
    });
  await goal('execution-draft-run-leaves-saved-workflow-inventory-untouched',
    'apps/subkit/src/commands/workflows.ts:255-279,389-403; apps/engine/src/http/reference/http-api.en.md:114-125',
    'A CLI draft completes and can be reopened as an execution, without adding its definition to the saved inventory.',async row=>{
      const name='qa-unsaved-draft';
      const filename=env.QA_RUNTIME+'/qa-draft.json';
      const before=await ok(route+'?q='+name,reader);
      writeFileSync(filename,JSON.stringify(def(name)));
      const started=invoke(['--draft',filename,'--name',name]);
      const saved=await reopen(started);
      const after=await ok(route+'?q='+name,reader);
      row.actual={before:ids(before),after:ids(after),execution:summary(saved),result:started.output};
      assert.equal(saved.status,'succeeded');
      assert.equal(saved.workflow_id,null);
      assert.equal(saved.request_source,'cli');
      assert.deepEqual(started.output,{marker:'routine fixture'});
      assert.deepEqual(ids(before),[]);
      assert.deepEqual(ids(after),[]);
      assert.ok((await ok(route,reader)).items.some(wf=>wf.id===V.id));
    });
  await goal('execution-idempotent-replay-crosses-cli-and-http',
    'apps/engine/src/http/reference/http-api.en.md:129-150; packages/cli-core/src/engine-api/openapi.json:26108-26122',
    'A key first used in a direct HTTP call replays the original execution when sent by the CLI, and only one run exists.',async row=>{
      const wf=await fixture('qa-cross-surface-replay');
      const key='fixture-'+randomUUID();
      const start=await api(endpoint,{...author,method:'POST',headers:{'idempotency-key':key,'x-subkit-environment':'dev'},
        body:{source:'saved',workflow_id:wf.id,input:{},async:true}});
      const original=await reopen(start.result);
      const replay=invoke([wf.id,'--idempotency-key',key,'--input','{}','--environment','dev']);
      const history=await list({workflow_id:wf.id});
      row.actual={http:start.status,original:summary(original),replay:{id:replay.execution_id,flag:replay.idempotent_replay},history:ids(history)};
      assert.equal(start.status,202);
      assert.equal(replay.execution_id,original.id);
      assert.equal(replay.idempotent_replay,true);
      assert.deepEqual(ids(history),[original.id]);
    });
  await goal('execution-history-intersects-start-channel-and-workflow',listBasis,
    'Filtering by workflow and start channel together excludes both another workflow and a run that used another channel.',async row=>{
      const cli=await list({request_source:'cli'});
      const w=await list({workflow_id:W.id});
      const intersection=await list({workflow_id:W.id,request_source:'cli'});
      row.actual={allCli:ids(cli),workflow:ids(w),intersection:ids(intersection),total:intersection.total};
      assert.ok(ids(cli).includes(C.id));
      assert.ok(ids(w).includes(A.id));
      assert.deepEqual(ids(intersection),[B.id]);
      assert.equal(intersection.total,1);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
