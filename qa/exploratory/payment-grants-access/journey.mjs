import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const env=process.env;
const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
const base=new URL(env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const raw=readFileSync(env.QA_PAYMENT_SOLUTIONS);
const template=JSON.parse(raw).find(item=>item.slug==='payment-grants-access');
const output=env.QA_FIRST_OUTPUT;
const report={release:env.QA_RELEASE_TAG,catalog_sha256:createHash('sha256').update(raw).digest('hex'),cases:[],http:[],ledger:[]};
const token=randomUUID();


const slug=template.slug;
const servers=[];
const credentials={stripe:randomUUID(),http:randomUUID(),'google-gmail':randomUUID()};
const signingSecret='whsec_'+randomUUID();
const buyer='buyer@example.test', group='qa-members', session='cs_qa_paid_001';
const unpaidSession='cs_qa_unpaid_002';
const grants=[], messages=[];
const save=()=>writeFileSync(join(output,'observations.json'),JSON.stringify(report,null,2)+'\n');
let admin, member, browser, reviewer;
const send=(res,status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
const fixtures={};
async function listen(provider,basePath,handler){
 const server=createServer(async(req,res)=>{
   const url=new URL(req.url,'http://127.0.0.1');
   const authorized=req.headers.authorization==='Bearer '+credentials[provider];
   if(url.pathname==='/_qa/state'&&req.method==='GET'&&authorized)
     return send(res,200,provider==='http'?grants:messages);
   const entry={provider,method:req.method,path:url.pathname,authorized};
   report.ledger.push(entry);
   try{
     let raw='';
     for await(const chunk of req)raw+=chunk;
     if(!authorized){entry.status=401;return send(res,401,{error:'fixture credential required'});}
     const result=await handler(req,url,raw,entry);
     entry.status=result?200:400;
     return send(res,entry.status,result??{error:'fixture contract mismatch'});
   }catch{
     entry.status=400;
     return send(res,400,{error:'fixture parse mismatch'});
   }
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 servers.push(server);
 const origin='http://127.0.0.1:'+server.address().port;
 fixtures[provider]={origin,base:origin+basePath};
}
const checkout=(id,email,paid)=>({id,object:'checkout.session',payment_status:paid?'paid':'unpaid',
  customer_details:{email},metadata:{access_group:group},amount_total:2400,currency:'eur',livemode:false});
await listen('stripe','/v1',(req,url,raw,entry)=>{
 const id=url.pathname.split('/').at(-1);
 if(req.method!=='GET'||url.pathname!='/v1/checkout/sessions/'+id||![session,unpaidSession].includes(id))return;
 const value=checkout(id,id===session?buyer:'unpaid@example.test',id===session);
 entry.payment={id,paid:value.payment_status,amount_minor:value.amount_total,currency:value.currency};
 return value;
});
await listen('http','',(req,url,raw,entry)=>{
 if(req.method!=='POST'||url.pathname!='/access/grants')return;
 const body=JSON.parse(raw);
 entry.entitlement=body;
 if(body.email!==buyer||body.group!==group||body.reference!==session)return;
 const row={...body,id:'qa-entitlement-'+(grants.length+1)};
 grants.push(row);return {granted:true,id:row.id};
});
await listen('google-gmail','/gmail/v1',(req,url,raw,entry)=>{
 if(req.method!=='POST'||url.pathname!='/gmail/v1/users/me/messages/send')return;
 const message=Buffer.from(JSON.parse(raw).raw,'base64url').toString('utf8');
 const header=name=>new RegExp('^'+name+': *([^\r\n]+)','im').exec(message)?.[1]?.trim();
 const recipient=header('To'),sender=header('From'),subject=header('Subject');
 entry.mail={recipient,sender,subject,has_cc:Boolean(header('Cc')),has_bcc:Boolean(header('Bcc'))};
 if(recipient!==buyer||sender!=='team@example.com'||subject!=='Welcome aboard'||entry.mail.has_cc||entry.mail.has_bcc)return;
 const saved={...entry.mail,id:'qa-mail-'+(messages.length+1)};
 messages.push(saved);return {id:saved.id,threadId:'qa-thread'};
});
async function api(path,{method='GET',body,status=200,key=member}={}){
  const response=await fetch(new URL(path,base),{method,headers:{...(key&&{authorization:'Bearer '+key}),
    ...(body!==undefined&&{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>null);
  report.http.push({method,path,status:response.status,code:data?.code??null});
  assert.equal(response.status,status,method+' '+path+' '+(data?.code??''));
  return data;
}
async function signIn(key){
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  page.setDefaultTimeout(12000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  await page.goto(base.href);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(key);
  const [login]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav=page.getByTestId('nav-workflows').filter({visible:true}),skip=page.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.first().waitFor();
  return page;
}
async function shot(page,name){
  await page.screenshot({path:join(output,name+'.png'),animations:'disabled',
    mask:[page.getByText(/@example\.test/).filter({visible:true})]});
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function browserPost(path,body){
  const result=await reviewer.evaluate(async({path,body})=>{
    const {csrf_token}=await(await fetch('/v1/cockpit/bootstrap')).json();
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':csrf_token},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  },{path,body});
  report.http.push({surface:'cockpit-session',method:'POST',path,status:result.status,code:result.data?.code??null});
  return result;
}

async function grant(path,version,preview,activate=false){
 return browserPost(path+'/execution-authorities',{workflow_version_id:version,expected_manifest_digest:preview.digest,
  execution_environment:'prod',valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
  max_runs:3,...(activate&&{activation:{expected_current_version_id:null}})});
}
function scrub(error){
 return [admin,member,signingSecret,...Object.values(credentials)].filter(Boolean).reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),String(error.message))
  .split('\n')[0].replace(/https?:\/\/\S+/g,'[loopback]').slice(0,300);
}
async function bind(workflow,hook){
 const saved=await api('/v1/webhooks/inbound',{method:'POST',status:201,body:{slug:hook,workflow_id:workflow,
  verifier:'stripe',secret:signingSecret,active:true}});
 const reopened=await api('/v1/webhooks/inbound/'+saved.id);
 assert.equal(reopened.active,true);
 assert.equal(reopened.verifier,'stripe');
 return hook;
}
async function dispatch(hook,eventId,id,email,paid){
 const event={id:eventId,object:'event',type:'checkout.session.completed',livemode:false,
   data:{object:checkout(id,email,paid)}};
 const body=JSON.stringify(event),time=Math.floor(Date.now()/1000);
 const signature=createHmac('sha256',signingSecret).update(time+'.'+body).digest('hex');
 const response=await fetch(base.origin+'/v1/hooks/'+hook,{method:'POST',body,
  headers:{'content-type':'application/json','stripe-signature':'t='+time+',v1='+signature}});
 const data=await response.json();
 return {http:response.status,event:{id:event.id,type:event.type,session:id,buyer:email,group},
   accepted:data.accepted??null,reason:data.reason??null,code:data.code??null,execution:data.execution_id??null};
}
async function reopenedState(provider){
 const r=await fetch(fixtures[provider].origin+'/_qa/state',{headers:{authorization:'Bearer '+credentials[provider]}});
 assert.equal(r.status,200);
 return r.json();
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',key:null,body:{token:env.QA_FIRST_BOOTSTRAP,
    admin_email:'checkout-operator@example.test',tenant_name:'Synthetic Checkout Workspace',llm_provider:'mock',llm_api_key:'mock'}});
  admin=member=boot.api_key;
  const person=await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,
    name:'Disposable checkout reviewer',expires_at:new Date(Date.now()+3600000).toISOString()}});
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  for(let i=0;i<20;i++){
    if((await api('/v1/settings/egress.mode')).value==='permissive')break;
    await sleep(450);
  }

  const bindings={};
  for(const [kind,fixture] of Object.entries(fixtures)){
    const connector=await api('/v1/connectors',{method:'POST',status:201,body:{slug:kind,name:'Owned '+kind,base_url:fixture.base,
      driver:'http',environment:'prod',auth_type:'bearer',template_slug:kind,template_source:'builtin'}});
    await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token:credentials[kind]}});
    assert.equal((await api('/v1/connectors/'+connector.id)).base_url.replace(/\/$/,''),fixture.base);
    bindings[kind]=connector.id;
  }
  report.fixture_bindings=Object.keys(bindings);
  const published=(await api('/v1/recipe-packs/solutions')).recipes.find(r=>r.recipe_slug===slug);
  const clean=entry=>structuredClone(entry).steps.map(step=>{
    const match=template.required_connectors.find(row=>row.placeholder===step.connector_id);
    if(match)step.connector_id=bindings[match.template];
    return step;
  });
  const steps=clean(published.workflow);
  assert.deepEqual(steps,clean(template.workflow));
  assert.deepEqual(published.workflow.trigger,template.workflow.trigger);
  report.catalog_parity=true;
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  reviewer=await signIn(person.plaintext_key);
  const stock=await browserPost('/v1/workflows',{...published.workflow,steps,recipe:{vertical:'solutions',slug}});
  assert.equal(stock.status,201);
  const path='/v1/workflows/'+stock.data.id, version=stock.data.current_version_id;
  const preview=await api(path+'/versions/'+version+'/authority-preview?environment=prod');
  const requested=await grant(path,version,preview);
  report.stock={install_http:stock.status,trigger:stock.data.trigger,workflow:stock.data.id,preview:{
    eligible:preview.eligible_for_repeated_runs,issues:preview.manifest.issues,refusals:preview.request_refusals},
    approval:{http:requested.status,code:requested.data.code??null}};
  await reviewer.goto(base.origin+'/cockpit/workflows/'+stock.data.id+'#workflow-automation');
  await reviewer.getByTestId('workflow-automation').waitFor();
  if(requested.status!==201)await reviewer.getByText(/Fix needed|Set limits/).first().waitFor({timeout:4000}).catch(()=>{});
  await shot(reviewer,'stock-cockpit-review');
  const stockHook=await bind(stock.data.id,'qa-checkout-stock');
  const offset=report.ledger.length;
  report.stock.event=await dispatch(stockHook,'evt_qa_stock_paid',session,buyer,true);
  if(report.stock.event.execution){
    for(let i=0;i<60;i++){
      const row=await api('/v1/executions/'+report.stock.event.execution);
      report.stock.execution={status:row.status,source:row.request_source,outcome:row.outcome};
      if(['succeeded','failed','aborted'].includes(row.status))break;
      await sleep(250);
    }
  }
  report.stock.receiver_delta=report.ledger.length-offset;
  report.stock.independent={grants:await reopenedState('http'),mail:await reopenedState('google-gmail')};
  save();
  // A configured control applies scoped limits through normal authority review.
  const controlSteps=steps.map(step=>{
    if(step.kind!=='request')return step;
    const variable=step.id==='verify_payment'?{'scope.parse_event.data.session_id':{class:'identifier'}}:{};
    return {...step,boundary:{variables:variable,max_calls:1,max_body_bytes:step.method==='POST'?4096:0}};
  });
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{
    ...published.workflow,name:'Paid checkout local contract control',slug:'qa-paid-checkout-local-control',steps:controlSteps}}});
  const controlPath='/v1/workflows/'+draft.workflow_id;
  const review=await api(controlPath+'/versions/'+draft.version_id+'/authority-preview?environment=prod');
  const authorized=await grant(controlPath,draft.version_id,review,true);
  report.control={approval:{http:authorized.status,code:authorized.data.code??null},preview:{
    eligible:review.eligible_for_repeated_runs,refusals:review.request_refusals},attempts:[]};
  if(authorized.status!==201){save();throw new Error('Configured approval returned '+authorized.status);}
  const hook=await bind(draft.workflow_id,'qa-checkout-configured');
  const beforeControl={grants:await reopenedState('http'),mail:await reopenedState('google-gmail')};
  for(const [paid,id,email] of [[false,unpaidSession,'unpaid@example.test'],[true,session,buyer]]){
    const start=report.ledger.length;
    const received=await dispatch(hook,paid?'evt_qa_configured_paid':'evt_qa_configured_unpaid',id,email,paid);
    const attempt={paid,received};
    report.control.attempts.push(attempt);
    assert.equal(received.http,200);
    assert.equal(received.accepted,true);
    assert.ok(received.execution);
    let execution;
    for(let i=0;i<60;i++){
      execution=await api('/v1/executions/'+received.execution);
      if(['succeeded','failed','aborted'].includes(execution.status))break;
      await sleep(250);
    }
    attempt.execution={status:execution.status,source:execution.request_source,version:execution.workflow_version_id,outcome:execution.outcome};
    attempt.receiver=report.ledger.slice(start);
    const steps=(await api('/v1/executions/'+received.execution+'/steps')).items;
    attempt.steps=steps.map(step=>({key:step.step_key,status:step.status,error:step.error?.code??null,
      ...(step.step_key==='result'&&{output:step.output_preview})}));
    attempt.fresh={grants:await reopenedState('http'),mail:await reopenedState('google-gmail')};
    await reviewer.goto(base.origin+'/cockpit/runs/'+received.execution);
    await reviewer.getByTestId('run-detail-steps').waitFor();
    await shot(reviewer,paid?'configured-paid-run':'configured-unpaid-run');
    save();
    assert.equal(execution.status,'succeeded');
    assert.equal(execution.workflow_version_id,draft.version_id);
    assert.deepEqual(attempt.receiver.map(x=>[x.provider,x.status]),paid?[['stripe',200],['http',200],['google-gmail',200]]:[['stripe',200]]);
    assert.equal(attempt.fresh.grants.length,beforeControl.grants.length+(paid?1:0));
    assert.equal(attempt.fresh.mail.length,beforeControl.mail.length+(paid?1:0));
    if(paid){
      assert.deepEqual(attempt.fresh.grants.at(-1),{email:buyer,group,reference:session,id:'qa-entitlement-'+(beforeControl.grants.length+1)});
      assert.equal(attempt.fresh.mail.at(-1).recipient,buyer);
      assert.deepEqual(steps.find(step=>step.step_key==='result').output_preview,{status:'granted',email:buyer,group,message_id:attempt.fresh.mail.at(-1).id});
    }else{
      assert.deepEqual(steps.find(step=>step.step_key==='result').output_preview,{status:'not_paid',email,group});
    }
  }
}catch(error){report.diagnostic=scrub(error);process.exitCode=1;}
finally{
 report.finished=new Date().toISOString();
 save();
 await browser?.close();
 for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
