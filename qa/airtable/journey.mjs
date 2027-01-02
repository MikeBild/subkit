import {randomUUID} from 'node:crypto';
import {allowOnce,approveDraft,assertApprovedRun,onEarlyStop,product,ProductDiscrepancy,startApprovalModel} from '../lib/recipe-approval.mjs';
import {fixtureWorkflow, fixturePath} from '../lib/recipe-fixture.mjs';
import {recipeJson} from '../lib/recipe-cli.mjs';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {baseId,archiveBase,table,archiveTable,obsolete,sibling,formula,matchIds} from './fixture.mjs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const base = new URL(process.env.QA_BASE);
const receiver = new URL(process.env.QA_RECEIVER);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(receiver.hostname, '127.0.0.1');
const releaseTag = process.env.QA_RELEASE_TAG;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const report = {release:releaseTag, started_at:new Date().toISOString(), provider:'simulated Airtable Web API v0', cases:[], http:[]};
const originals = {};
const edited = {};
const save = () => {
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
  writeFileSync('evidence/recipes.json',JSON.stringify({originals,edited},null,2)+'\n');
};
let key;
const secrets = [process.env.QA_AIRTABLE_TOKEN, readFileSync('bootstrap-token','utf8')];
const redact = (value) => secrets.reduce((safe,secret) => safe.replaceAll(secret,'[redacted]'),String(value));
async function api(method,path,body,expected=200,credential=key) {
  const res = await fetch(new URL(path,base),{
    method, headers:{'content-type':'application/json',...(body?.execution_authority_id?{'x-subkit-environment':'prod'}:{}),...(credential?{authorization:'Bearer '+credential}:{})},
    body:body===undefined?undefined:JSON.stringify(body), signal:AbortSignal.timeout(15000),
  });
  const result = await res.json().catch(()=>null);
  report.http.push({method,path,status:res.status,code:result?.code??null});
  assert.equal(res.status,expected,method+' '+path+' '+redact(JSON.stringify(result)).slice(0,500));
  return result;
}
function cli(args) {
  const res = spawnSync(process.env.QA_CLI,args,{
    encoding:'utf8',timeout:30000,env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',
    SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1',NO_COLOR:'1'},
  });
  return {exit:res.status, value:recipeJson(args,res), stderr:redact(res.stderr).trim().slice(0,400)};
}
const goals={
  'choose-exact-inventory-destination':'Choose the exact base and table from similarly named siblings, then create one record and independently reopen its business fields.',
  'amend-quantity-preserve-sibling-fields':'Update only Units and preserve SKU and Status in an independent fresh read.',
  'find-filtered-inventory-across-pages':'Filter on Reorder and return every matching ID in provider order across two pages.',
  'remove-only-obsolete-item':'Delete the exact obsolete record and independently confirm that the retained sibling remains unchanged.',
};
onEarlyStop(process.env.QA_AIRTABLE_SCENARIO ? {} : goals,(error)=>redact(error.stack??error).slice(0,1400),(rows,diagnostic)=>{
  report.harness_error=diagnostic;
  const known=new Set(report.cases.filter(({status})=>status).map(({id})=>id));
  report.cases=[...report.cases.filter(({status})=>status),...rows.filter(({id})=>!known.has(id))];
  save();
});
async function goal(id,fn) {
  const expected=goals[id];
  const caseRecord={id,expected,measurements:[]};
  report.cases.push(caseRecord);
  try {
    caseRecord.actual=await fn(caseRecord.measurements);
    caseRecord.shipped_provider_outcome=caseRecord.measurements.filter((row)=>row.variant==='shipped').map((row)=>({
      recipe:row.recipe,outcome:row.execution_outcome?.kind,provider_status:row.requests.map((request)=>request.status),
    }));
    caseRecord.status=caseRecord.shipped_provider_outcome.some((row)=>row.outcome!=='succeeded')
      ? 'passed_with_explicit_configuration' : 'passed';
  } catch (error) {
    caseRecord.diagnostic=redact(error.stack).replaceAll(base.origin,'[engine]').slice(0,1400);
    if (error instanceof ProductDiscrepancy) caseRecord.product_discrepancy=error.message;
    caseRecord.status=caseRecord.product_discrepancy?'failed':'needs_review';
    process.exitCode=1;
  } finally {
    save();
    console.log(id,caseRecord.status);
  }
}
function traffic() {
  return readFileSync('evidence/airtable-http.jsonl','utf8').trim().split('\n').map(JSON.parse);
}
async function absent(id) {
  const res=await fetch(receiver.origin+'/v0/'+baseId+'/'+table+'/'+id,{headers:{
    authorization:'Bearer '+process.env.QA_AIRTABLE_TOKEN,'x-qa-readback':'yes'}});
  product(()=>assert.equal(res.status,404,'the deleted record is still readable'));
  return res.json();
}
async function provider(method,path,body,expected=200) {
  const res=await fetch(receiver.origin+'/v0'+path,{
    method,headers:{'content-type':'application/json',authorization:'Bearer '+process.env.QA_AIRTABLE_TOKEN,
    'x-qa-readback':'yes'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  assert.equal(res.status,expected);
  return res.json();
}
const boot=await api('POST','/v1/bootstrap/complete',{
  token:secrets[1],admin_email:'owner@example.test',tenant_name:'Synthetic Cedar Airtable',llm_provider:'mock',llm_api_key:'mock',
});
secrets.push(boot.api_key);
const fixture=await api('POST','/v1/identity/users',{email:'editor@example.test',display_name:'Synthetic Inventory Manager',role:'member',invite:{}},201,boot.api_key);
const member=await api('POST','/v1/identity/invites/redeem',{token:fixture.invite.plaintext_token});
key=member.api_key;
secrets.push(key);
await api('GET','/v1/identity/whoami');
const connector=await api('POST','/v1/connectors',{
  name:'Synthetic Airtable',slug:'airtable',driver:'http',auth_type:'bearer',environment:'dev',
  template_slug:'airtable',template_source:'builtin',base_url:receiver.href,
},201,boot.api_key);
await api('POST','/v1/connectors/'+connector.id+'/credentials',{mode:'bearer',token:secrets[0]},201,boot.api_key);
// A person approves a workflow for production, and each environment has its own connector.
const liveConnector=await api('POST','/v1/connectors',{
  name:'Synthetic Airtable',slug:'airtable',driver:'http',auth_type:'bearer',environment:'prod',
  template_slug:'airtable',template_source:'builtin',base_url:receiver.href,
},201,boot.api_key);
await api('POST','/v1/connectors/'+liveConnector.id+'/credentials',{mode:'bearer',token:secrets[0]},201,boot.api_key);
const savedConnector=await api('GET','/v1/connectors/'+connector.id,undefined,200,boot.api_key);
assert.equal(savedConnector.slug,'airtable');
report.connector={slug:savedConnector.slug,template_slug:savedConnector.template_slug,environment:savedConnector.environment,
  static_headers:savedConnector.config?.static_headers??null,probe_headers:savedConnector.config?.probe_endpoint?.headers??null};
assert.equal(savedConnector.base_url,receiver.href);

const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
async function login(credential) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.context().route('**/*',(route)=>new URL(route.request().url()).origin===base.origin
    ?route.continue():route.abort());
  page.setDefaultTimeout(9000);
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(credential);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  const nav=page.getByTestId('nav-workflows').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.first().waitFor();
  return page;
}
report.egress_write = await api('PUT','/v1/settings/egress.mode',{value:'permissive'},200,boot.api_key);
for (let i=0;i<16;i++) {
  report.egress_setting = (await api('GET','/v1/settings/egress.mode',undefined,200,boot.api_key)).value;
  if (report.egress_setting==='permissive') break;
  await delay(1000);
}
const probe=await fetch(base.origin+'/v1/connectors/'+connector.id+'/test',{
  method:'POST',headers:{authorization:'Bearer '+boot.api_key,'content-type':'application/json'},body:'{}',
});
const probeBody=await probe.json();
report.connector_probe={http:probe.status,ok:probeBody.ok,detail:redact(probeBody.detail??'')};
save();
assert.equal(report.egress_setting,'permissive');
assert.equal(probeBody.ok,true,redact(probeBody.detail??''));
save();
const personal=await api('POST','/v1/identity/api-keys',{
  owner_kind:'user',owner_id:boot.user_id,name:'QA reviewer',
  expires_at:new Date(Date.now()+3600000).toISOString(),
},201,boot.api_key);
secrets.push(personal.plaintext_key);
const reviewer=await login(personal.plaintext_key);
async function screenshot(name) {
  await reviewer.screenshot({path:'evidence/'+name+'.png',animations:'disabled',
    mask:[reviewer.locator('input[name=api_key], [data-sensitive=true]'),reviewer.getByText(/@example\.test/).filter({visible:true})]});
}
const shippedWorkflows=new Map();
async function workflow(slug, variant, edit, activateOnly = false) {
  const maxRuns=1;
  const recipe=await api('GET','/v1/connector-templates/airtable/recipes/'+slug);
  originals[slug]=recipe;
  const definition=fixtureWorkflow(recipe,savedConnector);
  if (edit) {
    bind(definition.steps[0]);
    edit(definition.steps[0],definition);
  }
  const identity='qa-airtable-'+slug+'-'+variant;
  const def={...definition,name:recipe.workflow.name+' '+variant,slug:identity};
  edited[identity]={base:slug,changed_steps:edit?definition.steps:null,workflow_name:def.name};
  const draft=await api('POST','/v1/workflows/drafts',{definition:def},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=prod',undefined,200,boot.api_key);
  report.previews??=[];
  report.previews.push({slug,variant,eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues});
  const grant=!activateOnly && preview.eligible_for_repeated_runs===true;
  const approval=await approveDraft(reviewer,{base:base.origin,draft,preview,grant,maxRuns,
    sent:()=>traffic().filter((event)=>event.surface==='engine').length,
    capture:async()=>{if (['create-record','list-records-formula','delete-record'].includes(slug) || variant.endsWith('-twin-write')) await screenshot(slug+'-'+variant+'-approval');}});
  report.http.push({surface:approval.surface,path:approval.endpoint,method:'POST',status:approval.status,code:approval.payload?.code??null});
  report.approvals??=[];
  report.approvals.push({slug,variant,mode:grant?'grant':'apply-only',surface:approval.surface,dialog_state:approval.dialogState,dialog:approval.dialog});
  assert.equal((await api('GET',path)).current_version_id,draft.version_id);
  const saved={...draft,definition,authority:grant?approval.payload.id:null,slug,variant,tool:'wf_'+identity};
  if (variant==='shipped') shippedWorkflows.set(slug,saved);
  return saved;
}
async function run(workflow,input,measurements) {
  const offset=traffic().length;
  const grantedWrite = workflow.authority && workflow.definition.steps[0].method !== 'GET' &&
    workflow.definition.steps[0].side_effects !== 'read';
  if (workflow.variant!=='shipped'&&workflow.definition.steps[0].method!=='GET'&&workflow.definition.steps[0].side_effects!=='read') assert.ok(workflow.authority,
    'the configured write got no grant: '+JSON.stringify(report.previews.at(-1)).slice(0,500));
  const invoked=grantedWrite ? {value:await api('POST','/v1/executions',{
    source:'saved',workflow_id:workflow.workflow_id,input,execution_authority_id:workflow.authority,
  })} : cli(['workflows','run',workflow.workflow_id,'--input',JSON.stringify(input),
    ...(workflow.authority?['--environment','prod']:[])]);
  const {exit,value,stderr}=invoked;
  assert.ok(value.execution_id,JSON.stringify({exit,value,stderr}).slice(0,500));
  const path='/v1/executions/'+value.execution_id;
  const row=await api('GET',path);
  const steps=await api('GET',path+'/steps');
  const step=steps.items.find((item)=>item.step_key===workflow.definition.steps[0].id);
  const requests=traffic().slice(offset).filter((event)=>event.surface==='engine');
  const cliRead=cli(['executions','get',value.execution_id,'--json']);
  assert.equal(cliRead.value.id,row.id);
  assert.equal(cliRead.value.status,row.status);
  const actual={recipe:workflow.slug,variant:workflow.variant,invocation:grantedWrite?'http-with-authority':'cli',
    cli_exit:exit,cli_stderr:stderr,cli_status:cliRead.value.status,cli_steps:value.steps,execution_outcome:row.outcome,execution_id:row.id,version:row.workflow_version_id,status:row.status,step_status:step?.status,
    step_output:step?.output_preview??value.steps?.[0]?.output??value.output,error:step?.error?.code??null,message:step?.error?.message??null,requests};
  measurements.push(actual);
  assert.equal(row.workflow_version_id,workflow.version_id);
  assert.deepEqual(row.input,input);
  return actual;
}
function bind(step) {
  const path=fixturePath(step,savedConnector);
  step.path=path;
  delete step.url;
  step.connector_id=connector.id;
  const variables=Object.fromEntries([...step.path.matchAll(/\$\{(input\.[a-z_]+)\}/g)]
    .map(([,name])=>[name,{class:'identifier'}]));
  step.boundary={variables,max_body_bytes:step.body?4096:0,max_calls:step.pagination?3:1};
  if (step.pagination) step.pagination.max_pages=3;
  if (step.method==='DELETE') step.boundary.destructive=true;
}
function response(actual) {
  product(()=>assert.equal(actual.execution_outcome?.kind,'succeeded',JSON.stringify(actual).slice(0,700)));
  return actual.step_output?.body??actual.step_output?.data??actual.step_output;
}
async function compare(slug,input,measurements) {
  const stock=await run(await workflow(slug,'shipped'),input,measurements);
  if(stock.execution_outcome?.kind==='succeeded'&&stock.requests.some((r)=>r.status===200)) return stock;
  const writes=['create-record','update-record','delete-record'].includes(slug);
  return run(await workflow(slug,writes?'fixed-destination':'bound',(step)=>{
    if (!writes) return;
    const id=input.record_id;
    step.path='/'+input.base_id+'/'+input.table+(id?'/'+id:'');
    step.boundary.variables={};
  }),input,measurements);
}
const target={base_id:baseId,table};
const path='/'+baseId+'/'+table;
const fields={SKU:'CEDAR-102',Status:'Active',Units:7};
async function mcpExecution(id) {
  let session, protocol;
  async function rpc(method, params, requestId) {
    const res=await fetch(new URL('/mcp',base),{method:'POST',signal:AbortSignal.timeout(15000),
      headers:{authorization:'Bearer '+key,'content-type':'application/json',
        accept:'application/json, text/event-stream',...(session?{'mcp-session-id':session}:{}),
        ...(protocol?{'mcp-protocol-version':protocol}:{})},
      body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})});
    assert.equal(res.status,requestId===undefined?202:200,method);
    session??=res.headers.get('mcp-session-id');
    if(requestId===undefined) return;
    const type=res.headers.get('content-type');
    let message;
    if(type?.includes('text/event-stream')){
      const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending='';
      try {
        while(!message){
          const {value,done}=await reader.read();
          if(done) break;
          pending+=value;
          const events=pending.split(/\r?\n\r?\n/);
          pending=events.pop();
          for(const event of events){
            const data=event.split(/\r?\n/).filter(line=>line.startsWith('data:'));
            if(!data.length) continue;
            const candidate=JSON.parse(data.map(line=>line.slice(5).trimStart()).join('\n'));
            if(candidate.id===requestId) message=candidate;
          }
        }
      } finally {await reader.cancel();}
    } else message=await res.json();
    assert.equal(message?.id,requestId,method);
    assert.ok(message.result&&!message.error,method);
    return message.result;
  }
  const init=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},
    clientInfo:{name:'synthetic-record-qa',version:'1'}},1);
  protocol=init.protocolVersion;
  await rpc('notifications/initialized',{},undefined);
  const result=await rpc('tools/call',{name:'get_execution',arguments:{id}},2);
  assert.ok(!result.isError,'get_execution returned a tool error');
  return JSON.parse(result.content[0].text);
}

