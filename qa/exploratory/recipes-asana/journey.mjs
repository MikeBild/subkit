import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { startAsana } from './fixture.mjs';
import { pathToFileURL } from 'node:url';
import { errorText, explainUnreached, installRecipe, unboundRefusalFailures, verdictFor } from '../recipes-monday/recipe-harness.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Asana Handoff';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, owner;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
async function activate(page, draft, key) {
  const path = '/v1/workflows/' + draft.workflow_id;
  const review = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200, {key});
  return page.evaluate(async ({ path, payload }) => {
    const { csrf_token } = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'x-subkit-csrf': csrf_token,
    }, body: JSON.stringify(payload) });
    return { status: response.status, code: (await response.json().catch(() => null))?.code };
  }, { path: path + '/activate-draft', payload: { workflow_version_id: draft.version_id,
    expected_current_version_id: null, expected_manifest_digest: review.digest, execution_environment: 'dev' } });
}

import { randomBytes } from 'node:crypto';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=object=>createHash('sha256').update(JSON.stringify(object)).digest('hex');
const credentials=Object.fromEntries(['coordinator','collaborator'].map(name=>[name,randomBytes(20).toString('hex')]));
secrets.push(...Object.values(credentials));
let fixture;
results.goals=['select-workspace-project-and-task','assign-selected-task-to-correct-identity','collaborator-updates-comments-and-completes']
  .map(id=>({id,status:'pending'}));
