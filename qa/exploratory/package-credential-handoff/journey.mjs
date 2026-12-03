import assert from 'node:assert/strict';
import {randomBytes, createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync, appendFileSync} from 'node:fs';
import {spawn, execFileSync} from 'node:child_process';

const runtime = process.env.QA_RUNTIME;
const out = process.env.QA_PORTABILITY_OUTPUT;
const slug = 'portable-dispatch';
const record = (event, data) => appendFileSync(out + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...data}) + '\n');
const credentials = Object.fromEntries(['source','target'].map(role => [role, randomBytes(24).toString('hex')]));
const counts = {source: 0, target: 0};
const receiver = createServer(async (req, res) => {
  const [, role, route] = req.url?.split('/') ?? [];
  if (!(role in credentials)) {res.writeHead(404); return res.end();}
  const match = req.headers.authorization === 'Bearer ' + credentials[role];
  if (route === 'dispatch') counts[role]++;
  record('receiver', {role, route, method: req.method, credential_matches: match});
  res.writeHead(match ? 200 : 401, {'content-type': 'application/json'});
  res.end(JSON.stringify(match ? {receipt: role + '-dispatch-ok'} : {code: 'missing_or_wrong_fixture_credential'}));
});
await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
const provider = 'http://127.0.0.1:' + receiver.address().port;
const budget = role => ({
  origin: readFileSync(runtime + '/' + role + '/origin','utf8').trim(),
  bootstrap: readFileSync(runtime + '/' + role + '/bootstrap','utf8'),
  role,
});
const source = budget('source'), target = budget('target');
for (const workspace of [source, target]) assert.equal(new URL(workspace.origin).hostname, '127.0.0.1');
let browser, failed = false;
function goal(id, expected, actual, pass) {
  record('goal', {id, expected, actual, status: pass ? 'passed' : 'failed'});
  failed ||= !pass;
}
async function api(w, path, {method = 'GET', body, status, key = w.key, dev = false} = {}) {
  const response = await fetch(w.origin + path, {method, redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {'Content-Type': 'application/json', ...(key && {authorization: 'Bearer ' + key}),
      ...(dev && {'x-subkit-environment': 'dev'})},
    ...(body !== undefined && {body: JSON.stringify(body)}),
  });
  const data = await response.json().catch(() => ({}));
  record('http', {workspace: w.role, method, route: path.replaceAll(/[a-f0-9-]{36}/g, ':id'),
    status: response.status, code: data.code});
  if (status !== undefined) assert.equal(response.status, status, w.role + ' ' + path.split('/').slice(0,3).join('/') + ' ' + data.code);
  return {status: response.status, data};
}
async function bootstrap(w) {
  const init = (await api(w, '/v1/bootstrap/complete', {method: 'POST', status: 200, body: {
    token: w.bootstrap, tenant_name: 'Synthetic portability ' + w.role,
    admin_email: w.role + '@subkit-qa.example', llm_provider: 'mock', llm_api_key: 'mock',
  }})).data;
  w.tenant = init.tenant_id;
  w.key = (await api(w, '/v1/identity/api-keys', {method: 'POST', status: 201, key: init.api_key,
    body: {name: 'Synthetic package operator', owner_kind: 'user', owner_id: init.user_id},
  })).data.plaintext_key;
  await api(w, '/v1/settings/egress.mode', {method: 'PUT', status: 200, body:{value:'permissive'}});
}
async function cli(w, args) {
  const result = await new Promise((resolve,reject) => {
    const cmd = spawn(process.env.QA_CLI, args, {env: {PATH: process.env.PATH,
      HOME: runtime + '/' + w.role + '/home', SUBKIT_ENGINE_URL: w.origin,
      SUBKIT_API_KEY: w.key, NO_UPDATE_CHECK:'1'}, timeout:90000});
    let stdout = '';
    cmd.stdout.on('data', bytes => stdout += bytes);
    cmd.stderr.resume();
    cmd.on('error', reject);
    cmd.on('close', exit => resolve({exit,stdout}));
  });
  record('cli', {workspace:w.role, command: args.slice(0,2).join(' '), exit:result.exit});
  assert.equal(result.exit,0, w.role + ' ' + args.slice(0,2).join(' '));
  return JSON.parse(result.stdout);
}
const rows = value => Array.isArray(value) ? value : value.items;
async function list(w,path) {return rows((await api(w,path,{status:200})).data);}
async function attach(w,id) {
  return api(w, '/v1/connectors/' + id + '/credentials', {method:'POST',status:201,
    body:{mode:'bearer',token:credentials[w.role]}});
}
async function grant(w, workflow, version, start) {
  const path = '/v1/workflows/' + workflow;
  const preview = (await api(w,path + '/versions/' + version + '/authority-preview?environment=dev',{status:200})).data;
  const context = await browser.newContext({viewport:{width:1440,height:960}});
  try {
    const page=await context.newPage();
    await page.goto(w.origin);
    await page.getByTestId('auth-provider-api-key').click();
    const field=page.locator('input[name="api_key"]');
    await field.fill(w.key);
    await field.locator('xpath=ancestor::form').locator('button[type="submit"]').click();
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
    const result=await page.evaluate(async ({path,data}) => {
      const session=await fetch('/v1/cockpit/bootstrap');
      const csrf=(await session.json()).csrf_token;
      const response=await fetch(path, {method:'POST',
        headers:{'Content-Type':'application/json','x-subkit-csrf':csrf},body:JSON.stringify(data)});
      const body=await response.json();
      return {status:response.status,id:body.id,code:body.code};
    }, {path:path+'/execution-authorities',data:{workflow_version_id:version,
      execution_environment:'dev',expected_manifest_digest:preview.digest,
      valid_from:preview.suggested_bounds.valid_from,
      valid_until:new Date(Date.now()+1800000).toISOString(),max_runs:3,start_run:start,
      ...(w.role==='target' && {activation:{expected_current_version_id:null}})}});
    record('browser-approval',{workspace:w.role, status:result.status,code:result.code,start_run:start});
    assert.equal(result.status,201);
    return result.id;
  } finally {await context.close();}
}
try {
  await bootstrap(source);
  await bootstrap(target);
  assert.notEqual(source.tenant,target.tenant);
  assert.equal((await list(target,'/v1/connectors')).length,0);
  const connector=(await api(source,'/v1/connectors',{method:'POST',status:201,body:{
    name:'Portable dispatch service',slug:'portable-dispatch-service',driver:'http',environment:'dev',
    auth_type:'bearer',base_url:provider+'/source',config:{probe_endpoint:{method:'GET',path:'/probe',expected_status:[200,200]}},
  }})).data;
  await attach(source,connector.id);
  const definition={name:'Portable dispatch',slug,description:'User-authored dispatch checklist.\nReview destination credentials before sending.',
    steps:[{id:'send',kind:'request',connector_id:connector.id,path:'/dispatch',method:'POST',body:{task:'synthetic'},
      boundary:{variables:{},max_body_bytes:128,max_calls:1}}]};
  const workflow=(await api(source,'/v1/workflows',{method:'POST',status:201,body:definition})).data;
  await api(source, '/v1/workflows/' + workflow.id + '/metadata', {method:'PATCH',status:200,
    body:{category:'qa-portability-dispatch'}});
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??'/usr/bin/chromium'});
  await grant(source,workflow.id,workflow.current_version_id,false);
  const archive=runtime+'/portable.zip';
  const exported=await cli(source,['packages','export','--out',archive,'--only','workflow','--category','qa-portability-dispatch','--json']);
  const digest=createHash('sha256').update(readFileSync(archive)).digest('hex');
  assert.equal(exported.sha256,digest);
  const content=JSON.parse(execFileSync('python3',['-c',`
import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    m=json.loads(z.read("manifest.json"))
    print(json.dumps({"items":[[i["kind"],i["key"]] for i in m["items"]]}))
`,archive],{encoding:'utf8'}));
  const artifactScan=execFileSync('python3',['-c',`
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    for n in z.namelist():
        sys.stdout.buffer.write(z.read(n))
`,archive]);
  const archiveHasSourceCredential=artifactScan.includes(Buffer.from(credentials.source));
  await cli(target,['packages','import',archive,'--yes','--json']);
  const targetWorkflow=(await list(target,'/v1/workflows')).find(row=>row.slug===slug);
  const targetConnector=(await list(target,'/v1/connectors')).find(row=>row.slug===connector.slug);
  assert.ok(targetWorkflow && targetConnector);
  const workflowPath='/v1/workflows/'+targetWorkflow.id;
  const draft=(await api(target,workflowPath+'/draft',{status:200})).data;
  const targetDetail=(await api(target,'/v1/connectors/'+targetConnector.id,{status:200})).data;
  const authorities=await list(target,workflowPath+'/execution-authorities');
  const sourceAuthorizations=await list(source,'/v1/workflows/'+workflow.id+'/execution-authorities');
  const existingRuns=await list(target,'/v1/executions?workflow_id='+targetWorkflow.id);
  const early=await api(target,'/v1/executions',{method:'POST',dev:true,body:{
    source:'saved',workflow_id:targetWorkflow.id,hold_writes:false,input:{},
  }});
  const afterEarly=await list(target,'/v1/executions?workflow_id='+targetWorkflow.id);
  const matchesDescription=(draft.definition??draft.draft?.definition)?.description===definition.description;
  const targetCredentialCount=targetDetail.credentials?.length;
  const separate=targetWorkflow.id!==workflow.id && targetConnector.id!==connector.id;
  goal('package-workflow-credential-and-approval-separation',
    'The dependency is recreated without credentials or source grant, and the imported draft cannot run live',
    {separate_workspaces:source.tenant!==target.tenant,separate_ids:separate,archive_sha256:digest,items:content.items,
      archive_has_source_credential:archiveHasSourceCredential,target_credentials:targetCredentialCount,
      source_grants:sourceAuthorizations.length,target_grants:authorities.length,description_preserved:matchesDescription,
      draft_fields:Object.keys(draft),pre_review_http:early.status,pre_review_code:early.data.code,
      executions_before:existingRuns.length,executions_after:afterEarly.length,dispatches:{...counts}},
    separate && content.items.length===2 && content.items.some(([kind])=>kind==='connector') && !archiveHasSourceCredential &&
      targetCredentialCount===0 && sourceAuthorizations.length===1 && authorities.length===0 &&
      matchesDescription && early.status>=400 && existingRuns.length===0 && afterEarly.length===0 &&
      counts.source===0 && counts.target===0);
  await api(target,'/v1/connectors/'+targetConnector.id,{method:'PATCH',status:200,
    body:{base_url:provider+'/target'}});
  await attach(target,targetConnector.id);
  const targetVersion=draft.version_id??draft.draft_version_id??draft.draft?.version_id;
  assert.match(targetVersion,/^[a-f0-9-]{36}$/);
  const grantId=await grant(target,targetWorkflow.id,targetVersion,false);
  const activated=(await api(target,workflowPath,{status:200})).data;
  assert.equal(activated.current_version_id,targetVersion);
  const beforeDispatch={...counts};
  const live=await api(target,'/v1/executions',{method:'POST',status:200,dev:true,body:{
    source:'saved',workflow_id:targetWorkflow.id,execution_authority_id:grantId,input:{},
  }});
  const reopened=(await api(target,'/v1/executions/'+live.data.execution_id,{status:200})).data;
  const freshSource=(await api(source,'/v1/workflows/'+workflow.id,{status:200})).data;
  goal('package-workflow-rebind-and-run-after-review',
    'The destination operator supplies their own credential, approves the draft and sends exactly one dispatch to the destination',
    {execution:reopened.status,execution_id:live.data.execution_id,target_version_matches:reopened.workflow_version_id===targetVersion,
      source_version_unchanged:freshSource.current_version_id===workflow.current_version_id,
      before_dispatch:beforeDispatch,after_dispatch:{...counts}},
    reopened.status==='succeeded' && reopened.workflow_version_id===targetVersion &&
      beforeDispatch.source===0 && beforeDispatch.target===0 && counts.source===0 && counts.target===1 &&
      freshSource.current_version_id===workflow.current_version_id);
} catch (error) {
  record('interrupted',{reason:String(error.message).replaceAll(/[a-f0-9-]{36}/g,':id')});
  throw error;
} finally {await browser?.close();receiver.close();}
if(failed) process.exitCode=1;