async function useApprovalModel() {
  const model=await startApprovalModel('Synthetic inventory control finished.');
  secrets.push(model.credential);
  const set=(name,value,workspace=false)=>api('PUT','/v1/settings/'+name+(workspace?'?tenant='+boot.tenant_id:''),{value},200,boot.api_key);
  try {
    await set('llm.providers.openai.base_url',model.baseUrl);
    await set('llm.providers.openai.api_key',model.credential);
    await set('llm.provider','openai');
    await set('llm.model','gpt-4.1-mini',true);
    await set('llm.provider','openai',true);
    await set('llm.api_key',model.credential,true);
    const revision=(await api('GET','/v1/settings',undefined,200,boot.api_key)).active_revision;
    for (let i=0;i<35;i++) {
      if (readFileSync('engine.private.log','utf8').split('\n').some((line)=>{
        try { const event=JSON.parse(line); return event.action==='revision.applied'&&event.revision===revision; }
        catch { return false; }
      })) return model;
      await delay(250);
    }
    throw new Error('the model settings were not applied');
  } catch (error) {
    await model.close();
    throw error;
  }
}
async function runApprovedOnce(model,saved,args,row) {
  const result=await allowOnce(reviewer,{base:base.origin,model,workflow:saved,row,
    invocation:{marker:'inventory-'+randomUUID().slice(0,8),tool:saved.tool,args,modelEvents:row.model_events},
    prompt:'Carry out the reviewed synthetic inventory operation once.',
    read:(route)=>api('GET',route,undefined,200,boot.api_key),
    writes:()=>traffic().filter((event)=>event.surface==='engine'&&event.method!=='GET'),
    capture:()=>screenshot('unchanged-'+saved.slug+'-allow-once'),
  });
  assertApprovedRun(result,saved.version_id);
  product(()=>assert.deepEqual(row.requests.map(({status})=>status),[200]));
  return row.requests[0].result_ids[0];
}
async function unchangedWritesOnce() {
  report.one_time_runs=[];
  const before={SKU:'ONCE-1',Status:'Active',Units:1};
  let model, recordId;
  const attempts=[
    ['create-record',()=>({...target,fields:before}),async()=>{
      const record=await provider('GET',path+'/'+recordId);
      product(()=>assert.deepEqual(record.fields,before));
      return record;
    }],
    ['update-record',()=>({...target,record_id:recordId,fields:{Units:2}}),async()=>{
      const record=await provider('GET',path+'/'+recordId);
      product(()=>assert.deepEqual(record.fields,{...before,Units:2}));
      return record;
    }],
    ['delete-record',()=>({...target,record_id:recordId}),()=>absent(recordId)],
  ];
  for (const [recipe,args,readback] of attempts) {
    const row={recipe,variant:'shipped',invocation:'chat-one-time-approval',status:'inconclusive',model_events:[]};
    report.one_time_runs.push(row);
    try {
      const saved=shippedWorkflows.get(recipe);
      assert.ok(saved,'the unchanged recipe was not saved earlier');
      if (recipe!=='create-record') assert.ok(recordId,'the unchanged create recipe produced no record');
      model??=await useApprovalModel();
      const id=await runApprovedOnce(model,saved,args(),row);
      if (recipe==='create-record') recordId=id;
      row.readback=await readback();
      row.status='passed';
    } catch (error) {
      if (error instanceof ProductDiscrepancy) row.status='failed';
      row.diagnostic=redact(error.stack).replaceAll(base.origin,'[engine]').slice(0,1400);
      process.exitCode=1;
    } finally {save();}
  }
  await model?.close();
}