const redacted=error=>errorText({message:secrets.filter(Boolean).reduce((msg,secret)=>msg.replaceAll(secret,'[redacted]'),String(error.message))});
results.recipes=[];
async function goal(id,run){
  const row=results.goals.find(entry=>entry.id===id);
  stage='prerequisite';
  try{await run(row);row.status='passed';}
  catch(error){
    row.status=verdictFor(error,stage);
    row.diagnostic={stage,summary:redacted(error),location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
    process.exitCode=1;
  }
}
try{
  fixture=await startAsana(credentials);
  const boot=await api('/v1/bootstrap/complete',200,{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP,admin_email:'asana-coordinator@example.test',tenant_name:oldName,llm_provider:'mock',llm_api_key:'mock',
  }});
  secrets.push(boot.api_key);
  const key=await keyFor(boot.user_id,boot.api_key);
  stage='configure isolated approved fixture and catalog';
  await api('/v1/settings/egress.mode',200,{key,method:'PUT',body:{value:'permissive'}});
  await pause(1500);
  const connector=await api('/v1/connectors',201,{key,method:'POST',body:{
    name:'Synthetic Asana',slug:'asana',driver:'http',auth_type:'bearer',environment:'dev',
    base_url:fixture.origin,template_slug:'asana',
  }});
  async function selectProfile(actor){
    stage='select-profile';
    await api('/v1/connectors/'+connector.id+'/credentials',201,{key,method:'POST',body:{mode:'bearer',token:credentials[actor]}});
  }
  await selectProfile('coordinator');
  const catalog='/v1/connector-templates/asana/recipes';
  const list=await api(catalog,200,{key});
  assert.equal(list.recipes.length,10);
  const recipes=new Map();
  for(const item of list.recipes){
    const recipe=await api(catalog+'/'+item.slug,200,{key});
    recipes.set(item.slug,recipe);
    const [step]=recipe.workflow.steps;
    results.recipes.push({slug:item.slug,version:recipe.version,hash:hash(recipe.workflow),
      inputs:recipe.workflow.input_schema??null,request:step});
  }
  stage='browser-and-members';
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
  browser=await chromium.launch({executablePath:env.CHROMIUM_BIN??'/usr/bin/chromium'});
  owner=await signIn(key,boot.user_id);
  const collaborators=await api('/v1/identity/users',201,{key,method:'POST',body:{
    email:'asana-collaborator@example.test',display_name:'Synthetic collaborator',role:'member',invite:{},
  }});
  secrets.push(collaborators.invite.plaintext_token);
  await api('/v1/identity/invites/redeem',200,{method:'POST',body:{token:collaborators.invite.plaintext_token}});
  const collaboratorKey=await keyFor(collaborators.id,boot.api_key);
  const collaborator=await signIn(collaboratorKey,collaborators.id);
  const submitted=new Map();
  let sequence=0;
  results.executions=[];
  async function execute(slug,input,actor={key,page:owner}){
    const row={slug,input,actor:actor===collaborating?'collaborator':'coordinator'};
    results.executions.push(row);
    const recipe=recipes.get(slug);
    const fixedWrite=recipe.workflow.steps.some(step=>step.method!=='GET');
    const suffix=fixedWrite?'-'+hash(input).slice(0,10):'';
    const slot=slug+suffix;
    let prepared=submitted.get(slot);
    if(!prepared){
      stage='bind';
      const definition=installRecipe(recipe,'asana',connector.id);
      definition.slug='qa-asana-bound-'+slug+suffix;
      if(fixedWrite) for(const step of definition.steps){
        step.path=step.path.replace('${input.task}',input.task);
        step.body={data:slug==='add-comment'?{text:input.text}:input.data};
      }
      row.submittedSteps=definition.steps;
      stage='save';
      const draft=await api('/v1/workflows/drafts',201,{key,method:'POST',body:{definition}});
      const path='/v1/workflows/'+draft.workflow_id;
      stage='review';
      const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',200,{key});
      row.review={eligible:preview.eligible_for_repeated_runs,issues:preview.manifest.issues};
      stage='activate';
      const writes=definition.steps.some(step=>step.method!=='GET');
      let authority;
      if(writes){
        const grant=await owner.evaluate(async ({path,body})=>{
          const {csrf_token}=await(await fetch('/v1/cockpit/bootstrap')).json();
          const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf_token},body:JSON.stringify(body)});
          return {http:response.status,data:await response.json()};
        },{path:path+'/execution-authorities',body:{
          workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
          valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:15,activation:{expected_current_version_id:null},
        }});
        row.grant={http:grant.http,code:grant.data.code,message:grant.data.message};
        assert.equal(grant.http,201);
        authority=grant.data.id;
      }else{
        row.activation=await activate(owner,draft,key);
        assert.equal(row.activation.status,200);
      }
      prepared={draft,authority,submittedHash:hash(definition)};
      submitted.set(slot,prepared);
    }
    row.workflow=prepared.draft.workflow_id;
    row.submittedHash=prepared.submittedHash;
    const before=fixture.journal.length;
    stage='run';
    const started=await api('/v1/executions',200,{key:actor.key,method:'POST',body:{
      source:'saved',workflow_id:row.workflow,input,idempotency_key:'asana-'+(++sequence),
      ...(prepared.authority&&{execution_authority_id:prepared.authority}),
    }});
    row.id=started.execution_id;
    for(let i=0;i<35;i++){
      const detail=await api('/v1/executions/'+row.id,200,{key:actor.key});
      if(['succeeded','failed','timed_out','aborted'].includes(detail.status)){
        row.status=detail.status;
        row.steps=(await api('/v1/executions/'+row.id+'/steps',200,{key:actor.key})).items
          .map(({step_key,status,output_preview,error})=>({step_key,status,output_preview,error}));
        break;
      }
      await pause(300);
    }
    row.calls=fixture.journal.slice(before);
    if(!row.status)throw new Error(slug+' reached no terminal state');
    stage='readback';
    assert.equal(row.status,'succeeded',slug);
    assert.equal(row.calls.length,1,slug);
    assert.deepEqual(row.steps[0].output_preview?.data,row.calls[0].data,slug+' engine/provider readback');
    return row.steps[0].output_preview.data;
  }
  const collaborating={key:collaboratorKey,page:collaborator};
  async function direct(path,actor){
    const response=await fetch(fixture.origin+path,{headers:{authorization:'Bearer '+credentials[actor]}});
    if(response.status!==200)throw new Error('The fixture answered '+response.status+' on '+path);
    return (await response.json()).data;
  }
  async function startUnbound(slug){
    const definition={...structuredClone(recipes.get(slug).workflow),slug:'qa-asana-unbound-'+slug};
    stage='unbound-control';
    const draft=await api('/v1/workflows/drafts',201,{key,method:'POST',body:{definition}});
    const path='/v1/workflows/'+draft.workflow_id;
    const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',200,{key});
    const activation=await activate(owner,draft,key);
    assert.equal(activation.status,200);
    const before=fixture.journal.length;
    const response=await fetch(base+'/v1/executions',{method:'POST',signal:AbortSignal.timeout(20000),
      headers:{authorization:'Bearer '+key,'content-type':'application/json'},
      body:JSON.stringify({source:'saved',workflow_id:draft.workflow_id,input:{},idempotency_key:'asana-unbound-'+slug})});
    const start={http:response.status,code:(await response.json().catch(()=>null))?.code};
    return {slug,issues:preview.manifest.issues,start,providerCalls:fixture.journal.length-before};
  }
  let taskId,controlBefore;
  await goal('select-workspace-project-and-task',async row=>{
    row.workspaces=await execute('list-workspaces',{});
    const east=await execute('list-projects',{workspace:'101'});
    const west=await execute('list-projects',{workspace:'102'});
    assert.equal(east[0].name,west[0].name);
    assert.deepEqual([east[0].gid,west[0].gid],['201','202']);
    const tasksEast=await execute('list-tasks',{project:east[0].gid});
    const tasksWest=await execute('list-tasks',{project:west[0].gid});
    assert.equal(tasksEast[0].name,tasksWest[0].name);
    taskId=tasksWest[0].gid;
    row.selected=await execute('get-task',{task:taskId});
    assert.equal(row.selected.gid,'402');
    assert.deepEqual(row.selected,await direct('/tasks/402','coordinator'));
    controlBefore=await direct('/tasks/401','coordinator');
    row.excluded=controlBefore;
    row.unbound=[];
    for(const slug of ['list-workspaces','me']){
      const observed=await startUnbound(slug);
      row.unbound.push(observed);
      stage='readback';
      assert.deepEqual(unboundRefusalFailures(observed),[],slug+' without a connector was not refused');
    }
  });
  await goal('assign-selected-task-to-correct-identity',async row=>{
    assert.equal(taskId,'402');
    row.coordinator=await execute('me',{});
    row.users=await execute('list-users',{workspace:'102'});
    assert.equal(row.users[0].name,row.users[1].name);
    const assignee=row.users.find(user=>user.email==='collaborator@example.test');
    await execute('update-task',{task:taskId,data:{assignee:assignee.gid}});
    row.readback=await direct('/tasks/'+taskId,'coordinator');
    assert.equal(row.readback.assignee.gid,'302');
    assert.deepEqual(await direct('/tasks/401','coordinator'),controlBefore);
  });
  await goal('collaborator-updates-comments-and-completes',async row=>{
    assert.equal((await direct('/tasks/402','coordinator')).assignee?.gid,'302');
    await selectProfile('collaborator');
    row.identity=await execute('me',{},collaborating);
    assert.equal(row.identity.gid,'302');
    const text='Synthetic handoff ready for review';
    await execute('update-task',{task:taskId,data:{notes:'Reviewed West launch checklist.'}},collaborating);
    await execute('add-comment',{task:taskId,text},collaborating);
    await execute('update-task',{task:taskId,data:{completed:true}},collaborating);
    await collaborator.reload();
    row.reopened=await execute('get-task',{task:taskId},collaborating);
    row.stories=await direct('/tasks/'+taskId+'/stories','collaborator');
    assert.equal(row.reopened.notes,'Reviewed West launch checklist.');
    assert.equal(row.reopened.completed,true);
    assert.equal(row.reopened.assignee.gid,'302');
    assert.deepEqual(row.stories.map(story=>[story.text,story.created_by.gid]),[[text,'302']]);
    assert.deepEqual(await direct('/tasks/401','collaborator'),controlBefore);
    assert.deepEqual(await direct('/tasks/401/stories','collaborator'),[]);
  });
  for(const [index,row] of results.executions.entries()){
    if(!row.id)continue;
    await owner.goto(base+'/cockpit/runs/'+row.id);
    await owner.getByText(/Succeeded|Failed/).first().waitFor({timeout:3500}).catch(()=>{});
    await owner.screenshot({path:output+'/run-'+String(index+1).padStart(2,'0')+'-'+row.slug+'.png'});
  }
  results.status=process.exitCode?'incomplete':'passed';
}catch(error){
  results.status='incomplete';
  results.diagnostic={stage,summary:redacted(error),
    location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  explainUnreached(results.goals,{stage,error:results.diagnostic.summary});
  process.exitCode=1;
}finally{
  results.provider=fixture?.journal;
  await browser?.close();
  fixture?.close();
  writeFileSync(output+'/observations.json',JSON.stringify(results,null,2)+'\n');
}
