import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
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
const root=process.env.QA_PRODUCT+'/apps/engine/src/connectors/';
const raw=readFileSync(root+'solutions.json');
const solutions=JSON.parse(raw);
const templates=JSON.parse(readFileSync(root+'templates.json'));
const report={started:new Date().toISOString(),catalogSha256:createHash('sha256').update(raw).digest('hex'),cases:[],http:[]};
current=report;
async function browserPost(path,body){
  const result=await session.page.evaluate(async({path,body,csrf})=>{
    const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf},body:JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  },{path,body,csrf:session.csrf});
  report.http.push({method:'POST',route:path,status:result.status,code:result.data?.code});
  return result;
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{
    token:process.env.SUBKIT_BOOTSTRAP_KEY,admin_email:'reviewer@example.test',tenant_name:'Synthetic Offline Review',
    llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const person=await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Offline reviewer'}});
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'strict'}});
  const bindings={};
  report.origins={};
  const origins={http:'https://offline-api.example.test'};
  for(const slug of ['http','google-gmail','google-drive','stripe']){
    const base_url=origins[slug]??templates.find(template=>template.slug===slug).base_url;
    report.origins[slug]=base_url;
    const connector=await api('/v1/connectors',{method:'POST',status:201,body:{slug,name:'Review '+slug,
      driver:'http',base_url,auth_type:'bearer',environment:'dev',template_slug:slug,template_source:'builtin'}});
    await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token:randomUUID()}});
    bindings[slug]=connector.id;
  }
  session=await signIn(person.plaintext_key);
  const pack=await api('/v1/recipe-packs/solutions');
  for(const slug of ['weekly-run-digest','invoice-attachments-to-drive','payment-grants-access']){
    const stock=solutions.find(item=>item.slug===slug);
    const published=pack.recipes.find(row=>row.recipe_slug===slug);
    const bind=workflow=>{
      const value=structuredClone(workflow);
      for(const step of value.steps){
        const required=stock.required_connectors.find(row=>row.placeholder===step.connector_id);
        if(required)step.connector_id=bindings[required.template];
      }
      return value;
    };
    assert.deepEqual(bind(published.workflow),bind(stock.workflow));
    const definition=bind(stock.workflow);
    const variants=['stock-1','stock-2'];
    if(slug==='weekly-run-digest')variants.push('declared-recipient-control');
    for(const variant of variants){
      const control=variant==='declared-recipient-control';
      const candidate=structuredClone(definition);
      const reviewInput={recipient:'ops@example.test',sender:'reports@example.test'};
      if(control)candidate.steps.find(step=>step.id==='send_digest').report_delivery={
        kind:'gmail_report',to:reviewInput.recipient,from:reviewInput.sender,content_type:'text/html'};
      const check={slug,variant,stockSteps:!control,...(control&&{reviewInput})};
      report.cases.push(check);
      const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{...candidate,slug:slug+'-'+variant}}});
      const path='/v1/workflows/'+draft.workflow_id;
      check.draft=await api(path+'/draft');
      assert.equal(check.draft.version_id,draft.version_id);
      assert.equal(check.draft.current_version_id,null);
      check.preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
      const response=await browserPost(path+'/execution-authorities',{
        workflow_version_id:draft.version_id,execution_environment:'dev',expected_manifest_digest:check.preview.digest,
        ...check.preview.suggested_bounds,max_runs:1});
      check.authority={status:response.status,code:response.data.code??null,message:response.data.message??null};
      await session.page.goto(base+'/cockpit/workflows/'+draft.workflow_id);
      await session.page.getByTestId('nav-workflows').waitFor();
      await session.page.screenshot({path:join(evidence,slug+'-'+variant+'.png'),animations:'disabled'});
      const state=await api(path+'/draft');
      assert.equal(state.current_version_id,null);
      const history=await api('/v1/executions?workflow_id='+draft.workflow_id);
      assert.equal(history.total,0);
      check.after={activeVersion:state.current_version_id,executions:history.total};
    }
  }
  const schedules=await api('/v1/schedules');
  const scheduleCount=schedules.schedules.length;
  assert.equal(schedules.total,scheduleCount);
  assert.equal(scheduleCount,0);
  report.totalSchedules=scheduleCount;
  const allHistory=await api('/v1/executions');
  assert.equal(allHistory.total,0);
  report.totalExecutions=allHistory.total;
  report.complete=true;
}catch(error){
  report.diagnostic=String(error.message).split('\n').slice(0,8).join('\n');
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'result.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
}
