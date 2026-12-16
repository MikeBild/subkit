import {checkSweep} from './sweep.mjs';
import {installRecipe, contactRequest} from './install.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const base = process.env.QA_BASE;
const receiver = process.env.QA_FIXTURE_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: process.env.QA_RELEASE_TAG??PIN.tag, family: 'HubSpot commerce and support', started_at: new Date().toISOString(), cases: [] };
let connector;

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
const email = 'new-sales@example.invalid';
const inputContact = {email, firstname:'Ada', lastname:'Fixture'};
const hash = object => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const catalogPath = '/v1/connector-templates/hubspot/recipes';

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

async function runRecipe(goal, slug, input, {writes=false, edit, bindLegacyContact=false, repeat=false, slot='released'}={}) {
  const entry={slug,slot,input,attempts:[]};
  goal.recipes.push(entry);
  let stage='catalog';
  const recipe=await http(catalogPath+'/'+slug);
  assert.equal(recipe.slug,slug);
  assert.ok(recipe.workflow.steps.length);
  writeFileSync(evidence+'/recipe-'+slug+'.json',JSON.stringify(recipe,null,2)+'\n');
  entry.release={version:recipe.version,name:recipe.workflow.name,definition_sha256:hash(recipe.workflow)};
  const definition=installRecipe(recipe,connector,{bindLegacyContact});
  entry.installed_sha256=hash(definition);
  if (edit) {
    edit(definition);
    entry.changes={before:recipe.workflow.steps,after:definition.steps};
  }
  definition.slug='qa-hubspot-'+slug+(edit?'-configured':'');
  const search = repeat && definition.steps.some(step=>step.kind==='request' &&
    step.method==='POST' && step.path==='/crm/v3/objects/deals/search');
  if (repeat) entry.sweepMode=search?'search':'legacy';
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
    if(writes || search){
      authority=await http(path+'/execution-authorities',{...session,method:'POST',status:201,body:{
        ...body,valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
        max_runs:search?2:1,activation:{expected_current_version_id:null},
      }});
      entry.authority_id=authority.id;
    } else {
      await http(path+'/activate-draft',{...session,method:'POST',body:{...body,expected_current_version_id:null}});
    }
    assert.equal((await state()).journal.length,before.journal.length);
    stage='invoke';
    for(let i=0;i<(repeat?2:1);i++){
      const run=await http('/v1/executions',{method:'POST',body:{
        source:'saved',workflow_id:draft.workflow_id,input,idempotency_key:definition.slug+'-'+i,
        ...(authority&&{execution_authority_id:authority.id}),
      }});
      const item={id:run.execution_id,status:run.status,output:run.output};
      if (search) item.callsThroughAttempt=(await state()).journal.length-before.journal.length;
      entry.attempts.push(item);
      const executionPath='/v1/executions/'+run.execution_id;
      const steps=await http(executionPath+'/steps');
      item.steps= (Array.isArray(steps)?steps:steps.items??[]).map(row=>({id:row.step_key,status:row.status,error:row.error}));
    }
    entry.result=entry.attempts.every(run=>run.status==='succeeded')?'executed':'execution-failed';
  } catch(error) {
    entry.result='blocked';
    entry.diagnostic={stage,...error.proof,message:String(error.message).split('\n')[0]};
  } finally {
    const after=await state();
    entry.provider_calls=after.journal.slice(before.journal.length);
    entry.contacts_after=after.contacts;
  }
  return entry;
}

function output(entry){return entry.attempts[0]?.output;}
function good(entry){assert.equal(entry.result,'executed',entry.slug+' did not execute');}
async function goal(id,expected,work){
  if (process.env.QA_GOAL && process.env.QA_GOAL!==id) return;
  const row={id,expected,recipes:[]};
  report.cases.push(row);
  try { await work(row); row.status ??='passed'; }
  catch(error){row.status='not-met'; row.actual_error=String(error.message).split('\n').slice(0,8).join('\n');}
}

