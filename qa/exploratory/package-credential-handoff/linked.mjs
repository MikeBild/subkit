import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync, appendFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {spawn, execFileSync} from 'node:child_process';

const runtime = process.env.QA_RUNTIME;
const out = process.env.QA_PORTABILITY_OUTPUT;
const slug = 'portable-dispatch';
const record = (event, data) => appendFileSync(out + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...data}) + '\n');
const calls=[];
const receiver=createServer((req,res)=>{
  const match=/^\/(source|target)\/v1\/lane$/.exec(req.url??'');
  if(req.method!=='GET'||!match){res.writeHead(404).end();return;}
  const site=match[1], result={site,lane:site==='source'?'NORTH-4':'SOUTH-8'};
  calls.push(result);
  record('receiver-read',result);
  res.writeHead(200,{'content-type':'application/json',connection:'close'}).end(JSON.stringify(result));
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
const provider='http://127.0.0.1:'+receiver.address().port;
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
  if (result.exit!==0) throw new Error(w.role+' CLI '+args.slice(0,2).join(' ')+' exit '+result.exit);
  assert.equal(result.exit,0, w.role + ' ' + args.slice(0,2).join(' '));
  return JSON.parse(result.stdout);
}
const rows = value => Array.isArray(value) ? value : value.items;
async function list(w,path) {return rows((await api(w,path,{status:200})).data);}
async function grant(w, workflow, version, start, previous = null) {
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
      ...(w.role==='target' && {activation:{expected_current_version_id:previous}})}});
    record('browser-approval',{workspace:w.role, status:result.status,code:result.code,start_run:start});
    assert.equal(result.status,201);
    return result.id;
  } finally {await context.close();}
}
const childSlug='portable-carrier-lane';
const connectorSlug='portable-carrier-local';
const archive=runtime+'/carrier.zip';
const workflowPath=id=>'/v1/workflows/'+id;
const save=async(w,definition)=>(await api(w,'/v1/workflows',{method:'POST',status:201,body:definition})).data;
const draft=async(w,id)=>(await api(w,workflowPath(id)+'/draft',{status:200})).data;
const read=async(w,id)=>(await api(w,workflowPath(id),{status:200})).data;
const lookup=async(w,resource,name)=>(await list(w,'/v1/'+resource)).find(item=>item.slug===name);
function pickPlan(result) {
  return result.plan.items.map(item=>({kind:item.kind,key:item.key,action:item.action,reason:item.reason}));
}
async function run(w,id,version,authority) {
  const before=calls.length;
  const result=await api(w,'/v1/executions',{method:'POST',status:200,dev:true,body:{
    source:'saved',workflow_id:id,execution_authority_id:authority,hold_writes:false,input:{},
  }});
  const detail=(await api(w,'/v1/executions/'+result.data.execution_id,{status:200})).data;
  const observed={id:detail.id,version:detail.workflow_version_id,status:detail.status,
    result:result.data.output,report:detail.result_markdown,siteCalls:calls.slice(before)};
  record('saved-run',{workspace:w.role,...observed});
  assert.equal(detail.workflow_version_id,version);
  return observed;
}
try {
  await bootstrap(source);
  await bootstrap(target);
  assert.notEqual(source.tenant,target.tenant);
  assert.equal((await list(target,'/v1/connectors')).length,0);
  const connector=(await api(source,'/v1/connectors',{method:'POST',status:201,body:{
    name:'Local carrier lookup',slug:connectorSlug,driver:'http',environment:'dev',
    auth_type:'none',base_url:provider+'/source',
  }})).data;
  const child=await save(source,{name:'Portable carrier lane',slug:childSlug, steps:[
    {id:'read',kind:'request',connector_id:connector.id,method:'GET',path:'/v1/lane'}],
    output_transform:'$scope.read.data'});
  const parent=await save(source,{name:'Portable carrier dispatch',slug,steps:[
    {id:'lookup',kind:'call',workflow_slug:childSlug,input:{}},
    {id:'receipt',kind:'transform',depends_on:['lookup'],language:'javascript',
     expression:'const result=input.scope.lookup.data.output;return {result_markdown:"Dispatch lane: "+result.lane,site:result.site,lane:result.lane};'}]});
  await api(source,workflowPath(parent.id)+'/metadata',{method:'PATCH',status:200,body:{category:'qa-carrier-package'}});
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  await grant(source,child.id,child.current_version_id,false);
  const sourceGrant=await grant(source,parent.id,parent.current_version_id,false);
  const exported=await cli(source,['packages','export','--only','workflow','--category','qa-carrier-package','--out',archive,'--json']);
  const sha256=createHash('sha256').update(readFileSync(archive)).digest('hex');
  assert.equal(exported.sha256,sha256);
  const members=JSON.parse(execFileSync('python3',['-c',`
import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 print(json.dumps([(i["kind"],i["key"]) for i in json.loads(z.read("manifest.json"))["items"]]))
`,archive],{encoding:'utf8'}));
  copyFileSync(archive,out+'/synthetic-carrier-package.zip');
  const first=await cli(target,['packages','import',archive,'--yes','--json']);
  record('first-import',{sha256,members,plan:pickPlan(first)});
  assert.equal(members.length,3);
  assert.equal(calls.length,0);
  const targetParent=await lookup(target,'workflows',slug);
  const targetChild=await lookup(target,'workflows',childSlug);
  const targetConnector=await lookup(target,'connectors',connectorSlug);
  assert.ok(targetParent&&targetChild&&targetConnector);
  assert.notEqual(targetChild.id,child.id);
  assert.notEqual(targetConnector.id,connector.id);
  const parentDraft=await draft(target,targetParent.id);
  const childDraft=await draft(target,targetChild.id);
  assert.equal(childDraft.definition.steps[0].connector_id,targetConnector.id);
  assert.equal(parentDraft.definition.steps[0].workflow_slug,childSlug);
  const replay=await cli(target,['packages','import',archive,'--yes','--json']);
  const unchanged=pickPlan(replay);
  record('identical-reimport',{plan:unchanged});
  await api(target,'/v1/connectors/'+targetConnector.id,{method:'PATCH',status:200,body:{base_url:provider+'/target'}});
  await grant(target,targetChild.id,childDraft.version_id,false);
  const file=runtime+'/target-parent.json';
  writeFileSync(file,JSON.stringify(parentDraft.definition));
  const preview=await cli(target,['workflows','preview',file,'--environment','dev']);
  record('preview',{status:preview.status,holdWrites:preview.hold_writes,result:preview.output,receiverReads:calls.slice()});
  assert.equal((await read(target,targetParent.id)).current_version_id,null);
  const noSourcePreview=calls.every(row=>row.site==='target');
  const targetGrant=await grant(target,targetParent.id,parentDraft.version_id,false);
  const targetOutput=await run(target,targetParent.id,parentDraft.version_id,targetGrant);
  const sourceOutput=await run(source,parent.id,parent.current_version_id,sourceGrant);
  goal('package-portable-parent-executes-target-local-child',
    'The installed parent invokes the rebased child against the target service; the source chain still produces its own lane.',
    {targetOutput,sourceOutput,noSourcePreview,previewStatus:preview.status},
    noSourcePreview && preview.hold_writes===true && targetOutput.status==='succeeded' &&
      targetOutput.report==='Dispatch lane: SOUTH-8'&&targetOutput.siteCalls.length===1&&targetOutput.siteCalls[0].site==='target'&&
      sourceOutput.status==='succeeded'&&sourceOutput.report==='Dispatch lane: NORTH-4'&&
      sourceOutput.siteCalls.length===1&&sourceOutput.siteCalls[0].site==='source');
  const changed=structuredClone(childDraft.definition);
  changed.output_transform='{"site": $scope.read.data.site, "lane": "LOCAL-3"}';
  const pending=(await api(target,workflowPath(targetChild.id)+'/draft',{method:'PUT',status:200,body:{
    definition:changed,expected_draft_version_id:null,expected_current_version_id:childDraft.version_id}})).data;
  await grant(target,targetChild.id,pending.version_id,false,childDraft.version_id);
  const retry=await cli(target,['packages','import',archive,'--yes','--json']);
  const conflicts=pickPlan(retry);
  const retained=await read(target,targetChild.id);
  goal('package-keep-locally-edited-shared-child-on-reimport',
    'Identical archive is unchanged before local edits. After approving a local child edit, reimport identifies its conflict and retains its exact active version.',
    {unchanged,conflicts,retainedVersion:retained.current_version_id,expectedVersion:pending.version_id},
    unchanged.length===3&&unchanged.every(row=>row.action==='unchanged')&&
    conflicts.some(row=>row.kind==='workflow'&&row.key===childSlug&&row.action==='conflict')&&
    retained.current_version_id===pending.version_id);
} catch(error) {
  record('interrupted',{reason:String(error.message).replaceAll(/[a-f0-9-]{36}/g,':id')});
  throw error;
} finally {
  await browser?.close();
  await new Promise(resolve=>receiver.close(resolve));
}
if(failed) process.exitCode=1;
