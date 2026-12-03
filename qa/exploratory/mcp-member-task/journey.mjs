import assert from 'node:assert/strict';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from './client.mjs';

const {QA_BASE:base,QA_FIRST_OUTPUT:out,QA_FIRST_BOOTSTRAP,QA_PLAYWRIGHT_MODULE}=process.env;
const report={tag:process.env.QA_RELEASE_TAG,engine:process.env.QA_FIRST_ENGINE_SHA,
  machine:process.env.QA_FIRST_MACHINE_SHA,wire:[]};
let browser,provider,page,stage='start loopback model';
async function until(fn,predicate,seconds=25){
  const end=Date.now()+seconds*1000;
  do {
    const value=await fn();
    if(predicate(value))return value;
    await delay(400);
  }while(Date.now()<end);
  throw Error('Expected state did not appear');
}
async function request(path,key,{method='GET',body,status=200}={}){
  const r=await fetch(base+path,{method,headers:{...(key&&{authorization:'Bearer '+key}),
    ...(body&&{'content-type':'application/json'})},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  const data=await r.json();
  assert.equal(r.status,status,method+' '+path+' '+(data.code??''));
  return data;
}
async function shot(name){
  await page.screenshot({path:out+'/'+name+'.png',mask:[page.locator('input,textarea')]});
}
function projection(run){
  return {id:run.id, task:run.task_id, state:run.state, conversation:run.conversation_id,
    startedBy:run.started_by, completedBy:run.completed_by, waitingReason:run.waiting_reason,
    failureCode:run.failure_code,pendingQuestion:run.pending_question};
}
async function decision(client,tool,args){
  const reply=await client.call(tool,args);
  if(reply.status!=='needs_confirm')return reply;
  assert.equal(typeof reply.approval_url,'string','Engine returned no approval URL');
  const url=new URL(reply.approval_url,base);
  assert.equal(url.origin,base);
  await page.goto(url.href);
  await page.getByRole('button',{name:'Allow once',exact:true}).click();
  await page.getByRole('heading',{name:'Allowed once',exact:true}).waitFor();
  return client.call('confirm_tool_call',{tool,confirm_id:reply.tool_call_id});
}
try{
  mkdirSync('evidence',{recursive:true});
  provider=spawn(process.execPath,[new URL('../../task-personas/provider.mjs',import.meta.url).pathname,'model-port'],
    {env:{PATH:process.env.PATH,QA_MCP_MEMBER_TASK:'1'},stdio:'ignore'});
  await until(()=>existsSync('model-port'),Boolean);
  const model='http://127.0.0.1:'+readFileSync('model-port','utf8').trim()+'/v1';
  stage='bootstrap synthetic member';
  const boot=await request('/v1/bootstrap/complete',null,{method:'POST',body:{
    token:QA_FIRST_BOOTSTRAP,admin_email:'task-admin@example.test',tenant_name:'Synthetic MCP Task QA',
    llm_provider:'mock',llm_api_key:'mock',
  }});
  for(const [path,value] of [['server.public_base_url',base],['llm.providers.openai.base_url',model],['llm.providers.openai.api_key','synthetic-offline'],
    ['llm.providers.openai.model','qa-offline'],['llm.provider','openai']]){
    await request('/v1/settings/'+path,boot.api_key,{method:'PUT',body:{value}});
  }
  for(const [path,value] of [['llm.model','qa-offline'],['llm.provider','openai'],['llm.api_key','synthetic-offline']]){
    await request('/v1/settings/'+path+'?tenant='+boot.tenant_id,boot.api_key,{method:'PUT',body:{value}});
  }
  stage='prove active loopback model configuration';
  const settings=await request('/v1/settings',boot.api_key);
  await until(()=>readFileSync('engine.log','utf8').split('\n').some(line=>{
    try {
      const row=JSON.parse(line);
      return row.module==='runtime_config'&&row.action==='revision.applied'&&row.revision===settings.active_revision;
    }catch{return false;}
  }),Boolean);
  report.runtimeConfigRevision=settings.active_revision;
  const member=await request('/v1/identity/users',boot.api_key,{method:'POST',status:201,
    body:{email:'inventory-member@example.test',display_name:'Synthetic Inventory Member',role:'member',invite:{}}});
  await request('/v1/identity/invites/redeem',null,{method:'POST',body:{token:member.invite.plaintext_token}});
  async function memberKey(name,scopes){
    const key=await request('/v1/identity/api-keys',boot.api_key,{method:'POST',status:201,
      body:{owner_kind:'user',owner_id:member.id,name,scopes}});
    return key.plaintext_key;
  }
  const browserKey=await memberKey('Browser');
  const author=new Client(base,'authoring',await memberKey('Authoring',['*','mcp:authoring']),report.wire);
  const reader=new Client(base,'read',await memberKey('Read',['*']),report.wire);
  const {chromium}=await import(QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  report.chromium=browser.version();
  page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const login=page.locator('input[name=api_key]');
  await login.fill(browserKey);
  await login.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  const skip=page.getByTestId('setup-skip'),tasks=page.getByTestId('nav-tasks');
  await tasks.or(skip).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await tasks.waitFor();
  const identity=await page.evaluate(()=>fetch('/v1/cockpit/bootstrap').then(r=>r.json()));
  assert.equal(identity.principal.id,member.id);
  report.member={id:member.id,tenant:identity.tenant.id,role:'member'};
  stage='MCP authoring saves two similarly named tasks';
  report.authoringInit=await author.initialize();
  await author.refresh();
  const authorIdentity=(await author.call('whoami',{})).data;
  report.authorIdentity={actor:authorIdentity.actor_id,tenant:authorIdentity.tenant.id};
  assert.deepEqual(report.authorIdentity,{actor:member.id,tenant:identity.tenant.id});
  const title='Inventory total';
  const done='The labeled workbook and inventory quantity are visible.';
  const names=[title+' — current',title+' — comparison'];
  const taskIds=[];
  report.saved=[];
  for(const name of names){
    const goal='Ask which workbook should contain the total of synthetic counts 2 and 3, then report the result.';
    const result=await decision(author,'save_task',{name,goal,done_when:done,plan:{title:name,goal,
      cancelled:false,completion_step_id:null,steps:[{id:'calculate',label:'Calculate inventory total',
        criterion:{kind:'assessment',description:done,result:null},depends_on:[],evidence_ids:[],
        note:null,progress:'open',next_action:null}]}});
    report.saved.push({ok:result.ok,code:result.error_code,status:result.status,data:result.data,details:result.details});
    assert.equal(result.ok,true);
    taskIds.push(result.data.task_id);
  }
  const readRuns=async id=>(await request('/v1/tasks/'+id+'/runs',browserKey)).total;
  report.before=await Promise.all(taskIds.map(readRuns));
  assert.deepEqual(report.before,[0,0]);

  stage='MCP Read session finds and starts the intended task';
  report.readInit=await reader.initialize();
  await reader.refresh();
  const readIdentity=(await reader.call('whoami',{})).data;
  report.readIdentity={actor:readIdentity.actor_id,tenant:readIdentity.tenant.id};
  assert.deepEqual(report.readIdentity,report.authorIdentity);
  assert.ok(!reader.tools.some(tool=>tool.name==='save_task'));
  const found=(await reader.call('find_task',{query:title})).data.tasks;
  report.matches=found.map(({id,name})=>({id,name}));
  assert.deepEqual(new Set(found.map(task=>task.id)),new Set(taskIds));
  const selected=found.find(task=>task.name===names[0]);
  const started=Date.now();
  const start=await decision(reader,'run_task',{task_id:selected.id});
  report.start={elapsedMs:Date.now()-started,ok:start.ok,code:start.error_code,data:start.data};
  assert.equal(start.ok,true);
  const runId=start.data.task_run_id;
  assert.match(runId,/^[a-f0-9-]{36}$/);
  assert.equal(start.data.task_id,selected.id);
  assert.equal(start.data.state,'running');
  const getRun=async()=> (await reader.call('get_task_run',{id:runId})).data;
  const waiting=await until(getRun,item=>item?.run?.state==='waiting'||item?.run?.state==='failed');
  report.waiting=projection(waiting.run);
  assert.equal(waiting.run.state,'waiting');
  assert.ok(waiting.run.pending_question,'Task returned no pending business question');
  assert.equal(waiting.run.started_by,member.id);
  assert.equal(waiting.cockpit_path,start.data.cockpit_path);

  stage='open real Cockpit handoff and answer the business question';
  const attention=await until(async()=> (await reader.call('get_attention',{})).data?.items
    ?.find(item=>item.subject?.id===waiting.run.conversation_id),Boolean,10);
  report.attention={reason:attention.reason,subject:attention.subject,actions:attention.actions};
  assert.equal(attention.reason,'awaiting_answer');
  const answerAction=attention.actions.find(action=>action.verb==='answer');
  assert.ok(answerAction?.href);
  assert.equal(new URL(answerAction.href,base).pathname,waiting.cockpit_path);
  await page.goto(new URL(answerAction.href,base).href);
  const answer=page.getByRole('link',{name:'Answer',exact:true}).or(page.getByRole('button',{name:'Answer',exact:true})).first();
  await answer.waitFor();
  await shot('waiting-task');
  const [popup]=await Promise.all([page.waitForEvent('popup',{timeout:2500}).catch(()=>null),answer.click()]);
  const taskPage=page;
  page=popup??page;
  const north=page.getByRole('radio',{name:'North workbook',exact:true});
  await north.click();
  await shot('business-question');
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
    /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),
    page.getByRole('button',{name:'Send selection',exact:true}).click()]);
  report.answer={http:response.status(),choice:response.request().postDataJSON()?.output?.value};
  assert.deepEqual(report.answer,{http:200,choice:'north'});
  const ready=await until(getRun,item=>['result_ready','failed','aborted'].includes(item?.run?.state),45);
  report.ready=projection(ready.run);
  assert.equal(ready.run.state,'result_ready');
  const transcript=await request('/v1/conversations/'+ready.run.conversation_id,browserKey);
  report.artifact=transcript.messages.flatMap(message=>message.role==='assistant'?message.parts:[])
    .find(part=>part.type==='text'&&part.text.includes('QA_ROUTE=NORTH'))?.text;
  assert.match(report.artifact??'',/QA_ROUTE=NORTH; 2\+3=5/);
  page=taskPage;
  await page.goto(new URL(ready.cockpit_path,base).href);
  await page.getByTestId('task-review-section-results').getByText(/QA_ROUTE=NORTH/).first().waitFor();
  await shot('result-before-confirmation');
  await page.getByRole('button',{name:'Looks good',exact:true}).click();
  report.confirmed=projection((await until(getRun,item=>item?.run?.state==='completed')).run);
  assert.equal(report.confirmed.completedBy,member.id);
  report.after=await Promise.all(taskIds.map(readRuns));
  assert.deepEqual(report.after,[1,0]);
  assert.equal((await reader.call('get_task',{id:taskIds[1]})).data.task.latest_run,null);
  await shot('result-confirmed');
  report.status='passed';
}catch(error){
  report.status='incomplete';
  report.diagnostic={stage,summary:String(error.message).replace(/https?:\/\/\S+/g,'[url]').split('\n')[0],
    location:error.stack?.match(/(?:journey|client)\.mjs:\d+:\d+/)?.[0]};
  if(page)await shot('incomplete').catch(()=>{});
  process.exitCode=1;
}finally{
  await browser?.close();
  if(provider&&provider.exitCode===null){provider.kill();await new Promise(resolve=>provider.once('exit',resolve));}
  if(existsSync('evidence/provider.json'))report.modelJournal=JSON.parse(readFileSync('evidence/provider.json','utf8'));
  writeFileSync(out+'/observations.json',JSON.stringify(report,null,2)+'\n');
}
