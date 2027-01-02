import {transitionIssue} from './transition.mjs';
import {installedWorkflow, legacyUrl} from './binding.mjs';
import {goals, missingGoals, mutations, stopped} from './verdict.mjs';
import {allowOnce, assertApprovedRun, product, ProductDiscrepancy, startApprovalModel} from '../../lib/recipe-approval.mjs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const base = process.env.QA_BASE;
const receiver = process.env.QA_FIXTURE_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: process.env.QA_RELEASE_TAG, family: 'Linear planning and issue lifecycle', started_at: new Date().toISOString(), cases: [] };
let connector, originalConnector, model, modelReady;

async function http(path, { method = 'GET', body, status = 200, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? (csrf ? { 'x-subkit-csrf': csrf } : {}) : { authorization: 'Bearer ' + key }),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await fetch(base + path, { ...options, signal: AbortSignal.timeout(25000) })
    .then(async response => ({ status: response.status, data: await response.json().catch(() => null) }));
  if (result.status !== status) {
    const error = new Error('Unexpected HTTP response');
    const code = result.data?.code;
    error.proof = { path, expected_status: status, actual_status: result.status,
      ...(/^[a-z_]{1,64}$/.test(code ?? '') ? { code } : {}) };
    if (status === 201 && path === '/v1/workflows/drafts' && result.status === 400) {
      const serialized = JSON.stringify(result.data);
      const message = String(result.data?.message ?? result.data?.error ?? result.data?.details?.[0]?.message ?? '');
      error.proof.validation = {
        ...(message.length < 400 && !/wf_live_|token|credential|authorization/i.test(message) ? { message } : {}),
        transform_mentioned: /transform|expression/i.test(serialized),
        syntax_mentioned: /syntax|javascript|return/i.test(serialized),
        issue_codes: [...new Set((serialized.match(/"[a-z]+_[a-z_]+"/g) ?? [])
          .filter(value => /invalid|syntax|expression|language|transform/.test(value)))].slice(0, 12),
      };
    }
    throw error;
  }
  return result.data;
}