async function changedRecordBoundary() {
  report.scope='v12.1.6 approved and held record-write controls; changed-record navigation unavailable in tagged contract';
  const label='Synthetic twin';
  const ids=[sibling,obsolete,sibling];
  const records=()=>Promise.all([sibling,obsolete].map(id=>provider('GET',path+'/'+id)));
  const before=await records();
  report.fixture={before,expectedWriteOrder:ids,sameDisplayLabel:label};
  for(const held of [true,false]){
    const control={id:held?'held-twin-write':'approved-twin-write',status:'blocked'};
    report.cases.push(control);
    const offset=traffic().length;
    try {
      const saved=await workflow('update-record',control.id,(step,definition)=>{
        definition.input_schema={type:'object'};
        definition.steps=ids.map((id,index)=>({...structuredClone(step),id:'write_'+(index+1),
          path:path+'/'+id,body:{fields:{SKU:label,Units:31+index}},boundary:{variables:{},max_calls:1,max_body_bytes:4096}}));
        delete definition.output_transform;
      },held);
      const res=await fetch(base.origin+'/v1/executions',{method:'POST',headers:{
        authorization:'Bearer '+key,'content-type':'application/json',...(saved.authority?{'x-subkit-environment':'prod'}:{})},
        body:JSON.stringify({source:'saved',workflow_id:saved.workflow_id,input:{},
          ...(saved.authority?{execution_authority_id:saved.authority}:{})})});
      const body=await res.json();
      const id=body.execution_id;
      control.admission={http:res.status,code:body.code??null,id:id??null,authority_granted:!!saved.authority};
      if(id){
        let row;
        for(let i=0;i<30;i++){
          row=await api('GET','/v1/executions/'+id);
          if(!['queued','pending','running'].includes(row.status)) break;
          await delay(400);
        }
        const steps=await api('GET','/v1/executions/'+id+'/steps');
        const cliResult=cli(['executions','get',id,'--json']);
        const mcp=await mcpExecution(id);
        assert.equal(cliResult.exit,0);
        assert.equal(cliResult.value.id,row.id);
        assert.equal(mcp.execution.id,row.id);
        assert.equal(cliResult.value.status,row.status);
        assert.equal(mcp.execution.status,row.status);
        assert.deepEqual(cliResult.value.outcome,row.outcome);
        assert.deepEqual(mcp.outcome,row.outcome);
        control.readbacks={http:row,cli:cliResult.value,mcp,step_outputs:steps.items.map(item=>({
          key:item.step_key,status:item.status,output:item.output_preview}))};
        const operator=await login(key);
        try {
          await operator.goto(base.origin+'/cockpit/runs/'+id);
          const result=operator.getByTestId('run-detail-result');
          await result.waitFor();
          const stepsToggle=operator.getByTestId('run-detail-steps-toggle');
          if(await stepsToggle.getAttribute('aria-expanded')==='false') await stepsToggle.click();
          const chain=operator.getByTestId('run-detail-step-chain');
          control.cockpit={result_text:await result.innerText(),
            graph_completed_steps:await chain.locator('[data-done="true"]').count(),
            step_details:await operator.getByTestId('run-detail-steps').innerText(),
            result_links:await result.getByRole('link').evaluateAll(links=>links.map(a=>({
              text:a.textContent,href:a.getAttribute('href'),target:a.getAttribute('target')}))),
            provider_links:await operator.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))
              .filter(href=>href&&(/airtable\.com|recInventory/.test(href)))),
            external_navigation_attempted:false};
          await operator.screenshot({path:'evidence/'+control.id+'-run.png',animations:'disabled'});
        } finally {await operator.context().close();}
        assert.equal(row.outcome.kind,held?'held':'succeeded');
        assert.equal(row.outcome.steps[held?'held':'succeeded'],3);
        if(!held) assert.deepEqual(control.readbacks.step_outputs.map(step=>step.output?.id),ids);
      }
      control.engine_requests=traffic().slice(offset).filter(event=>event.surface==='engine');
      control.provider_records=await records();
      if(held){
        assert.ok(!saved.authority);
        assert.deepEqual(control.engine_requests,[]);
        assert.deepEqual(control.provider_records,before);
        assert.ok(id&&control.readbacks.http.outcome.kind==='held');
        assert.deepEqual(control.cockpit.provider_links,[]);
        assert.deepEqual(control.cockpit.result_links,[]);
      }else{
        assert.ok(res.ok&&id&&saved.authority);
        assert.deepEqual(control.engine_requests.map(event=>event.result_ids[0]),ids);
        assert.deepEqual(control.provider_records.map(record=>[record.id,record.fields.SKU,record.fields.Units]),
          [[sibling,label,33],[obsolete,label,32]]);
      }
      control.status='passed_control';
    } catch(error) {
      control.diagnostic=redact(error.stack).slice(0,1600);
      process.exitCode=1;
    } finally {save();}
  }
}
try {
  await provider('GET','/meta/bases');
  if (process.env.QA_AIRTABLE_SCENARIO === 'changed-record-boundary') {
    await changedRecordBoundary();
  } else {
    await goal('choose-exact-inventory-destination',async(m)=>{
      const bases=response(await compare('list-bases',{},m)).bases;
      const providerBases=(await provider('GET','/meta/bases')).bases;
      product(()=>{
        assert.deepEqual(bases,providerBases);
        assert.deepEqual(bases.map((r)=>r.id),[archiveBase,baseId]);
      });
      const chosen=bases.find((r)=>r.name==='Warehouse');
      const tables=response(await compare('list-tables',{base_id:chosen.id},m)).tables;
      const providerTables=(await provider('GET','/meta/bases/'+baseId+'/tables')).tables;
      product(()=>{
        assert.deepEqual(tables,providerTables);
        assert.deepEqual(tables.map((r)=>r.id),[archiveTable,table]);
      });
      const selected=tables.find((r)=>r.name==='Inventory');
      const created=response(await compare('create-record',{base_id:chosen.id,table:selected.id,fields},m));
      const independently=await provider('GET',path+'/'+created.id);
      const reopened=response(await compare('get-record',{...target,record_id:created.id},m));
      const neighbours=(await provider('GET','/'+baseId+'/'+archiveTable)).records;
      product(()=>{
        assert.deepEqual(independently,created);
        assert.deepEqual(reopened,independently);
        assert.deepEqual(independently.fields,fields);
        assert.deepEqual(neighbours,[]);
      });
      return {base:chosen.id,table:selected.id,record:independently};
    });
    await goal('amend-quantity-preserve-sibling-fields',async(m)=>{
      const before=await provider('GET',path+'/'+sibling);
      const result=response(await compare('update-record',{...target,record_id:sibling,fields:{Units:11}},m));
      const after=await provider('GET',path+'/'+sibling);
      product(()=>{
        assert.deepEqual(after,result);
        assert.deepEqual(after,{...before,fields:{...before.fields,Units:11}});
      });
      return {before,after};
    });
    await goal('find-filtered-inventory-across-pages',async(m)=>{
      const actual=await compare('list-records-formula',{...target,formula},m);
      const query=new URLSearchParams({pageSize:'100',filterByFormula:formula});
      const first=await provider('GET',path+'?'+query);
      query.set('offset',first.offset);
      const second=await provider('GET',path+'?'+query);
      const output=response(actual);
      const records=Array.isArray(output)?output:output.records;
      assert.deepEqual([...first.records,...second.records].map((r)=>r.id),matchIds);
      product(()=>{
        assert.deepEqual(records.map((r)=>r.id),matchIds);
        assert.deepEqual(actual.requests.map((r)=>r.query.offset??null),[null,first.offset]);
        assert.ok(actual.requests.every((r)=>r.query.filterByFormula===formula));
      });
      return {matched_ids:matchIds,page_sizes:[first.records.length,second.records.length],offset:first.offset};
    });
    await goal('remove-only-obsolete-item',async(m)=>{
      const before=await provider('GET',path+'/'+sibling);
      const removed=response(await compare('delete-record',{...target,record_id:obsolete},m));
      product(()=>assert.deepEqual(removed,{id:obsolete,deleted:true}));
      const missing=await absent(obsolete);
      const retained=await provider('GET',path+'/'+sibling);
      product(()=>assert.deepEqual(retained,before));
      return {removed,missing,retained};
    });
    await unchangedWritesOnce();
  }
} finally {
  report.finished_at=new Date().toISOString();
  save();
  await browser.close();
}