let browser,session;
try {
  assert.equal(new URL(base).hostname,'127.0.0.1');
  for(let i=0;i<15;i++){
    if((await http('/v1/settings/egress.mode')).value==='permissive')break;
    if(i===14)throw Error('Fixture egress setting not applied');
    await delay(1000);
  }
  const template=await http(catalogPath);
  report.catalog=template.recipes.map(({slug,title})=>({slug,title}));
  const saved=await http('/v1/connectors',{method:'POST',status:201,body:{
    name:'Synthetic HubSpot',slug:'hubspot',driver:'http',auth_type:'none',environment:'dev',
    base_url:'http://fixture:8081',template_slug:'hubspot',
  }});
  connector=saved.id;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  session=await signIn(browser);

  await goal('sales-enter-and-locate-contact',
    'Create exactly one contact. Search by exact primary email, then reopen the returned ID and verify email and names against fresh provider state.',
    async row=>{
      const before=await state();
      let create=await runRecipe(row,'create-contact',inputContact,{writes:true});
      if(create.result==='blocked'&&create.provider_calls.length===0&&create.diagnostic.stage==='approve'){
        create=await runRecipe(row,'create-contact',inputContact,{writes:true,bindLegacyContact:true,edit(definition){contactRequest(definition,'').body={properties:inputContact};},slot:'fixed-contact-payload-and-connector'});
      }
      const after=await state();
      assert.equal(after.contacts.length,before.contacts.length+1);
      const target=after.contacts.find(item=>item.properties.email===email);
      assert.deepEqual(target.properties,inputContact);
      good(create);
      assert.deepEqual(create.provider_calls.map(r=>[r.method,r.status]),[['POST',201]]);
      let search=await runRecipe(row,'search-contacts-by-email',{email},{writes:true});
      if(search.result==='blocked'&&search.provider_calls.length===0&&search.diagnostic.stage==='approve'){
        search=await runRecipe(row,'search-contacts-by-email',{email},{writes:true,bindLegacyContact:true,edit(definition){contactRequest(definition,'/search').body.filterGroups[0].filters[0].value=email;},slot:'fixed-search-criteria-and-connector'});
      }
      good(search);
      const matches=records(output(search),o=>o.properties?.email===email);
      assert.deepEqual(matches.map(o=>o.id),[target.id]);
      assert.deepEqual(matches[0].properties,inputContact);
      assert.deepEqual(search.provider_calls.map(r=>[r.path,r.status]),[['/crm/v3/objects/contacts/search',200]]);
      const get=await runRecipe(row,'get-contact',{contact_id:matches[0].id});
      good(get);
      const reopened=records(output(get),o=>o.id===target.id&&o.properties?.email===email);
      assert.deepEqual(reopened[0]?.properties,inputContact);
      assert.deepEqual(get.provider_calls.map(r=>[r.path,r.status]),[['/crm/v3/objects/contacts/'+target.id,200]]);
      const fresh=await state();
      assert.deepEqual(fresh.contacts,after.contacts);
      row.actual={contact_id:target.id,properties:target.properties,contact_delta:1};
      row.status=row.recipes.some(r=>r.slot!=='released')?'passed-with-explicit-configuration':'passed';
    });

  await goal('support-recover-open-queue-across-pages',
    'Walk two ticket pages including the last open ticket. Select open stage IDs from the returned provider payload and independently confirm no records changed.',
    async row=>{
      const before=await state();
      const run=await runRecipe(row,'list-tickets',{});
      good(run);
      row.actual={provider_pages:run.provider_calls.map(r=>r.query.after??null)};
      assert.deepEqual(run.provider_calls.map(r=>r.query.after??null),[null,'1100']);
      assert.ok(run.provider_calls.every(r=>r.status===200));
      const tickets=records(output(run),o=>o.properties?.hs_pipeline_stage);
      const open=tickets.filter(t=>t.properties.hs_pipeline_stage==='open').map(t=>t.id);
      row.actual={...row.actual,rendered_count:tickets.length,open_ids:open,selection_surface:'consumer of workflow output'};
      assert.deepEqual(open,['1001','1101']);
      assert.equal(tickets.length,101);
      assert.deepEqual((await state()).tickets,before.tickets);
    });

  await goal('forecast-map-deal-stage-and-owner',
    'Read deal amounts and join each deal to a returned stage and owner. Independently verify all mappings against fixture records.',
    async row=>{
      const before=await state();
      const pipeline=await runRecipe(row,'list-pipelines',{});
      const owners=await runRecipe(row,'list-owners',{});
      const released=await runRecipe(row,'list-deals',{});
      let deals=released;
      if(released.diagnostic?.stage==='save-draft'){
        deals=await runRecipe(row,'list-deals',{}, {slot:'edited-transform-and-owner-projection',edit(definition){
          const [list,transform]=definition.steps;
          list.query.properties+=',pipeline,hubspot_owner_id';
          transform.language='javascript';
          transform.expression='const rows = input.scope.list.data; return rows.map(({id,properties}) => ({ id, name: properties.dealname, amount: properties.amount, stage: properties.dealstage, pipeline: properties.pipeline, owner: properties.hubspot_owner_id }));';
        }});
      }
      [pipeline,owners,deals].forEach(good);
      const stages=records(output(pipeline),o=>o.metadata?.probability!==undefined);
      const agents=records(output(owners),o=>o.firstName&&o.lastName);
      const result=records(output(deals),o=>o.amount&&o.stage);
      const mapped=result.map(d=>[d.id,d.amount,stages.find(s=>s.id===d.stage)?.label,agents.find(o=>o.id===d.owner)?.firstName]);
      row.actual={mapped};
      assert.deepEqual(mapped,before.deals.map(d=>[d.id,d.properties.amount,
        before.pipelines[0].stages.find(s=>s.id===d.properties.dealstage).label,
        before.owners.find(o=>o.id===d.properties.hubspot_owner_id).firstName]));
      assert.deepEqual((await state()).deals,before.deals);
      row.status=released.result==='executed'?'passed':'original-blocked-edited-variant-passed';
    });

  await goal('postmortem-due-list-and-persisted-watermark',
    'Two invocations of one saved workflow show only the due closed-lost deal, and invocation two reads a persisted first-run watermark without notifying twice.',
    async row=>{
      const before=await state();
      const sweep=await runRecipe(row,'postmortem-due-in-n-days-via-state',{}, {repeat:true});
      row.actual={selector:sweep.provider_calls.map(r=>r.query),
        returned:sweep.attempts.map(a=>({status:a.status,output:a.output})),
        invocation:'explicit saved-workflow invocation; scheduler and notifications were not exercised'};
      good(sweep);
      assert.equal(sweep.attempts.length,2);
      checkSweep(sweep, before.deals);
      assert.deepEqual((await state()).deals,before.deals);
    });

  assert.ok(report.cases.length,'No matching business goal');
  report.fixture=await state();
  for (const goal of report.cases) {
    const recipe=goal.recipes.findLast(item=>item.workflow);
    if (!recipe) continue;
    try {
      await session.page.goto(base+'/cockpit/workflows/'+recipe.workflow.id);
      const title=await session.page.getByText(recipe.release.name,{exact:true}).first().waitFor({timeout:4500}).then(()=>true,()=>false);
      await session.page.screenshot({path:evidence+'/'+goal.id+'.png',mask:[session.page.locator('input')]});
      goal.capture={path:new URL(session.page.url()).pathname,workflow_title_visible:title};
      const failure=recipe.attempts.find(run=>run.status==='failed');
      if (failure) {
        await session.page.goto(base+'/cockpit/runs/'+failure.id);
        await session.page.getByText(/shape_digest/).first().waitFor({timeout:8000});
        await session.page.screenshot({path:evidence+'/postmortem-failed-execution.png',
          mask:[session.page.locator('input'),session.page.getByText(/qa\.example/i)]});
      }
    } catch(error){ goal.capture='Workflow screen did not settle within the capture window'; }
  }
} catch(error) {
  report.setup_error={...error.proof,message:String(error.message).split('\n')[0]};
} finally {
  await browser?.close();
  report.finished_at=new Date().toISOString();
  writeFileSync(evidence+'/result.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({setup_error:report.setup_error,goals:report.cases.map(r=>({id:r.id,status:r.status,error:r.actual_error}))}));
}
process.exitCode=report.setup_error||report.cases.some(r=>r.status==='not-met')?1:0;
