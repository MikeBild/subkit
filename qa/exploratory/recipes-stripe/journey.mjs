import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const base = process.env.QA_BASE;
const receiver = process.env.QA_FIXTURE_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: process.env.QA_RELEASE_TAG, family: 'Stripe customer and billing', started_at: new Date().toISOString(), cases: [] };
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
const hash = object => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const catalogPath = '/v1/connector-templates/stripe/recipes';
const requirePath = '${connector.stripe.base_url}';
const placeholderConnector = '00000000-0000-0000-0000-000000000000';
// Releases before MikeBild/subkit#855 serve `url: ${connector.stripe.base_url}/...`;
// later ones serve `connector_id` (install placeholder or bound id) plus `path`.
function requestPath(step){
  if (step.url!==undefined) {
    assert.ok(step.url.startsWith(requirePath+'/'));
    return step.url.slice(requirePath.length);
  }
  assert.equal(typeof step.connector_id,'string');
  assert.ok(step.connector_id===placeholderConnector||step.connector_id===connector,'unexpected connector_id '+step.connector_id);
  assert.ok(step.path?.startsWith('/'));
  return step.path;
}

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

async function runRecipe(goal, slug, input, {writes=false, edit, invocationKeys=['initial'], beforeInvocation, slot='released'}={}) {
  const entry={slug,slot,input,attempts:[]};
  goal.recipes.push(entry);
  let stage='catalog';
  const recipe=await http(catalogPath+'/'+slug);
  assert.equal(recipe.slug,slug);
  assert.ok(recipe.workflow.steps.length);
  writeFileSync(evidence+'/recipe-'+slug+'.json',JSON.stringify(recipe,null,2)+'\n');
  entry.release={version:recipe.version,name:recipe.workflow.name,definition_sha256:hash(recipe.workflow)};
  const definition=structuredClone(recipe.workflow);
  for (const step of definition.steps.filter(item=>item.kind==='request')) requestPath(step);
  if (edit) {
    edit(definition);
    entry.changes={before:recipe.workflow.steps,after:definition.steps};
  }
  definition.slug='qa-stripe-'+slug+(edit?'-configured':'');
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
    if(writes){
      authority=await http(path+'/execution-authorities',{...session,method:'POST',status:201,body:{
        ...body,valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
        max_runs:invocationKeys.length,activation:{expected_current_version_id:null},
      }});
      entry.authority_id=authority.id;
    } else {
      await http(path+'/activate-draft',{...session,method:'POST',body:{...body,expected_current_version_id:null}});
    }
    assert.equal((await state()).journal.length,before.journal.length);
    stage='invoke';
    for (const [index, invocationKey] of invocationKeys.entries()) {
      await beforeInvocation?.(index);
      const run=await http('/v1/executions',{method:'POST',body:{
        source:'saved',workflow_id:draft.workflow_id,input,idempotency_key:definition.slug+'-'+invocationKey,
        ...(authority&&{execution_authority_id:authority.id}),
      }});
      const item={invocation_key:invocationKey,id:run.execution_id,status:run.status,output:run.output};
      entry.attempts.push(item);
      const executionPath='/v1/executions/'+run.execution_id;
      const steps=await http(executionPath+'/steps');
      item.steps= (Array.isArray(steps)?steps:steps.items??[]).map(row=>({id:row.step_key,status:row.status,error:row.error,output_shape:row.output_preview==null?null:Object.keys(row.output_preview),
        ...(slug==='create-customer-idempotent'&&{customer_readback:row.output_preview})}));
    }
    entry.result=entry.attempts.every(run=>run.status==='succeeded')?'executed':'execution-failed';
  } catch(error) {
    entry.result='blocked';
    entry.diagnostic={stage,...error.proof,message:String(error.message).split('\n')[0]};
  } finally {
    const after=await state();
    entry.provider_calls=after.journal.slice(before.journal.length);
    entry.customers_after=after.customers;
  }
  return entry;
}

