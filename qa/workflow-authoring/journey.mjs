import {observeBrowserStartup} from '../lib/browser-readiness.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report={release:process.env.QA_RELEASE_TAG,status:'incomplete',cases:[],goals:[]};
function goal(id,status,actual) {
  report.goals.push({id,status,actual});
}

function log(caseId,evidence={}) {
  report.cases.push({caseId,...evidence});
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
  console.log(caseId);
}
async function api(path,key,method='GET',body,expected=200) {
  const response=await fetch(new URL(path,base),{method,headers:{'content-type':'application/json',
    ...(key?{authorization:'Bearer '+key}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  assert.equal(response.status,expected,method+' '+path+' '+(data.code??''));
  return data;
}
const boot=await api('/v1/bootstrap/complete',null,'POST',{
  token:readFileSync('bootstrap-token','utf8'),admin_email:'qa-owner@example.test',tenant_name:' synthetic authoring QA',
  llm_provider:'mock',llm_api_key:'mock',
});
const member=await api('/v1/identity/users',boot.api_key,'POST',{
  email:'qa-author@example.test',display_name:'Synthetic author',role:'member',invite:{},
},201);
await api('/v1/identity/invites/redeem',null,'POST',{token:member.invite.plaintext_token});
const key=(await api('/v1/identity/api-keys',boot.api_key,'POST',{
  owner_kind:'user',owner_id:member.id,name:'Author QA',
  expires_at:new Date(Date.now()+3600000).toISOString(),
},201)).plaintext_key;
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
let page;
let stage='sign-in';
const visible=(name)=>page.getByTestId(name).filter({visible:true}).first();
// The steps list is folded behind workflow-section-steps-toggle since 14.9.0; open it when it is closed.
async function openSteps(id) {
  stage='editor';
  const detail=url=>url.origin===base.origin && url.pathname==='/cockpit/workflows/'+id;
  await page.waitForURL(detail);
  if(new URL(page.url()).searchParams.get('edit')!=='1') {
    await visible('workflow-edit').click();
    await page.waitForURL(url=>detail(url)&&url.searchParams.get('edit')==='1');
  }
  await visible('workflow-section-steps').waitFor();
  const edit=page.getByTestId('workflow-steps-edit').filter({visible:true});
  if (await edit.count()) return;
  await visible('workflow-section-steps-toggle').click();
}
const field=id=>page.locator('#'+id).filter({visible:true}).first();
async function screenshot(name) {
  await page.screenshot({path:'evidence/'+name+'.png',mask:[
    page.locator('input[name=api_key],[data-sensitive=true]'),
    page.getByText(/@example\.test|wf_live_/).filter({visible:true}),
  ]});
}
async function signIn() {
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:1000}});
  page=await context.newPage();
  page.setDefaultTimeout(10000);
  const startup=observeBrowserStartup(page,base.origin);
  await page.goto(base.href);
  const readiness={};
  await startup(tab=>tab.getByTestId('auth-provider-api-key').filter({visible:true}).first().waitFor(),readiness);
  if(readiness.startup) log('browser-startup',readiness);
  await visible('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]').filter({visible:true}).first();
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  const skip=visible('setup-skip');
  const nav=visible('nav-workflows');
  await skip.or(nav).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.waitFor();
  const session=await page.evaluate(async id=>(await (await fetch('/v1/cockpit/bootstrap')).json()).principal?.id===id,member.id);
  assert.equal(session,true);
  return context;
}
async function dialogGone() {await visible('step-dialog').waitFor({state:'hidden'});}
async function transform(index,name,code) {
  await visible('workflow-flow-insert-'+index).click();
  await visible('step-kind-transform').click();
  await field('step-name').fill(name);
  await visible('step-code-technical-toggle').click();
  await field('step-code').fill(code);
  await visible('step-submit').click();
  await dialogGone();
}
async function save() {
  const [response]=await Promise.all([
    page.waitForResponse(res=>res.request().method()==='PUT' && /\/v1\/workflows\/[^/]+\/draft$/.test(new URL(res.url()).pathname)),
    visible('step-savebar-save').click(),
  ]);
  const data=await response.json();
  assert.equal(response.status(),200,data.code);
  await visible('step-savebar').waitFor({state:'hidden'});
  return data;
}
try {
  const initialContext=await signIn();
  // The empty usage tab opens the manual wizard. The local fixture is never a workflow step.
  stage='fixture';
  const fixture=await api('/v1/connectors',boot.api_key,'POST',{
    slug:'authoring-fixture',name:'Synthetic authoring fixture',driver:'http',
    auth_type:'none',environment:'dev',base_url:'http://127.0.0.1:8910',
  },201);
  stage='usage';
  const usage='/cockpit/connectors/'+fixture.id;
  await page.goto(new URL(usage,base).href);
  await page.waitForURL(url=>url.origin===base.origin && url.pathname===usage);
  await visible('connector-tab-usage').click();
  await visible('connector-workflows-create').click();
  stage='create';
  await visible('create-workflow-manual').click();
  await field('create-workflow-name').fill('Synthetic invoice dispatch');
  await visible('create-workflow-next').click();
  await visible('create-workflow-trigger-request').click();
  await visible('create-workflow-next').click();
  const [created]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST' && r.url()===base.origin+'/v1/workflows/drafts'),
    page.getByRole('dialog').getByRole('button',{name:/^Create$/}).click(),
  ]);
  assert.equal(created.status(),201);
  const {workflow_id:id,version_id:version}=await created.json();
  assert.match(id,/^[a-f0-9-]{36}$/);
  await page.waitForURL(url=>url.origin===base.origin && url.pathname==='/cockpit/workflows/'+id);
  const path='/v1/workflows/'+id;
  const read=()=>api(path+'/draft',key);
  const empty=await read();
  assert.ok(version);
  assert.equal(empty.version_id,version);
  assert.equal(empty.definition.trigger.kind,'request');
  log('manual-trigger',{trigger:'request',version:empty.version_id});
  const schema={type:'object',properties:{mode:{type:'string',enum:['daily','weekly']}},required:['mode']};
  // Fixture supplies only the input contract. All steps and trigger come from visible controls.
  await api(path+'/draft',key,'PUT',{expected_draft_version_id:empty.version_id,
    definition:{...empty.definition,input_schema:schema}});
  await page.reload();
  await openSteps(id);
  await visible('workflow-steps-edit').click();
  stage='steps';
  const trigger=await visible('workflow-flow-trigger').innerText();
  assert.match(trigger,/manual|request/i);
  log('trigger-readback',{text:trigger});
  await visible('workflow-step-0').click();
  await visible('workflow-step-0-menu').click();
  await visible('workflow-step-0-remove').click();
  await transform(0,'Total','return { amount: input.scope.base.data.amount + 5 };');
  await transform(1,'Base','return { amount: 10 };');
  await visible('workflow-step-1').click();
  await visible('workflow-step-1-menu').click();
  await visible('workflow-step-1-up').click();
  const openSheet=()=>page.getByTestId(/^workflow-step-\d+-close$/).filter({visible:true}).first();
  if (await openSheet().isVisible()) await openSheet().click();
  await transform(2,'Daily dispatch','return { destination: "daily queue", amount: input.scope.total.data.amount };');
  await transform(3,'Weekly dispatch','return { destination: "weekly queue", amount: input.scope.total.data.amount };');
  await visible('workflow-flow-insert-2').click();
  await visible('step-kind-branch').click();
  await field('step-name').fill('Choose dispatch');
  await visible('step-submit').click();
  const validation=visible('step-dialog').getByText('Enter a condition.',{exact:true});
  await validation.waitFor();
  await screenshot('missing-condition');
  log('operator-error',{message:await validation.innerText()});
  await field('step-when').fill("$input.mode = 'daily'");
  await visible('step-then-daily_dispatch').check();
  await visible('step-else-weekly_dispatch').check();
  await visible('step-submit').click();
  await dialogGone();
  stage='save';
  const saved=await save();
  const canonical=await read();
  writeFileSync('evidence/canonical-workflow.json',JSON.stringify(canonical.definition,null,2)+'\n');
  assert.ok(canonical.definition.steps.every(step=>!step.connector_id && ['transform','branch'].includes(step.kind)));
  const order=canonical.definition.steps.map(step=>step.id);
  const expected=['base','total','choose_dispatch','daily_dispatch','weekly_dispatch'];
  log('saved-order',{order,kinds:canonical.definition.steps.map(step=>step.kind),route:canonical.definition.steps[2]});
  assert.deepEqual(order,expected);
  assert.deepEqual(canonical.definition.input_schema,schema);
  assert.equal(saved.version_id,canonical.version_id);
  await screenshot('saved-builder');
  stage='reopen';
  await initialContext.close();
  await signIn();
  await visible('nav-workflows').click();
  await page.getByText('Synthetic invoice dispatch',{exact:true}).filter({visible:true}).first().click();
  await openSteps(id);
  await visible('workflow-steps-edit').click();
  await visible('workflow-step-1').click();
  await visible('workflow-step-1-sheet-edit').click();
  await visible('step-code-technical-toggle').click();
  stage='help';
  await visible('step-code-help').hover();
  const help=page.getByText("JavaScript; earlier step results are at input.scope.<step_id>.data, the workflow input at input.input.",{exact:true}).filter({visible:true}).first();
  await help.waitFor();
  await screenshot('transformation-input-help');
  log('transformation-help',{text:await help.innerText()});
  await field('step-code').hover();
  for (const [kind,expression] of [
    ['legacy','return { amount: (input.amount ?? 0) + 5 };'],
    ['scoped','return { amount: input.scope.base.data.amount + 5 };'],
  ]) {
    const result=await api('/v1/executions',key,'POST',{
      source:'draft',hold_writes:true,definition:{name:'Synthetic transform help control',steps:[
        {id:'base',kind:'transform',expression:'return { amount: 10 };'},
        {id:'total',kind:'transform',expression},
      ]},
    });
    log('help-'+kind,{status:result.status,output:result.output});
  }
  const legacy=report.cases.find(row=>row.caseId==='help-legacy');
  const described=report.cases.find(row=>row.caseId==='help-scoped');
  assert.equal(legacy.status,'succeeded');
  assert.equal(legacy.output.amount,5);
  assert.equal(described.status,'succeeded');
  goal('workflow-author-follow-transform-help-read-prior-output',described.output?.amount===15?'passed':'failed',
    {help:report.cases.find(row=>row.caseId==='transformation-help').text,described,legacy});
  assert.equal(described.output.amount,15);
  stage='cancel';
  await field('step-code').fill('');
  await visible('step-submit').click();
  const missingCode=visible('step-code-error');
  await missingCode.waitFor();
  assert.equal(await missingCode.innerText(),'The transformation is missing.');
  log('operator-error-transform',{message:await missingCode.innerText()});
  await screenshot('incomplete-transform');
  await visible('step-dialog').getByRole('button',{name:'Cancel',exact:true}).click();
  await dialogGone();
  assert.deepEqual(await read(),canonical);
  log('cancel-and-reopen',{version:canonical.version_id,unchanged:true});
  goal('workflow-author-cancel-unsaved-step-edit','passed',{version:canonical.version_id,unchanged:true});
  if (await openSheet().isVisible()) await openSheet().click();
  stage='preview';
  for (const mode of ['daily','weekly']) {
    const [response]=await Promise.all([
      page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/v1/executions'),
      (async()=>{await visible('workflow-test-run').click(); await visible('workflow-test-run-'+mode).click();})(),
    ]);
    const result=await response.json();
    log('preview-'+mode,{http:response.status(),status:result.status,output:result.output,
      code:result.code,steps:result.steps?.map(step=>({key:step.step_key,status:step.status}))});
    assert.ok(response.ok(),result.code);
    assert.equal(result.status,'succeeded');
    assert.deepEqual(result.output,{destination:mode+' queue',amount:15});
    assert.deepEqual(result.steps.slice(0,3).map(step=>[step.step_key,step.status]),
      [['base','succeeded'],['total','succeeded'],['choose_dispatch','succeeded']]);
    assert.equal(result.steps.find(step=>step.step_key===mode+'_dispatch')?.status,'succeeded');
    assert.equal(result.steps.find(step=>step.step_key===(mode==='daily'?'weekly':'daily')+'_dispatch')?.status,'skipped');
    if (!await visible('workflow-test-result-output').isVisible()) await visible('workflow-test-result-technical-toggle').click();
    const rendered=visible('workflow-test-result-output');
    await rendered.waitFor();
    await page.waitForFunction(expected=>document.querySelector('[data-testid="workflow-test-result-output"]')?.textContent.includes(expected),mode+' queue');
    await screenshot('output-'+mode);
  }
  goal('workflow-author-persist-branch-and-preview-both-paths','passed',{order,previews:report.cases.filter(row=>['preview-daily','preview-weekly'].includes(row.caseId))});
  report.status='passed';
  log('complete');
} catch(error) {
  report.stoppedAt=stage;
  log('error',{message:String(error.message).slice(0,320),controls:page?
    (await page.getByRole('button').allTextContents().catch(()=>[])).map(x=>x.trim()).filter(Boolean).slice(-25):[]});
  if(page) await screenshot('stopped').catch(()=>{});
  process.exitCode=1;
} finally {await browser.close();}