async function fixture(path, method = 'GET') {
  const response = await fetch(receiver + path, { method, signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return response.json();
}

async function signIn(browser) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await http('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4000}).then(()=>true,()=>false)) await skip.click();
  return { page, csrf };
}

const state = () => fixture('/_state');
const hash = object => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const catalogPath = '/v1/connector-templates/linear/recipes';


function records(node, predicate) {
  const found = new Map();
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (predicate(value)) found.set(value.id,value);
    for (const child of Object.values(value)) visit(child);
  }
  visit(node);
  return [...found.values()];
}

async function configureModel() {
  const container = process.env.QA_ENGINE_CONTAINER;
  assert.ok(container && process.env.QA_DOCKER_HOST_GATEWAY, 'the launcher did not name the engine container and its host address');
  model = await startApprovalModel('Synthetic Linear control finished.',
    {listen:process.env.QA_DOCKER_HOST_GATEWAY, host:'host.docker.internal'});
  const tenant = (await http('/v1/identity/whoami')).tenant_id;
  const set = (name, value, workspace = false) => http('/v1/settings/' + name + (workspace ? '?tenant=' + tenant : ''),
    {method:'PUT', body:{value}});
  await set('llm.providers.openai.base_url', model.baseUrl);
  await set('llm.providers.openai.api_key', model.credential);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', true);
  await set('llm.provider', 'openai', true);
  await set('llm.api_key', model.credential, true);
  const revision = (await http('/v1/settings')).active_revision;
  for (let i = 0; i < 20; i++) {
    const log = execFileSync('docker', ['logs', container], {encoding:'utf8', maxBuffer:64 * 1024 * 1024, stdio:['ignore', 'pipe', 'ignore']});
    if (log.split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) return;
    await delay(500);
  }
  throw new Error('the model settings were not applied');
}

async function runOnce(entry, definition, input) {
  const proof = entry.one_time_approval = {model_events:[]};
  const result = await allowOnce(session.page, {base, model, row:proof,
    workflow:{workflow_id:entry.workflow.id},
    invocation:{marker:'linear-' + randomUUID().slice(0, 8), tool:'wf_' + definition.slug, args:input, modelEvents:proof.model_events},
    prompt:'Run the saved synthetic Linear workflow ' + definition.slug + ' once.',
    read:path => http(path), writes:async () => mutations((await state()).journal),
    capture:async () => {
      proof.capture = definition.slug + '-allow-once.png';
      await session.page.screenshot({path:evidence + '/' + proof.capture, mask:[session.page.locator('input'), session.page.getByText(/qa\.example/i)]});
    }});
  entry.attempts.push({invocation_key:'allow-once', id:proof.execution_id, status:result.run.status,
    output:result.run.output ?? result.steps.at(-1)?.output_preview, steps:stepRows(result.steps)});
  assertApprovedRun(result, entry.workflow.version_id);
}

const stepRows = steps => steps.map(row => ({id:row.step_key, status:row.status, error:row.error,
  output_shape:row.output_preview == null ? null : Object.keys(row.output_preview),
  ...(row.status === 'succeeded' && {readback:row.output_preview})}));

async function runRecipe(goal, slug, input, {writes=false, edit, invocationKeys=['initial'], beforeInvocation, slot='released'}={}) {
  const entry={slug,slot,input,attempts:[]};
  goal.recipes.push(entry);
  let stage='catalog';
  const recipe=await http(catalogPath+'/'+slug);
  assert.equal(recipe.slug,slug);
  assert.ok(recipe.workflow.steps.length);
  writeFileSync(evidence+'/recipe-'+slug+'.json',JSON.stringify(recipe,null,2)+'\n');
  entry.release={version:recipe.version,name:recipe.workflow.name,definition_sha256:hash(recipe.workflow)};
  const definition=installedWorkflow(recipe,originalConnector,connector,Boolean(edit));
  if (edit) {
    edit(definition);
    entry.changes={before:recipe.workflow.steps,after:definition.steps};
  }
  definition.slug='qa-linear-'+slug+(edit?'-'+slot:writes?'-'+input.changes.stateId:'');
  entry.binding=definition.steps.filter(step=>step.kind==='request').map(step=>step.connector_id??'legacy-url');
  entry.submitted_sha256=hash(definition);
  const before=await state();
  try {
    stage='save-draft';
    const draft=await http('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    assert.equal(draft.current_version_id,null);
    const path='/v1/workflows/'+draft.workflow_id;
    entry.workflow={id:draft.workflow_id,version_id:draft.version_id};
    stage='review';
    const preview=await http(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
    entry.review={digest:preview.digest,issues:preview.manifest?.issues,eligible:preview.eligible_for_repeated_runs};
    const body={workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev'};
    stage='approve';
    let authority;
    const once=writes&&preview.eligible_for_repeated_runs!==true;
    if(writes&&!once){
      authority=await http(path+'/execution-authorities',{...session,method:'POST',status:201,body:{
        ...body,valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
        max_runs:invocationKeys.length,activation:{expected_current_version_id:null},
      }});
      entry.authority_id=authority.id;
    } else {
      await http(path+'/activate-draft',{...session,method:'POST',body:{...body,expected_current_version_id:null}});
    }
    const activated=(await state()).journal;
    product(()=>assert.equal(mutations(activated).length,mutations(before.journal).length,'the approval itself called the provider'));
    assert.equal(activated.length,before.journal.length);
    if(once){
      stage='model-setup';
      await (modelReady??=configureModel());
      stage='allow-once';
      await runOnce(entry,definition,input);
    }
    stage='invoke';
    if(!once) for (const [index, invocationKey] of invocationKeys.entries()) {
      await beforeInvocation?.(index);
      const run=await http('/v1/executions',{method:'POST',body:{
        source:'saved',workflow_id:draft.workflow_id,input,idempotency_key:definition.slug+'-'+invocationKey,
        ...(authority&&{execution_authority_id:authority.id}),
      }});
      const item={invocation_key:invocationKey,id:run.execution_id,status:run.status,output:run.output};
      entry.attempts.push(item);
      const executionPath='/v1/executions/'+run.execution_id;
      const steps=await http(executionPath+'/steps');
      item.steps=stepRows(Array.isArray(steps)?steps:steps.items??[]);
    }
    entry.result=entry.attempts.every(run=>run.status==='succeeded')?'executed':'execution-failed';
    if(writes&&entry.result==='execution-failed') {
      const failed=entry.attempts.flatMap(run=>run.steps).find(step=>step.error);
      throw new ProductDiscrepancy('the approved run failed: '+JSON.stringify(failed?.error??null).slice(0,600));
    }
  } catch(error) {
    entry.result='blocked';
    entry.diagnostic={stage,...error.proof,message:String(error.message).split('\n')[0]};
    if(error instanceof ProductDiscrepancy) entry.discrepancy=entry.diagnostic;
  } finally {
    const after=await state();
    entry.provider_calls=after.journal.slice(before.journal.length);
    entry.issues_after=after.issues;
  }
  return entry;
}

function output(entry){return entry.attempts[0]?.output;}
function good(entry){assert.equal(entry.result,'executed',entry.slug+' did not execute');}
async function goal(id,work){
  if (process.env.QA_GOAL && process.env.QA_GOAL!==id) return;
  const row={id,expected:goals[id],recipes:[]};
  report.cases.push(row);
  try { await work(row); row.status ??='passed'; }
  catch(error){Object.assign(row,stopped(error));}
}

const target={id:'issue-target',team:'team-ops',identifier:'OPS-10'};
const external=async(id)=>{
  const response=await fetch(receiver+'/graphql',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({query:'query($id:String!) { issue(id:$id) { id identifier title description state { id name type } } }',variables:{id}}),
    signal:AbortSignal.timeout(5000)});
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.errors,undefined);
  return result.data.issue;
};

function configureRequest(definition, variables, query, operation){
  const [step]=definition.steps;
  if(step.url!==undefined){
    assert.equal(step.url,legacyUrl);
    delete step.url;
    step.connector_id=connector;
    step.path='/graphql';
  } else {
    assert.equal(step.connector_id,connector);
    assert.equal(step.path,undefined);
  }
  step.graphql={operation,query:query??step.graphql.query,variables};
}

async function capture(session,goal){
  for(const recipe of goal.recipes.filter(row=>row.workflow)){
    const attempt=recipe.attempts.at(-1);
    const path=attempt?'/cockpit/runs/'+attempt.id:'/cockpit/workflows/'+recipe.workflow.id;
    try{
      await session.page.goto(base+path);
      const expected=attempt?(attempt.status==='failed'?'Failed':'Succeeded'):recipe.release.name;
      const visible=await session.page.getByText(expected,{exact:true}).first()
        .waitFor({timeout:3500}).then(()=>true,()=>false);
      const file=recipe.workflow.id+'-'+recipe.slot+'.png';
      await session.page.screenshot({path:evidence+'/'+file,mask:[session.page.locator('input'),session.page.getByText(/qa\.example/i)]});
      recipe.capture={file,path,expected_text_visible:visible};
    }catch(error){recipe.capture={unavailable:String(error.message).split('\n')[0]};}
  }
}

let browser,session;
try{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  for(let i=0;i<15;i++){
    if((await http('/v1/settings/egress.mode')).value==='permissive')break;
    if(i===14)throw Error('Fixture egress setting not applied');
    await delay(1000);
  }
  const template=await http(catalogPath);
  report.catalog=template.recipes.map(({slug,title,description})=>({slug,title,description}));
  for(const [slug,url] of [['linear','http://fixture:8081/graphql'],['linear-control','http://fixture:8081/graphql']]){
    const saved=await http('/v1/connectors',{method:'POST',status:201,body:{
      name:'Synthetic '+slug,slug,driver:'graphql',auth_type:'none',environment:'dev',
      base_url:url,template_slug:'linear',
    }});
    if(slug==='linear-control')connector=saved.id;
    else originalConnector=saved.id;
  }
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  session=await signIn(browser);

  await goal('plan-selected-team-cycle-and-open-queue',async row=>{
      const before=await state();
      const teams=await runRecipe(row,'list-teams',{});
      const cycles=await runRecipe(row,'list-cycles',{team_id:target.team});
      const issues=await runRecipe(row,'list-issues',{team_id:target.team});
      let teamRead=teams, cycleRead=cycles, issueRead=issues;
      if(teams.result!=='executed') {
        teamRead=await runRecipe(row,teams.slug,{},{slot:'bound-graphql-query',edit(definition){
          configureRequest(definition,{},undefined,'query');
        }});
      }
      if(cycles.result!=='executed'||cycles.provider_calls.some(c=>c.response.errors)){
        await runRecipe(row,cycles.slug,{team_id:target.team},{slot:'bound-original-team-id-type',edit(definition){
          configureRequest(definition,{t:target.team},undefined,'query');
        }});
        cycleRead=await runRecipe(row,cycles.slug,{team_id:target.team},{slot:'string-team-id',edit(definition){
          configureRequest(definition,{t:target.team},definition.steps[0].graphql.query.replace('$t:ID!','$t:String!'),'query');
        }});
      }
      if(issues.result!=='executed'||issues.provider_calls.some(c=>c.response.errors)){
        await runRecipe(row,issues.slug,{team_id:target.team},{slot:'bound-original-team-id-type',edit(definition){
          configureRequest(definition,{t:target.team},undefined,'query');
        }});
        issueRead=await runRecipe(row,issues.slug,{team_id:target.team},{slot:'string-team-id-and-open-statuses',edit(definition){
          const q=definition.steps[0].graphql.query.replace('$t:ID!','$t:String!').replace('eq:"started"','in:["unstarted","started","backlog"]');
          configureRequest(definition,{t:target.team},q,'query');
        }});
      }
      [teamRead,cycleRead,issueRead].forEach(good);
      const selected=records(output(teamRead),o=>o.key==='OPS');
      const cycleRows=records(output(cycleRead),o=>o.startsAt&&o.endsAt);
      const queue=records(output(issueRead),o=>o.identifier);
      row.actual={selected,cycleRows,queue};
      const after=await state();
      product(()=>{
        assert.deepEqual(selected.map(o=>o.id),[target.team]);
        assert.deepEqual(cycleRows,before.cycles[target.team]);
        assert.deepEqual(queue.map(o=>o.identifier).sort(),['OPS-10','OPS-11']);
        assert.deepEqual(after.issues,before.issues);
      });
      row.status=teams===teamRead&&cycles===cycleRead&&issues===issueRead?'passed':'original-failed-edited-variant-passed';
    });

  await goal('move-linear-issue-through-team-states',async row=>{
      await transitionIssue(row,target,{state,external,execute:async input=>{
        const entry=await runRecipe(row,'update-issue',input,{writes:true});
        if(entry.result==='executed'){
          const result=records(output(entry),o=>o.id===target.id&&o.state);
          product(()=>assert.equal(result[0]?.state?.id,input.changes.stateId,'the run output does not show the new state'));
        }
        return entry;
      }});
    });
  report.fixture=await state();
  for(const row of report.cases)await capture(session,row);
}catch(error){
  report.setup_error={...error.proof,message:String(error.message).split('\n')[0]};
  if(!process.env.QA_GOAL) report.cases.push(...missingGoals(report.cases,new Error(
    report.setup_error.message+(error.proof?' '+JSON.stringify(error.proof):''))));
}finally{
  await browser?.close();
  await model?.close();
  report.finished_at=new Date().toISOString();
  writeFileSync(evidence+'/result.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({setup_error:report.setup_error,goals:report.cases.map(({id,status,actual_error})=>({id,status,actual_error}))}));
}
process.exitCode=report.setup_error||report.cases.some(r=>['not-met','failed'].includes(r.status))?1:0;