function bindRequests(definition){
  for(const step of definition.steps){
    if(step.kind!=='request')continue;
    step.path=requestPath(step);
    step.connector_id=connector;
    delete step.url;
  }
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
try{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  for(let i=0;i<15;i++){
    if((await http('/v1/settings/egress.mode')).value==='permissive')break;
    if(i===14)throw Error('Fixture egress setting not applied');
    await delay(1000);
  }
  const template=await http(catalogPath);
  report.catalog=template.recipes.map(({slug,title})=>({slug,title}));
  const saved=await http('/v1/connectors',{method:'POST',status:201,body:{
    name:'Synthetic Stripe',slug:'stripe',driver:'http',auth_type:'none',environment:'dev',
    base_url:'http://fixture:8081/v1',template_slug:'stripe',
  }});
  connector=saved.id;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  session=await signIn(browser);

  await goal('retry-customer-creation-once',
    'Same caller idempotency value reopens the first result. A distinct workflow invocation with the same email also reuses one Stripe customer.',
    async row=>{
      const email='operator@example.invalid';
      const options={writes:true,invocationKeys:['same-caller-key','same-caller-key','separate-invocation']};
      const stock=await runRecipe(row,'create-customer-idempotent',{email},options);
      let accepted=stock;
      if(stock.diagnostic?.code==='authority_effect_unbound'&&!stock.provider_calls.length){
        accepted=await runRecipe(row,stock.slug,{email},{...options,slot:'explicit-encoded-body-connector-and-header',edit(definition){
          bindRequests(definition);
          const step=definition.steps[0];
          delete step.form;
          step.body=new URLSearchParams({email}).toString();
          step.idempotency_key='create-customer:'+email;
          step.headers['Idempotency-Key']='create-customer:'+email;
        }});
      }
      good(accepted);
      const immediateIds=accepted.attempts.map(run=>records(run.output,o=>o.object==='customer').map(o=>o.id));
      const ids=accepted.attempts.map(run=>records(run.steps,o=>o.object==='customer').map(o=>o.id));
      const provider=await state();
      assert.equal(provider.customers.length,1);
      assert.equal(provider.customers[0].email,email);
      const id=provider.customers[0].id;
      assert.deepEqual(ids,[[id],[id],[id]]);
      assert.equal(accepted.attempts[0].id,accepted.attempts[1].id);
      assert.notEqual(accepted.attempts[0].id,accepted.attempts[2].id);
      assert.equal(accepted.provider_calls.length,2);
      assert.ok(accepted.provider_calls.every(call=>call.status===200&&call.form.email===email&&call.idempotency_key==='create-customer:'+email));
      const reopened=await fixture('/v1/customers/'+id);
      assert.deepEqual(reopened,provider.customers[0]);
      assert.deepEqual(immediateIds[0],[id]);
      assert.deepEqual(immediateIds[2],[id]);
      row.actual={customer_count:provider.customers.length,customer:reopened,immediate_output_ids:immediateIds,persisted_step_customer_ids:ids};
      row.status=accepted===stock?'passed':'original-blocked-edited-variant-passed';
    });

  await goal('reconcile-available-and-pending-balance',
    'Return all 101 transactions across two Stripe pages, reconcile net amounts by status and leave provider records unchanged. Probe the invoice draft once for the separate stock contract.',
    async row=>{
      const before=await state();
      const invoice=await runRecipe(row,'list-invoices',{});
      row.invoice_scope={released_result:invoice.result,provider_calls:invoice.provider_calls.length,
        qualification:'Draft compatibility only. No second reconciliation goal credit.'};
      const stock=await runRecipe(row,'list-balance-transactions',{});
      let balance=stock;
      if(stock.result==='execution-failed'){
        balance=await runRecipe(row,stock.slug,{},{slot:'fixed-hundred-row-cursor',edit(definition){
          definition.steps[0].pagination.cursor_response_path='data[99].id';
        }});
      }
      good(balance);
      const rows=records(output(balance),o=>o.object==='balance_transaction');
      const sum=(items,status)=>items.filter(o=>o.status===status).reduce((n,o)=>n+o.net,0);
      const totals={available:sum(rows,'available'),pending:sum(rows,'pending')};
      row.actual={count:rows.length,net_minor_units:totals,cursors:balance.provider_calls.map(c=>c.query.starting_after??null)};
      assert.deepEqual(row.actual.cursors,[null,'txn_100']);
      assert.deepEqual(rows.map(o=>o.id),before.transactions.map(o=>o.id));
      assert.deepEqual(totals,{available:sum(before.transactions,'available'),pending:sum(before.transactions,'pending')});
      assert.deepEqual((await state()).transactions,before.transactions);
      row.status=balance===stock?'passed':'original-failed-edited-variant-passed';
    });

  await goal('incremental-charge-watermark-no-reexport',
    'Using one saved workflow and persisted watermark, export the initial charges, export nothing on retry, then export only the newly inserted charge.',
    async row=>{
      const phases=['baseline','no-change','new-charge'];
      const stock=await runRecipe(row,'incremental-charges-via-state',{},{
        invocationKeys:phases,beforeInvocation:async i=>{if(i===2) await fixture('/_new-charge','POST');},
      });
      row.actual={stock_output:stock.attempts.map(({status,output})=>({status,output})),
        provider_queries:stock.provider_calls.map(call=>({query:call.query,status:call.status})),
        invocation:'Explicit sequential invocations of the saved workflow. Schedule cadence was not exercised.'};
      let accepted=stock;
      if(stock.result!=='executed'){
        await fixture('/_reset-charges','POST');
        accepted=await runRecipe(row,stock.slug,{},{
          slot:'bounded-page-local-watermark-control',invocationKeys:phases,
          beforeInvocation:async i=>{if(i===2) await fixture('/_new-charge','POST');},
          edit(definition){
            const [list,summary]=definition.steps;
            list.query={limit:100};
            list.state_read={key:'last_created',into_var:'last_created',default_value:0};
            list.state_write={key:'last_created',value_path:'data.0.created'};
            summary.expression='const prior = input.scope.$state.last_created; const value = input.scope.list_new.data; const source = Array.isArray(value) ? value : value.data; const rows = source.filter(row => row.created > prior); return { prior_created: prior, new_ids: rows.map(row => row.id), new_count: rows.length, newest_id: rows[0]?.id, window_amount: rows.reduce((total, row) => total + row.amount, 0) };';
          },
        });
      }
      row.actual.control_queries=accepted.provider_calls.map(call=>({query:call.query,status:call.status}));
      row.actual.control_output=accepted.attempts.map(run=>run.output);
      good(accepted);
      assert.deepEqual(accepted.attempts.map(run=>run.output?.new_count),[2,0,1]);
      assert.equal(accepted.attempts[2].output?.newest_id,'ch_new');
      if(accepted===stock){
        assert.deepEqual(accepted.provider_calls.map(call=>call.response?.data?.map(o=>o.id)),[['ch_second','ch_first'],[],['ch_new']]);
      } else {
        assert.deepEqual(accepted.attempts.map(run=>run.output?.prior_created),[0,1700000002,1700000002]);
        assert.deepEqual(accepted.attempts.map(run=>run.output?.new_ids),[['ch_second','ch_first'],[],['ch_new']]);
        assert.deepEqual(accepted.provider_calls.map(call=>call.response?.data?.map(o=>o.id)),
          [['ch_second','ch_first'],['ch_second','ch_first'],['ch_new','ch_second','ch_first']]);
      }
      row.status=accepted===stock?'passed':'original-failed-edited-variant-passed';
    });

  report.fixture=await state();
  for(const goal of report.cases){
    const recipe=goal.recipes.find(item=>item.slot==='released'&&item.attempts.some(a=>a.status==='failed'))
      ?? goal.recipes.findLast(item=>item.workflow);
    if(!recipe)continue;
    try{
      const failed=recipe.attempts.find(attempt=>attempt.status==='failed');
      const path=failed?'/cockpit/runs/'+failed.id:'/cockpit/workflows/'+recipe.workflow.id;
      await session.page.goto(base+path);
      const visible=await session.page.getByText(failed?'Failed':recipe.release.name,{exact:true}).first()
        .waitFor({timeout:4500}).then(()=>true,()=>false);
      await session.page.screenshot({path:evidence+'/'+goal.id+'.png',
        mask:[session.page.locator('input'),session.page.getByText(/qa\.example/i)]});
      goal.capture={path,expected_text_visible:visible};
    }catch(error){goal.capture={unavailable:String(error.message).split('\n')[0]};}
  }
}catch(error){
  report.setup_error={...error.proof,message:String(error.message).split('\n')[0]};
}finally{
  await browser?.close();
  report.finished_at=new Date().toISOString();
  writeFileSync(evidence+'/result.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({setup_error:report.setup_error,goals:report.cases.map(({id,status,actual_error})=>({id,status,actual_error}))}));
}
process.exitCode=report.setup_error||report.cases.some(r=>r.status==='not-met')?1:0;
