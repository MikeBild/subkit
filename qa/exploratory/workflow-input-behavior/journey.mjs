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

  function cliRead(args,path) {
    const res=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
      PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:reader.key,
      NO_COLOR:'1',NO_UPDATE_CHECK:'1',
    }});
    report.cli.push({args,exit:res.status,stdout:res.stdout,stderr:res.stderr});
    if(res.status!==0)throw new Error('Signed CLI read failed.');
    report.http.push({at:now(),path,method:'GET',status:200,surface:'CLI'});
    return JSON.parse(res.stdout);
  }
  const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
  const str={type:'string'};
  const schemaOf=id=>ok(route+'/'+id+'/input-schema',reader);
  const doc='apps/engine/src/http/reference/http-api.en.md:114-127,267-268';
  const discovery='packages/cli-core/src/engine-api/openapi.json:25151-25174,68846-68878';
  const reason='apps/engine/src/api/operations/execution-admission.ts:59-60';
  const echo='return {accepted:input.input};';
  const workflow=(slug,schema)=>create(slug,echo,{input_schema:schema});
  const executions=async id=>(await ok(endpoint+'?workflow_id='+id,reader)).items.map(r=>r.id);
  const status=r=>({http:r.status,code:r.result?.code??null,message:r.result?.message??null});
  async function positive(wf,input) {
    const reply=await run(wf.id,input);
    const id=reply.result?.execution_id;
    if(!id)return {response:status(reply)};
    report.executions.push(id);
    const saved=await ok(endpoint+'/'+id,reader);
    const cli=cliRead(['executions','show',id,'--json'],endpoint+'/'+id);
    return {id,response:status(reply),output:reply.result?.output,status:saved.status,cliId:cli.id,cliStatus:cli.status};
  }
  function checkPositive(good,value) {
    assert.equal(good.response.http,200);
    assert.equal(good.status,'succeeded');
    assert.equal(good.cliStatus,'succeeded');
    assert.equal(good.cliId,good.id);
    assert.deepEqual(good.output,{accepted:value});
  }
  async function rejectThenRecover(row,wf,bad,good,expected=good) {
    const before=await executions(wf.id);
    const refusal=await run(wf.id,bad);
    const after=await executions(wf.id);
    const recovered=await positive(wf,good);
    const final=await executions(wf.id);
    row.actual={refusal:status(refusal),before,after,recovered,final};
    assert.equal(refusal.status,400);
    assert.equal(refusal.result?.code,'input_schema_violation');
    assert.deepEqual(before,[]);
    assert.deepEqual(after,before);
    checkPositive(recovered,expected);
    assert.deepEqual(final,[recovered.id]);
  }

  await goal('workflow-discover-no-input-as-explicit-none',discovery,
    'A workflow with neither a declared schema nor references exposes none, not a synthetic input form.',async row=>{
      const none=await create('qa-no-input-discovery','return {worked:true};');
      const inferred=await create('qa-with-input-discovery','return {value:input.input.note};');
      const n=await schemaOf(none.id), yes=await schemaOf(inferred.id);
      const cli=cliRead(['workflows','get',none.id],route+'/'+none.id);
      row.actual={none:n,inferred:yes,cliSchema:cli.input_schema};
      assert.deepEqual(n,{source:'none',schema:null});
      assert.equal(cli.input_schema,null);
      assert.equal(yes.source,'synthesized');
      assert.ok(Object.hasOwn(yes.schema.properties,'note'));
    });
  await goal('workflow-declared-input-contract-overrides-inference',discovery,
    'An author-declared input shape wins over unrelated field references in the step.',async row=>{
      const declared=obj({official:str},['official']);
      const draft=await create('qa-author-input-precedence','return {fallback:input.input.incidental};',{input_schema:declared});
      const found=await schemaOf(draft.id);
      const cli=cliRead(['workflows','get',draft.id],route+'/'+draft.id);
      row.actual={found,cliSchema:cli.input_schema};
      assert.equal(found.source,'declared');
      assert.deepEqual(found.schema,declared);
      assert.deepEqual(cli.input_schema,declared);
      assert.equal(Object.hasOwn(found.schema.properties,'incidental'),false);
    });
  await goal('workflow-required-omission-does-not-create-a-run',doc+'; '+reason,
    'Omitting a required field yields the admission reason and no execution. Supplying it creates and completes one run.',async row=>{
      const wf=await workflow('qa-required-input-omitted',obj({dispatch:str},['dispatch']));
      await rejectThenRecover(row,wf,undefined,{dispatch:'Route 43'});
      assert.match(row.actual.refusal.message,/dispatch/);
    });
  await goal('workflow-nested-extra-field-does-not-create-a-run',doc+'; '+reason,
    'An undeclared nested field violates the closed object contract without creating a run. A corrected object works.',async row=>{
      const wf=await workflow('qa-strict-nested-input',obj({route:obj({name:str},['name'])},['route']));
      await rejectThenRecover(row,wf,{route:{name:'North',obsolete:true}},{route:{name:'North'}});
    });
  await goal('workflow-optional-object-distinguishes-omission-from-null',doc+'; '+reason,
    'Explicit null violates an object contract, but an omitted optional object is read back as an empty object.',async row=>{
      const wf=await workflow('qa-optional-input-object',obj({note:str}));
      await rejectThenRecover(row,wf,null,undefined,{});
    });
  await goal('workflow-input-union-selects-the-matching-branch',doc+'; '+reason,
    'A workflow with exclusive object alternatives rejects fields from the wrong branch and accepts an intact matching object.',async row=>{
      const schema={oneOf:[obj({branch:{const:'mail'},address:str},['branch','address']),
        obj({branch:{const:'queue'},queue:str},['branch','queue'])]};
      const wf=await workflow('qa-exclusive-input-union',schema);
      await rejectThenRecover(row,wf,{branch:'mail',queue:'south'},{branch:'queue',queue:'south'});
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
