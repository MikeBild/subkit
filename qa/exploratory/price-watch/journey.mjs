import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const report={release:PIN.tag,started:new Date().toISOString(),runs:[],wire:[]};
let key,browser,current,session,reporter;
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

const token=randomUUID();
const mail=[];
let phase, price=1200, available=true, checkpoint=null;
const recipient='buyer@example.test';
const product='Warehouse label rolls';
const fixture=createServer(async(req,res)=>{
  const reply=(status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
  try {
    if(req.method==='GET'&&req.url==='/inspect')return reply(200,{mail,checkpoint});
    if(req.method==='GET'&&req.url==='/price'){
      report.wire.push({phase,route:'/price',status:available?200:503,at:new Date().toISOString()});
      if(!available)return reply(503,{message:'Synthetic price page temporarily unavailable'});
      return res.writeHead(200,{'content-type':'text/html'}).end(
        '<!doctype html><h1>'+product+'</h1><p id="price" data-price-cents="'+price+'">$'+(price/100).toFixed(2)+'</p>');
    }
    const authenticated=req.headers.authorization==='Bearer '+token;
    if(!authenticated)return reply(401,{error:'invalid fixture credential'});
    if(req.url==='/checkpoint'&&req.method==='GET')return reply(200,{cents:checkpoint});
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const data=JSON.parse(raw);
    if(req.url==='/mail'&&req.method==='POST'){
      assert.equal(typeof data.to,'string');
      assert.equal(typeof data.subject,'string');
      assert.equal(typeof data.text,'string');
      mail.push(data);
    }else if(req.url==='/checkpoint'&&req.method==='POST'){
      assert.match(String(data.cents),/^\d+$/);
      checkpoint=Number(data.cents);
    }else return reply(404,{error:'unknown fixture route'});
    report.wire.push({phase,route:req.url,status:200,data,at:new Date().toISOString()});
    return reply(200,{received:true});
  }catch(error){
    report.wire.push({phase,route:req.url,status:422,error:String(error.message).split('\n')[0]});
    return reply(422,{error:'fixture rejected request'});
  }
});
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+fixture.address().port;
const inspect=async()=> (await fetch(origin+'/inspect')).json();
const expectedMail=(before,after)=>({to:recipient,subject:product+' price changed',
  text:product+' moved from $'+(before/100).toFixed(2)+' to $'+(after/100).toFixed(2)+'. Source: '+origin+'/price'});
try {
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'reviewer@example.test',tenant_name:'Synthetic Price Watch',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const admin=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Price watch reviewer'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  const connector=await api('/v1/connectors',{method:'POST',status:201,body:{
    name:'Owned price page and mailbox',slug:'price-watch-fixture',driver:'http',environment:'dev',auth_type:'bearer',base_url:origin}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token}});
  session=await signIn(admin);
  const member=await api('/v1/identity/users',{method:'POST',status:201,body:{email:'operator@example.test',
    display_name:'Price watch operator',role:'member',invite:{}}});
  const adminKey=key;
  key=undefined;
  reporter=await signIn((await api('/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}})).api_key);
  key=adminKey;

  const request=(id,method,path,body)=>({id,kind:'request',connector_id:connector.id,method,path,
    boundary:{variables:{},max_calls:1,max_body_bytes:4096},...(body&&{body})});
  const compareCode=`
    const page=input.scope.page.data;
    if(typeof page !== 'string') throw new Error('Expected HTML from price page');
    const match=/id="price" data-price-cents="([0-9]+)"/.exec(page);
    if(!match) throw new Error('Missing price at the selected element');
    const cents=Number(match[1]);
    const previous=input.scope.checkpoint.data.cents;
    const money=value=>'$'+(value/100).toFixed(2);
    return {cents,changed:previous!==null && previous!==cents,previous,
      text: ${JSON.stringify(product)}+' moved from '+money(previous)+' to '+money(cents)+'. Source: '+${JSON.stringify(origin+'/price')}};
  `;
  const definition={name:'Watch warehouse label roll price',slug:'qa-watch-price-and-email',
    input_schema:{type:'object'},steps:[
      request('page','GET','/price'),
      request('checkpoint','GET','/checkpoint'),
      {id:'compare',kind:'transform',language:'javascript',expression:compareCode},
      {id:'change',kind:'branch',when:'$boolean(compare.data.changed)',then_steps:['mail']},
      request('mail','POST','/mail',{to:recipient,subject:product+' price changed',text:'${scope.compare.data.text}'}),
      request('remember','POST','/checkpoint',{cents:'${scope.compare.data.cents}'}),
    ]};
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
  const workflow='/v1/workflows/'+draft.workflow_id;
  const review=await api(workflow+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  report.review={workflow:draft.workflow_id,version:draft.version_id,digest:review.digest,issues:review.manifest.issues,
    beforeApproval:await inspect(),runsAllowed:6};
  const authority=await api(workflow+'/execution-authorities',{...session,method:'POST',status:201,body:{
    workflow_version_id:draft.version_id,expected_manifest_digest:review.digest,execution_environment:'dev',
    ...review.suggested_bounds,max_runs:6,activation:{expected_current_version_id:null}}});
  report.review.authority=authority.id;
  const checks=[
    ['baseline',1200,true,'succeeded',1200,[]],
    ['price-change',1350,true,'succeeded',1350,[expectedMail(1200,1350)]],
    ['same-price',1350,true,'succeeded',1350,[expectedMail(1200,1350)]],
    ['source-unavailable',1100,false,'failed',1350,[expectedMail(1200,1350)]],
    ['source-restored',1100,true,'succeeded',1100,[expectedMail(1200,1350),expectedMail(1350,1100)]],
  ];
  for(const [label,amount,up,status,saved,deliveries] of checks){
    phase=label;
    price=amount;
    available=up;
    const run={phase,source:{amount,available},expected:{status,checkpoint:saved,mail:deliveries},before:await inspect(),http:[]};
    current=run;
    report.runs.push(run);
    const launched=await api('/v1/executions',{...reporter,method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,
      input:{},idempotency_key:'price-watch-'+phase,execution_authority_id:authority.id}});
    const ref='/v1/executions/'+launched.execution_id;
    let detail;
    for(let poll=0;poll<80;poll++){
      detail=await api(ref);
      if(['succeeded','failed'].includes(detail.status))break;
      await delay(250);
    }
    const steps=await api(ref+'/steps');
    run.actual={id:launched.execution_id,version:detail.workflow_version_id,status:detail.status,
      steps:(steps.items??steps).map(step=>({key:step.step_key,status:step.status,output:step.output_preview,error:step.error})),
      ...await inspect()};
    await reporter.page.goto(base+'/cockpit/runs/'+launched.execution_id);
    const timeline=reporter.page.getByTestId('run-detail-steps');
    await timeline.waitFor();
    run.cockpit=await timeline.innerText();
    await timeline.screenshot({path:join(evidence,phase+'-history.png')});
    assert.equal(run.actual.version,draft.version_id);
    assert.deepEqual({status:run.actual.status,checkpoint:run.actual.checkpoint,mail:run.actual.mail},run.expected);
  }
  report.result='passed';
}catch(error){
  report.result='inconclusive';
  report.diagnostic=String(error.message).split('\n').slice(0,12).join('\n');
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'result.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  await new Promise(resolve=>fixture.close(resolve));
}
