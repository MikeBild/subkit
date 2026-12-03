import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import { PIN } from '../../release-pin.mjs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={release:PIN.tag,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: process.env.QA_FIRST_BOOTSTRAP, admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'mock', llm_api_key: 'mock',
})).data;
async function account(name, role) {
  const user = (await api('/v1/identity/users', boot.api_key, 'POST', {
    email: name + '@example.test', display_name: name, role, invite: {},
  }, 201)).data;
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const key = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user.id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).data.plaintext_key;
  return {id: user.id, key, role};
}
const receiver=[];
const modelEvents=[];
const question='Which dispatch queue should receive the report?';
let phase='decision';
let invokeTool;
const provider=createServer(async (req,res)=>{
  const json=(status,value)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(value));
  if(req.method==='GET'&&req.url==='/journal') return json(200,receiver);
  if(req.method==='GET'&&req.url?.startsWith('/checkpoint?')){
    const queue=new URL(req.url,'http://127.0.0.1').searchParams.get('queue');
    receiver.push({queue,phase});
    return json(200,{queue,count:7});
  }
  if(req.method!=='POST'||!['/v1/chat/completions','/v1/responses'].includes(req.url)) return json(404,{});
  let raw='';
  for await(const chunk of req) raw+=chunk;
  const data=JSON.parse(raw);
  if(req.url==='/v1/responses'){
    assert.equal(data.input,'QA-BUDGET-WORKFLOW');
    const usage={input_tokens:15000,output_tokens:5000,total_tokens:20000};
    receiver.push({route:req.url,usage});
    return json(200,{id:'synthetic-workflow-budget',object:'response',model:'gpt-4.1-mini',status:'completed',
      output:[{id:'msg-synthetic',type:'message',role:'assistant',status:'completed',
        content:[{type:'output_text',text:'Synthetic workflow budget result',annotations:[]}]}],usage});
  }
  const available=(data.tools??[]).map(t=>t.function?.name).filter(Boolean);
  const choice='ask_user_choice';
  const hasAnswer=data.messages.some(message=>message.role==='tool'&&JSON.stringify(message.content).includes('queue-blue'));
  const alreadyAsked=data.messages.some(m=>m.tool_calls?.some(t=>t.function.name===choice));
  const alreadyRan=Boolean(invokeTool)&&data.messages.some(m=>m.tool_calls?.some(t=>t.function.name===invokeTool));
  const tool=available.includes(invokeTool)&&hasAnswer&&!alreadyRan?invokeTool:
    available.includes(choice)&&!alreadyAsked&&!hasAnswer?choice:null;
  const args=tool===choice?{question,options:[{label:'Queue Blue',value:'queue-blue'},
    {label:'Queue Green',value:'queue-green'}]}:{queue:'queue-blue'};
  modelEvents.push({phase,available,tool,hasAnswer,alreadyAsked,alreadyRan});
  const call={index:0,id:'call_'+modelEvents.length,type:'function',function:{name:tool,arguments:JSON.stringify(args)}};
  const content=tool?null:'Dispatch checkpoint: Queue Blue has 7 items.';
  const finish=tool?'tool_calls':'stop';
  const meta={id:'qa-task-decision',created:1,model:data.model};
  const usage=data.stream?{prompt_tokens:10000,completion_tokens:5000,total_tokens:15000}:{prompt_tokens:0,completion_tokens:0,total_tokens:0};
  Object.assign(modelEvents.at(-1),{usage,stream:Boolean(data.stream)});
  if(!data.stream) return json(200,{...meta,usage,object:'chat.completion',
    choices:[{index:0,finish_reason:finish,message:{role:'assistant',content,...(tool&&{tool_calls:[call]})}}]});
  res.writeHead(200,{'content-type':'text/event-stream'});
  const frame=(choices,extra={})=>res.write('data: '+JSON.stringify({...meta,object:'chat.completion.chunk',choices,...extra})+'\n\n');
  frame([{index:0,delta:{role:'assistant',...(tool?{tool_calls:[call]}:{content})},finish_reason:null}]);
  frame([{index:0,delta:{},finish_reason:finish}]);
  frame([],{usage});
  res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
const fixture='http://127.0.0.1:'+provider.address().port;
const operatorKey = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
  owner_kind: 'user', owner_id: boot.user_id, name: 'Disposable provider operator',
}, 201)).data.plaintext_key;
const set = (path, value, query = '') => api('/v1/settings/' + path + query, operatorKey, 'PUT', {value});
await set('egress.mode','permissive');
await set('llm.providers.openai.base_url', fixture + '/v1');
await set('llm.providers.openai.api_key', 'synthetic-offline');
await set('llm.provider', 'openai');
const tenant = '?tenant=' + boot.tenant_id;
await set('llm.model', 'gpt-4.1-mini', tenant);
await set('llm.provider', 'openai', tenant);
await set('llm.api_key', 'synthetic-offline', tenant);
const { data: settings } = await api('/v1/settings', operatorKey);
for (let i = 0; i < 60; i++) {
  const log = readFileSync('engine.log', 'utf8');
  if (log.split('\n').some(line => {
    try { const row = JSON.parse(line); return row.action === 'revision.applied' && row.revision === settings.active_revision; }
    catch { return false; }
  })) break;
  assert.ok(i < 59, 'provider settings not active');
  await new Promise(resolve => setTimeout(resolve, 300));
}
const planner=await account('qa-round-operator','member');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
async function signIn(context, actor) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  async function login() {
    await page.goto(base.href);
    await test(page, 'auth-provider-api-key').click();
    const key = page.locator('input[name=api_key]').filter({visible:true}).first();
    await key.fill(actor.key);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method()==='POST' &&
        new URL(response.url()).pathname==='/v1/identity/login/start'),
      key.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let response = await login();
  if (response.status()===429) {
    const retryAfter = Number(response.headers()['retry-after']);
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
    assert.ok(seconds<=120,'login cooldown exceeds the bounded run budget');
    report.loginCooldowns ??= [];
    report.loginCooldowns.push({http:429,seconds});
    await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));
    response = await login();
  }
  assert.equal(response.status(),302,'browser login response');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = test(page,'setup-skip');
  const nav = test(page,'nav-tasks');
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  const session = await page.evaluate(async id => {
    const data = await (await fetch('/v1/cockpit/bootstrap')).json();
    return {match: data.principal?.id === id, permissions: (data.permissions ?? []).filter(p => /^task(?:_run)?:/.test(p)).sort()};
  }, actor.id);
  assert.equal(session.match, true, 'browser account must match provisioned actor');
  report.roles ??= {};
  report.roles[actor.role] = session.permissions;
  for (const permission of ['task:read','task:write','task:run','task_run:read','task_run:abort']) {
    assert.ok(session.permissions.includes(permission), actor.role+' lacks '+permission);
  }
  return page;
}
const save=()=>writeFileSync(process.env.QA_FIRST_OUTPUT + '/observations.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:process.env.QA_FIRST_OUTPUT + '/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true}),
]});
async function waitRun(path, different, timeout=50000) {
  const deadline=Date.now()+timeout;
  do {
    const {data}=await api(path+'/runs',planner.key);
    const current=data.items.find(row=>row.id!==different);
    if(current&&!['queued','running','sleeping'].includes(current.state))return current;
    await pause(750);
  } while(Date.now()<deadline);
  throw Error('No terminal or waiting task run within the observation window');
}
const brief=run=>({id:run.id,state:run.state,turns_used:run.turns_used,trigger:run.trigger,failure_code:run.failure_code,waiting_reason:run.waiting_reason});
async function start(page,path,control='task-start') {
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/runs'),
    test(page,control).click(),
  ]);
  assert.ok([200,201,202].includes(response.status()),'Start returned HTTP '+response.status());
  return response.status();
}
const context=()=>browser.newContext({locale:'en-US',viewport:{width:1440,height:960}});
const runData=async id=>(await api('/v1/task-runs/'+id,planner.key)).data;
const journal=async()=>fetch(fixture+'/journal').then(r=>r.json());
const action=async(page,path,control)=>{
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path),
    control.click(),
  ]);
  return response.status();
};
async function openRun(page,run){
  await page.goto(base.origin+'/cockpit/tasks/'+run.task_id);
  await page.getByRole('tab',{name:'Runs',exact:true}).click();
  await test(page,'task-runs').getByText(/by hand/i).first().click();
  await test(page,'task-run-open').click();
  await page.waitForURL(url=>url.pathname.endsWith('/'+run.conversation_id));
}
async function exercise(id,work){
  const row={id,status:'inconclusive'};
  outcomes.push(row);
  try{await work(row);row.status='passed';}
  catch(e){row.error=String(e.message).replaceAll(base.origin,'[loopback]').slice(0,1300);process.exitCode=1;}
  finally{report.modelEvents=modelEvents;report.receiver=await journal();save();}
}
try{
  report.engine=process.env.QA_FIRST_ENGINE_SHA;
  report.machine=process.env.QA_FIRST_MACHINE_SHA;
  const admin=await signIn(await context(),{id:boot.user_id,key:operatorKey,role:'admin'});
  const owner=await signIn(await context(),planner);
  const pricing={model:'gpt-4.1-mini',input_per_mtok:10,output_per_mtok:20,cache_read_per_mtok:2};
  await set('tokens.prices',[pricing],tenant);
  await api('/v1/workspace/spend-limit',operatorKey,'PUT',{limit_usd:50});
  await set('egress.provider_hosts_extra',['127.0.0.1']);
  const connector=(await api('/v1/connectors',operatorKey,'POST',{
    name:'Local model budget receiver',slug:'qa-budget-receiver',base_url:fixture,driver:'http',auth_type:'none',environment:'dev',
  },201)).data;
  const slug='qa-budget-model';
  invokeTool='wf_'+slug;
  const draft=(await api('/v1/workflows/drafts',operatorKey,'POST',{definition:{
    name:'Estimate dispatch cost',slug,input_schema:{type:'object',properties:{queue:{type:'string'}}},
    steps:[{kind:'transform',id:'payload',language:'javascript',
      expression:'return {model:"gpt-4.1-mini",input:"QA-BUDGET-WORKFLOW",max_output_tokens:64};'},
      {kind:'request',id:'estimate',method:'POST',connector_id:connector.id,path:'/v1/responses',
        side_effects:'write',body:'${scope.payload.data}',boundary:{variables:{},max_body_bytes:4096,max_calls:1}}],
  }},201)).data;
  const wf='/v1/workflows/'+draft.workflow_id;
  const preview=(await api(wf+'/versions/'+draft.version_id+'/authority-preview?environment=dev',operatorKey)).data;
  const grant=await admin.evaluate(async({wf,body})=>{
    const session=await fetch('/v1/cockpit/bootstrap').then(r=>r.json());
    const r=await fetch(wf+'/execution-authorities',{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  },{wf,body:{workflow_version_id:draft.version_id,activation:{expected_current_version_id:null},
    expected_manifest_digest:preview.digest,execution_environment:'dev',valid_from:preview.suggested_bounds.valid_from,
    valid_until:preview.suggested_bounds.valid_until,max_runs:4}});
  assert.equal(grant.status,201,grant.data.code);
  const startTime=new Date(Date.now()-3000).toISOString();
  const stats=async dim=>(await api('/v1/stats/llm?'+new URLSearchParams({
    from:startTime,to:new Date(Date.now()+3000).toISOString(),bucket:'minute',tz:'UTC',fill:'none',group_by:dim,
  }),operatorKey)).data;
  await exercise('usage-separate-human-directed-task-rounds-from-bound-workflow-model-cost',async row=>{
    const name='Dispatch model budgeting';
    const goal='Ask for the dispatch queue, then run the bound model estimate.';
    const done='Review the estimate.';
    const task=(await api('/v1/tasks',planner.key,'POST',{
      name,goal,done_when:done,
      plan:{title:name,goal,cancelled:false,completion_step_id:null,steps:[{id:'queue',label:'Select dispatch queue',
        criterion:{kind:'assessment',description:done,result:null},depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null}]},
      bindings:{workflow_ids:[draft.workflow_id],connector_ids:[],skill_slugs:[],web_search:false},
      environment:'dev',max_turns:8,run_deadline_minutes:20,
    },201)).data;
    row.task=task.id;
    const path='/v1/tasks/'+task.id;
    await owner.goto(base.origin+'/cockpit/tasks/'+task.id);
    await start(owner,path);
    const run=await waitRun(path);
    row.run={id:run.id,conversation:run.conversation_id,state:run.state};
    await openRun(owner,run);
    await owner.getByText(question,{exact:true}).first().waitFor();
    const before=modelEvents.length;
    await owner.getByText('Queue Blue',{exact:true}).filter({visible:true}).first().click();
    const submit=owner.locator('[data-testid$="choice-submit"]').filter({visible:true}).first();
    const [answer]=await Promise.all([owner.waitForResponse(r=>r.request().method()==='POST'&&/\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),submit.click()]);
    row.answer=answer.status();
    assert.ok(answer.ok());
    for(let n=0;n<40&&receiver.length===0;n++)await pause(400);
    row.afterAnswer=modelEvents.slice(before);
    row.workflowProvider=await journal();
    assert.equal(row.workflowProvider.length,1,'Bound workflow model receiver was called once');
    const settled=await waitRun(path);
    assert.equal(settled.id,run.id);
    row.settled=brief(settled);
    row.tasks=await stats('task');
    row.workflows=await stats('workflow');
    row.conversations=await stats('conversation');
    row.executions=(await api('/v1/executions?workflow_id='+draft.workflow_id,operatorKey)).data.items;
    const taskGroup=row.tasks.groups.find(group=>group.key.task===task.id);
    const workflowGroup=row.workflows.groups.find(group=>group.key.workflow===draft.workflow_id);
    const ownCalls=modelEvents.filter(e=>e.stream);
    assert.ok(row.afterAnswer.some(e=>e.hasAnswer&&e.stream));
    assert.equal(taskGroup.totals.calls,ownCalls.length);
    assert.equal(taskGroup.totals.tokens.prompt,ownCalls.length*10000);
    assert.equal(workflowGroup.totals.calls,1);
    assert.equal(workflowGroup.totals.tokens.prompt,15000);
    assert.equal(workflowGroup.totals.tokens.completion,5000);
    row.expectedCost={task:ownCalls.length*0.2,workflow:0.25};
    assert.ok(Math.abs(taskGroup.cost.amount-row.expectedCost.task)<1e-8);
    assert.equal(workflowGroup.cost.amount,row.expectedCost.workflow);
    row.month=(await api('/v1/workspace/spend-limit',operatorKey)).data;
    assert.ok(Math.abs(row.month.spent_usd-row.expectedCost.task-row.expectedCost.workflow)<1e-8);
    assert.equal(row.executions.length,1);
    assert.equal(row.executions[0].status,'succeeded');
    await admin.goto(base.origin+'/cockpit/usage');
    await test(admin,'usage-tab-breakdown').click();
    await test(admin,'usage-grouping-task').click();
    await test(admin,'usage-breakdown').getByText(name,{exact:true}).filter({visible:true}).first().waitFor();
    row.taskTable=await test(admin,'usage-breakdown').innerText();
    await shot(admin,'task-usage-breakdown');
    await test(admin,'usage-grouping-workflow').click();
    await test(admin,'usage-breakdown').getByText('Estimate dispatch cost',{exact:true}).filter({visible:true}).first().waitFor();
    row.workflowTable=await test(admin,'usage-breakdown').innerText();
    await shot(admin,'workflow-usage-breakdown');
  });
  await exercise('usage-keep-current-month-budget-independent-of-selected-report-window',async row=>{
    row.before=(await api('/v1/workspace/spend-limit',operatorKey)).data;
    await admin.goto(base.origin+'/cockpit');
    const card=test(admin,'operations-figure-budget');
    await card.waitFor();
    row.windows=[];
    for(const label of ['This month','Last week','24 h']){
      const [response]=await Promise.all([
        admin.waitForResponse(r=>new URL(r.url()).pathname==='/v1/stats/operating-figures'),
        admin.getByText(label,{exact:true}).first().click(),
      ]);
      const body=await response.json();
      await card.locator('..').getByText(new RegExp(label.replace(' ','\\s'))).first().waitFor({timeout:10000}).catch(()=>{});
      row.windows.push({label,body,text:await card.locator('..').innerText()});
      await shot(admin,'budget-'+label.toLowerCase().replaceAll(' ','-'));
    }
    row.after=(await api('/v1/workspace/spend-limit',operatorKey)).data;
    assert.deepEqual(row.after,row.before);
    assert.match(row.windows[1].text,/No AI calls in this window/i);
    assert.doesNotMatch(row.windows[0].text,/No AI calls in this window/i);
    const percents=row.windows.map(w=>w.text.match(/\d+% of the monthly AI budget/i)?.[0]);
    assert.ok(percents.every(Boolean));
    assert.equal(new Set(percents).size,1);
    assert.equal(percents[0],Math.floor(row.before.share*100)+'% of the monthly AI budget');
  });
}catch(e){report.error=String(e.message).replaceAll(base.origin,'[loopback]');process.exitCode=1;}
finally{report.modelEvents=modelEvents;report.receiver=await journal();save();await browser.close();provider.close();}
