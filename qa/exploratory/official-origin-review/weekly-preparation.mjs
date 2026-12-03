import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_OUTPUT: evidence } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
let key,browser,session;
let current;
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  if (current) current.http.push({method,route:path,expected:status,actual:result.status,code:result.data?.code,
    ...(path==='/v1/workflows/drafts'&&result.status!==status?{diagnostic:result.data}:{})});
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn(identity) {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage();
  await page.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(identity);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip=page.getByTestId('setup-skip');
  const nav=page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.waitFor();
  return { page, csrf };
}

const {createHash}=await import('node:crypto');
const catalog=readFileSync(process.env.QA_PRODUCT+'/apps/engine/src/connectors/solutions.json');
const stock=JSON.parse(catalog).find(row=>row.slug==='weekly-run-digest');
const input={recipient:'ops@example.test',sender:'reports@example.test'};
const report={started:new Date().toISOString(),catalogSha256:createHash('sha256').update(catalog).digest('hex'),input,http:[],browser:[]};
current=report;
let workflowPath,workflowId;
async function collect(){
  if(!workflowPath)return;
  report.finalPreview=await api(workflowPath+'/versions/'+report.version+'/authority-preview?environment=dev');
  report.schedules=await api('/v1/schedules');
  assert.ok(report.schedules.schedules.every(schedule=>schedule.paused));
  const history=await api('/v1/executions?workflow_id='+workflowId);
  report.runs=[];
  for(const row of history.items){
    assert.equal(row.hold_writes,true);
    report.runs.push({row,steps:(await api('/v1/executions/'+row.id+'/steps')).items});
  }
}
async function shot(name){
  await session.page.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});
}
try{
  assert.equal(JSON.parse(readFileSync(join(evidence,'isolation.json'))).engine_network_internal,true);
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:process.env.SUBKIT_BOOTSTRAP_KEY,
    admin_email:'reviewer@example.test',tenant_name:'Synthetic Weekly Review',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const createKey=(name,scopes)=>api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',
    owner_id:boot.user_id,name,...(scopes&&{scopes})}});
  const person=await createKey('Offline reviewer');
  const history=await createKey('Recipe history reader',['execution:read','stats:read','stats:read:all']);
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  const bindings={};
  report.origins={http:'http://127.0.0.1:3000','google-gmail':'https://gmail.googleapis.com/gmail/v1'};
  for(const [slug,base_url] of Object.entries(report.origins)){
    const connector=await api('/v1/connectors',{method:'POST',status:201,body:{slug,name:'Review '+slug,driver:'http',
      base_url,auth_type:'bearer',environment:'dev',template_slug:slug,template_source:'builtin'}});
    await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',
      token:slug==='http'?history.plaintext_key:randomUUID()}});
    bindings[slug]=connector.id;
  }
  const definition=structuredClone(stock.workflow);
  for(const step of definition.steps){
    const required=stock.required_connectors.find(row=>row.placeholder===step.connector_id);
    if(required)step.connector_id=bindings[required.template];
  }
  // The exact stock install creates its Friday schedule immediately.
  const weekday=new Intl.DateTimeFormat('en',{timeZone:'Europe/Berlin',weekday:'short'}).format(new Date());
  assert.ok(['Mon','Tue','Wed'].includes(weekday),'Use a disposable run well before the next Friday dispatch');
  const installed=await api('/v1/workflows',{method:'POST',status:201,body:{...definition,recipe:{vertical:'solutions',slug:stock.slug}}});
  workflowId=installed.id;
  workflowPath='/v1/workflows/'+workflowId;
  report.version=installed.current_version_id;
  const schedules=await api('/v1/schedules?workflow_id='+workflowId);
  assert.equal(schedules.total,1);
  report.schedule=await api('/v1/schedules/'+schedules.schedules[0].id,{method:'PUT',body:{input}});
  assert.equal(report.schedule.paused,false);
  assert.equal(report.schedule.cron,stock.workflow.trigger.cron);
  assert.equal(report.schedule.timezone,stock.workflow.trigger.tz);
  const previewRoute=workflowPath+'/versions/'+report.version+'/authority-preview?environment=dev';
  report.before=await api(previewRoute);
  assert.equal(report.before.preparation_required,true);
  assert.ok(report.before.schedules.length===1&&Date.parse(report.before.schedules[0].next_run_at)>Date.now()+3600000);
  session=await signIn(person.plaintext_key);
  const page=session.page;
  page.on('response',async response=>{
    const route=new URL(response.url()).pathname;
    if(!route.endsWith('/prepare-authority')&&!route.endsWith('/execution-authorities'))return;
    const request=response.request();
    if(request.method()!=='POST')return;
    report.browser.push({route,status:response.status(),request:request.postDataJSON(),response:await response.json().catch(()=>null)});
  });
  await page.goto(base+'/cockpit/workflows/'+workflowId);
  const strip=page.getByTestId('workflow-status-strip');
  const prepareButton=page.getByRole('button',{name:'Run the preparation again',exact:true});
  await prepareButton.waitFor({timeout:12000});
  await shot('stock-review-state');
  const [prepared]=await Promise.all([page.waitForResponse(response=>response.request().method()==='POST'&&
    new URL(response.url()).pathname.endsWith('/prepare-authority')),prepareButton.click()]);
  report.prepare={status:prepared.status(),body:await prepared.json()};
  assert.equal(report.prepare.status,200);
  assert.equal(report.prepare.body.prepared,true);
  report.preparedPreview=await api(previewRoute);
  assert.equal(report.preparedPreview.eligible_for_repeated_runs,true,JSON.stringify(report.preparedPreview.request_refusals));
  await page.reload();
  const approve=strip.getByRole('button',{name:/Approve/i}).first();
  await approve.waitFor({timeout:12000});
  await approve.click();
  const dialog=page.getByTestId('authority-grant-dialog');
  await dialog.waitFor();
  await dialog.getByText('From '+input.sender+' to '+input.recipient,{exact:true}).waitFor({timeout:15000});
  report.visibleReview=await dialog.innerText();
  await shot('review-recipient');
  const confirm=page.getByTestId('authority-grant-confirm');
  const runAfter=page.getByTestId('authority-start-run');
  if(await runAfter.count())assert.equal(await runAfter.getAttribute('data-state'),'unchecked');
  await dialog.getByTestId('authority-limit-runs').fill('1');
  const [grant]=await Promise.all([page.waitForResponse(response=>response.request().method()==='POST'&&
    new URL(response.url()).pathname.endsWith('/execution-authorities')),confirm.click()]);
  report.grant={status:grant.status(),request:grant.request().postDataJSON(),body:await grant.json()};
  assert.equal(report.grant.status,201);
  assert.notEqual(report.grant.request.start_run,true);
  const id=report.grant.body.id;
  report.readback=await api(workflowPath+'/execution-authorities/'+id);
  assert.equal(report.readback.workflow_version_id,report.version);
  assert.equal(report.readback.reserved_runs,0);
  assert.ok(report.readback.effect_manifest.effects.some(effect=>effect.report_delivery?.to===input.recipient));
  assert.equal(report.readback.max_runs,1);
  assert.equal(report.readback.remaining_runs,1);
  if(process.env.QA_WEEKLY_RECIPIENT_CHANGE==='1'){
    const changedInput={...input,recipient:'finance@example.test'};
    const change={expected:changedInput};
    report.recipientChange=change;
    await api('/v1/schedules/'+report.schedule.id,{method:'PUT',body:{input:changedInput}});
    const saved=(await api('/v1/schedules?workflow_id='+workflowId)).schedules[0];
    assert.equal(saved.input.recipient,changedInput.recipient);
    change.schedule=saved;
    change.authorityBeforePreparation=await api(workflowPath+'/execution-authorities/'+id);
    change.previewBefore=await api(previewRoute);
    await page.reload();
    await strip.waitFor();
    await shot('changed-recipient-status');
    change.cockpitBefore=await strip.innerText();
    const action=page.getByRole('button',{name:'Run the preparation again',exact:true});
    if(await action.isVisible()){
      const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
        new URL(r.url()).pathname.endsWith('/prepare-authority')),action.click()]);
      change.preparation={surface:'Cockpit',status:response.status(),body:await response.json()};
    }else{
      change.preparation=await page.evaluate(async({path,csrf})=>{
        const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf},
          body:JSON.stringify({environment:'dev'})});
        return {surface:'authenticated Cockpit session HTTP',status:response.status,body:await response.json()};
      },{path:workflowPath+'/versions/'+report.version+'/prepare-authority',csrf:session.csrf});
    }
    change.previewAfter=await api(previewRoute);
    change.authorityAfter=await api(workflowPath+'/execution-authorities/'+id);
    const original=change.authorityAfter.effect_manifest.effects.find(effect=>effect.step_id==='send_digest');
    assert.equal(original.report_delivery.to,input.recipient);
    assert.equal(change.authorityAfter.reserved_runs,0);
    assert.equal(change.authorityAfter.remaining_runs,1);
    await shot('changed-recipient-after-preparation');
    const replacement={...definition,slug:stock.slug,description:definition.description+' Finance recipient review.'};
    const draft=await api(workflowPath+'/draft',{method:'PUT',body:{
      expected_current_version_id:report.version,expected_draft_version_id:null,definition:replacement}});
    const draftPath=workflowPath+'/versions/'+draft.version_id;
    const sessionPost=async(path,body)=>page.evaluate(async({path,body,csrf})=>{
      const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf},
        body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    },{path,body,csrf:session.csrf});
    const replacementReview={version:draft.version_id};
    change.replacementReview=replacementReview;
    replacementReview.before=await api(draftPath+'/authority-preview?environment=dev');
    replacementReview.preparation=await sessionPost(draftPath+'/prepare-authority',{environment:'dev'});
    assert.equal(replacementReview.preparation.status,200);
    assert.equal(replacementReview.preparation.body.prepared,true);
    replacementReview.preview=await api(draftPath+'/authority-preview?environment=dev');
    const newScope=replacementReview.preview.manifest.effects.find(effect=>effect.step_id==='send_digest');
    assert.equal(newScope.report_delivery.to,changedInput.recipient);
    replacementReview.grant=await sessionPost(workflowPath+'/execution-authorities',{
      workflow_version_id:draft.version_id,expected_manifest_digest:replacementReview.preview.digest,
      execution_environment:'dev',...replacementReview.preview.suggested_bounds,max_runs:1});
    assert.equal(replacementReview.grant.status,201);
    replacementReview.readback=await api(workflowPath+'/execution-authorities/'+replacementReview.grant.body.id);
    assert.equal(replacementReview.readback.active_version,false);
    assert.equal(replacementReview.readback.reserved_runs,0);
    assert.equal(replacementReview.readback.remaining_runs,1);
    assert.equal(replacementReview.readback.effect_manifest.effects.find(effect=>effect.step_id==='send_digest').report_delivery.to,
      changedInput.recipient);

  }
  report.complete=true;
}catch(error){
  report.diagnostic=String(error.message).split('\n').slice(0,12).join('\n');
  if(session){
    report.visiblePage=(await session.page.locator('body').innerText().catch(()=>'' )).slice(0,6000);
    await shot('last-cockpit-state').catch(()=>{});
  }
  process.exitCode=1;
}finally{
  try{
    if(report.schedule)report.paused=await api('/v1/schedules/'+report.schedule.id,{method:'PUT',body:{paused:true}});
    await collect();
  }catch(error){report.readbackDiagnostic=String(error.message);process.exitCode=1;}
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'result.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
}
