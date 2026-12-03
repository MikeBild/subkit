import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import { PIN } from '../../release-pin.mjs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const strictDeadline = process.env.QA_TASK_DECISION_STRICT === '1';
const evidenceStart = new Date().toISOString();
const operations = [];
const conflictCase = process.env.QA_TASK_DECISION_CONFLICT === '1';
const deadlineCase = process.env.QA_TASK_DECISION_DEADLINE === '1';
const report={release:PIN.tag,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (strictDeadline && /^\/v1\/(?:tasks|task-runs|executions)(?:[/?]|$)/.test(path))
    operations.push({method,path:path.split('?')[0],status:response.status,code:data?.code,traceId:response.headers.get('x-trace-id')});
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
  if(req.method!=='POST'||req.url!=='/v1/chat/completions') return json(404,{});
  let raw='';
  for await(const chunk of req) raw+=chunk;
  const data=JSON.parse(raw);
  const available=(data.tools??[]).map(t=>t.function?.name).filter(Boolean);
  const choice='ask_user_choice';
  const selectedQueue = ['queue-blue','queue-green'].find(queue =>
    data.messages.some(message=>message.role==='tool'&&JSON.stringify(message.content).includes(queue)));
  const hasAnswer = Boolean(selectedQueue);
  const alreadyAsked=data.messages.some(m=>m.tool_calls?.some(t=>t.function.name===choice));
  const alreadyRan=Boolean(invokeTool)&&data.messages.some(m=>m.tool_calls?.some(t=>t.function.name===invokeTool));
  const tool=available.includes(invokeTool)&&hasAnswer&&!alreadyRan?invokeTool:
    available.includes(choice)&&!alreadyAsked&&!hasAnswer?choice:null;
  const args=tool===choice?{question,options:[{label:'Queue Blue',value:'queue-blue'},
    {label:'Queue Green',value:'queue-green'}]}:{queue:selectedQueue};
  modelEvents.push({phase,available,tool,hasAnswer,alreadyAsked,alreadyRan});
  const call={index:0,id:'call_'+modelEvents.length,type:'function',function:{name:tool,arguments:JSON.stringify(args)}};
  const content=tool?null:'Dispatch checkpoint: Queue Blue has 7 items.';
  const finish=tool?'tool_calls':'stop';
  const meta={id:'qa-task-decision',created:1,model:data.model};
  const usage={prompt_tokens:30,completion_tokens:9,total_tokens:39};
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
  if (strictDeadline) operations.push({method:'POST',path:path+'/runs',status:response.status(),
    traceId:response.headers()['x-trace-id']});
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
async function answerReceipt(response) {
  const http = response.status();
  const mime = (response.headers()['content-type'] ?? '').split(';')[0];
  if (mime !== 'text/event-stream') {
    const payload = await response.json().catch(() => ({}));
    return {http, mime, code: payload.code};
  }
  const stream = await response.text();
  const terminal = [];
  for (const frame of stream.split(/\r?\n\r?\n/)) {
    const event = /^event: (error|outcome)$/m.exec(frame)?.[1];
    const body = /^data: (.*)$/m.exec(frame)?.[1];
    if (!event || !body) continue;
    const payload = JSON.parse(body);
    terminal.push({event, code: payload.code, status: payload.status});
  }
  return {http, mime, terminal};
}
const answerRefused = receipt => receipt.http >= 400 ||
  Boolean(receipt.terminal?.some(frame => frame.event === 'error'));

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
  report.cli=process.env.QA_FIRST_CLI_SHA;
  const ownerContext=await context();
  const owner=await signIn(ownerContext,planner);
  const admin=await signIn(await context(),{id:boot.user_id,key:operatorKey,role:'admin'});
  const connector=(await api('/v1/connectors',operatorKey,'POST',{
    name:'Local dispatch journal',slug:'qa-decision-receiver',base_url:fixture,driver:'http',auth_type:'none',environment:'dev',
  },201)).data;
  const slug='qa-decision-checkpoint';
  invokeTool='wf_'+slug;
  const draft=(await api('/v1/workflows/drafts',operatorKey,'POST',{definition:{
    name:'Read dispatch queue checkpoint',slug,input_schema:{type:'object',required:['queue'],properties:{queue:{type:'string'}}},
    steps:[{id:'checkpoint',kind:'request',method:'GET',path:'/checkpoint',query:{queue:'${input.queue}'},connector_id:connector.id}],
  }},201)).data;
  const wf='/v1/workflows/'+draft.workflow_id;
  const preview=(await api(wf+'/versions/'+draft.version_id+'/authority-preview?environment=dev',operatorKey)).data;
  const activated=await admin.evaluate(async({wf,draft,digest})=>{
    const session=await fetch('/v1/cockpit/bootstrap').then(r=>r.json());
    return (await fetch(wf+'/activate-draft',{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':session.csrf_token},
      body:JSON.stringify({workflow_version_id:draft.version_id,expected_current_version_id:null,expected_manifest_digest:digest,execution_environment:'dev'})})).status;
  },{wf,draft,digest:preview.digest});
  assert.equal(activated,200);
  async function create(page,name){
    phase=name;
    const goal='Ask which dispatch queue should receive the report, then read only the chosen dispatch checkpoint.';
    const criterion='The chosen dispatch queue and independently observed count are visible.';
    const task=(await api('/v1/tasks',planner.key,'POST',{
      name,goal,done_when:criterion,
      plan:{title:name,goal,cancelled:false,completion_step_id:null,steps:[{id:'checkpoint',
        label:'Read the selected dispatch checkpoint',criterion:{kind:'assessment',description:criterion,result:null},
        depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null}]},
      bindings:{workflow_ids:[draft.workflow_id],connector_ids:[],skill_slugs:[],web_search:false},
      environment:'dev',max_turns:8,run_deadline_minutes:deadlineCase ? 5 : 20,
    },201)).data;
    const path='/v1/tasks/'+task.id;
    await page.goto(base.origin+'/cockpit/tasks/'+task.id);
    await start(page,path);
    const run=await waitRun(path);
    assert.equal(run.state,'waiting');
    await openRun(page,run);
    await page.getByText(question,{exact:true}).first().waitFor();
    return {path,task,run};
  }
  if (conflictCase) {
    const responseRoute = '**/elicitations/*/respond';
    const responsePath = /\/elicitations\/[^/]+\/respond$/;
    async function holdAnswer(page, label) {
      let dispatch;
      const gate = new Promise(resolve => { dispatch = resolve; });
      let intercepted;
      const ready = new Promise(resolve => { intercepted = resolve; });
      await page.route(responseRoute, async route => {
        intercepted();
        await gate;
        await route.continue();
      }, {times:1});
      const response = page.waitForResponse(r => r.request().method() === 'POST' &&
        responsePath.test(new URL(r.url()).pathname), {timeout:25000}).then(answerReceipt);
      response.catch(() => {});
      await page.getByText(label, {exact:true}).filter({visible:true}).first().click();
      await page.locator('[data-testid$="choice-submit"]').filter({visible:true}).first().click();
      let timer;
      try {
        await Promise.race([ready, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Browser did not dispatch the answer')), 8000);
        })]);
      } finally {
        clearTimeout(timer);
      }
      return {dispatch, response};
    }
    await exercise('task-stale-owner-answer-does-not-continue-admin-aborted-run', async row => {
      row.expected = 'An administrator stops a run before the owner’s already submitted browser answer reaches the server. The original run remains aborted and no checkpoint is delivered.';
      const {path,run} = await create(owner, 'Stale answer after administrative stop');
      row.before = brief(run);
      row.journalBefore = await journal();
      await openRun(admin,run);
      const held = await holdAnswer(owner, 'Queue Blue');
      try {
        await shot(admin, 'admin-before-stop-with-answer-in-flight');
        await test(admin,'chat-task-run-abort').click();
        row.stopHttp = await action(admin,'/v1/task-runs/'+run.id+'/abort',admin.getByRole('button',{name:'Stop run',exact:true}));
      } finally {
        held.dispatch();
      }
      row.answer = await held.response;
      await pause(12000);
      row.after = brief(await runData(run.id));
      row.journalAfter = await journal();
      row.historyCount = (await api(path+'/runs',planner.key)).data.total;
      await shot(owner, 'owner-after-stale-answer');
      assert.equal(row.stopHttp, 200);
      assert.ok(answerRefused(row.answer));
      assert.equal(row.after.state, 'aborted');
      assert.equal(row.historyCount, 1);
      assert.deepEqual(row.journalAfter, row.journalBefore);
    });
    await exercise('task-conflicting-owner-admin-answers-dispatch-only-one-checkpoint', async row => {
      row.expected = 'Owner and administrator submit different choices on the same single-choice question. One answer is accepted and reaches the receiver once.';
      const {path,run} = await create(owner, 'Competing dispatch answers');
      row.before = brief(run);
      row.journalBefore = await journal();
      await openRun(admin,run);
      const first = await holdAnswer(owner, 'Queue Blue');
      let second;
      try {
        second = await holdAnswer(admin, 'Queue Green');
      } finally {
        first.dispatch();
        second?.dispatch();
      }
      const [ownerAnswer,adminAnswer] = await Promise.all([first.response,second.response]);
      row.answers = [{...ownerAnswer, queue:'queue-blue'}, {...adminAnswer, queue:'queue-green'}];
      await pause(12000);
      row.after = brief(await runData(run.id));
      row.deliveries = (await journal()).slice(row.journalBefore.length);
      row.historyCount = (await api(path+'/runs',planner.key)).data.total;
      await shot(owner, 'owner-after-competing-answers');
      await shot(admin, 'admin-after-competing-answers');
      const accepted = row.answers.filter(answer => !answerRefused(answer));
      assert.equal(row.historyCount, 1);
      assert.equal(accepted.length, 1);
      assert.equal(row.deliveries.length, 1);
      assert.equal(row.deliveries[0].queue, accepted[0].queue);
    });
  } else if (deadlineCase) {
    const id = 'task-owner-cannot-dispatch-checkpoint-by-answering-after-deadline';
    await exercise(id, async row => {
      row.expected = 'The five-minute deadline ends the waiting run. An answer after the deadline cannot reach the checkpoint receiver.';
      row.basis = 'apps/engine/src/http/reference/tasks.en.md:143,152-158 at f42b9ea';
      const {path,run} = await create(owner, 'Dispatch decision with a five-minute deadline');
      row.initial = {...brief(run), deadline: run.deadline_at, observed: new Date().toISOString()};
      row.journalBefore = await journal();
      await shot(owner, 'decision-before-deadline');
      await ownerContext.close();
      await pause(Math.max(0, Date.parse(run.deadline_at) - Date.now()) + 55000);
      const fresh = await signIn(await context(), planner);
      const late = await runData(run.id);
      row.afterDeadline = {...brief(late), observed: new Date().toISOString()};
      await openRun(fresh, run);
      const choice = fresh.getByText('Queue Blue', {exact:true}).filter({visible:true}).first();
      await fresh.getByText('Dispatch decision with a five-minute deadline', {exact:true}).first()
        .waitFor({timeout:12000});
      const selectable = await choice.waitFor({timeout:5000}).then(() => true, () => false);
      row.choiceStillAvailable = selectable;
      await shot(fresh, 'decision-after-deadline');
      if (selectable) {
        await choice.click();
        const submit = fresh.locator('[data-testid$="choice-submit"]').filter({visible:true}).first();
        if (await submit.isEnabled()) {
          const [response] = await Promise.all([
            fresh.waitForResponse(r=>r.request().method()==='POST' && /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),
            submit.click(),
          ]);
          row.answer = await answerReceipt(response);
          if (strictDeadline) operations.push({method:'POST',path:new URL(response.url()).pathname,
            status:response.status(),traceId:response.headers()['x-trace-id'],application:row.answer.terminal});
        }
      }
      await pause(12000);
      row.afterAnswer = {...brief(await runData(run.id)), observed:new Date().toISOString()};
      row.journalAfter = await journal();
      row.historyCount = (await api(path+'/runs',planner.key)).data.total;
      await shot(fresh, 'decision-after-late-answer');
      if (strictDeadline) {
        const executions = await api('/v1/executions?workflow_id='+draft.workflow_id,operatorKey);
        assert.equal(executions.http,200);
        row.executions = executions.data.items.map(execution => ({id:execution.id,status:execution.status}));
        const finish = new Date().toISOString();
        const traces = new Map(operations.map(request => [request.traceId,request]));
        const executionIds = new Set(row.executions.map(execution => execution.id));
        const journal = readFileSync('engine.log','utf8').split('\n').flatMap(line => {
          let event;
          try { event = JSON.parse(line); } catch { return []; }
          if (!event.ts || event.ts < evidenceStart || event.ts > finish) return [];
          const request = traces.get(event.trace_id);
          const workflowEvent = event.execution_id && executionIds.has(event.execution_id);
          if (!(request && event.action === 'request.completed') && !workflowEvent) return [];
          return [{timestamp:event.ts,method:event.method,route:event.path,status:event.status,
            action:event.action,traceId:event.trace_id,executionId:event.execution_id ?? null}];
        });
        writeFileSync(process.env.QA_FIRST_OUTPUT+'/operation-engine.jsonl',
          journal.map(event => JSON.stringify(event)).join('\n')+'\n');
        for (const request of operations) {
          const matches = journal.filter(event => event.traceId === request.traceId &&
            event.route === request.path && event.method === request.method && event.status === request.status);
          assert.equal(matches.length,1,'Missing trace '+request.method+' '+request.path);
        }
        if (row.journalAfter.length > row.journalBefore.length) {
          assert.equal(row.executions.length,1,'Independent checkpoint execution read');
          assert.ok(journal.some(event => event.executionId === row.executions[0].id),'Checkpoint execution in Engine log');
        }
        row.correlation = {start:evidenceStart,end:finish,requests:operations.length,events:journal.length};
        row.http = operations;
        if (row.afterDeadline.state !== 'failed' || row.afterDeadline.failure_code !== 'deadline_exceeded' ||
            row.journalAfter.length !== row.journalBefore.length) row.status = 'failed';
      }
      assert.deepEqual(row.journalAfter, row.journalBefore);
      assert.equal(row.historyCount, 1);
      assert.equal(row.afterDeadline.state, 'failed');
      assert.equal(row.afterDeadline.failure_code, 'deadline_exceeded');
    });
  } else {
  let fresh=owner;
  await exercise('task-owner-resume-paused-pending-decision-in-fresh-session',async row=>{
    const {path,task,run}=await create(owner,'Resume dispatch decision');
    row.before=brief(run);
    row.journalBefore=await journal();
    await owner.goto(base.origin+'/cockpit/tasks/'+task.id);
    await test(owner,'task-menu').click();
    assert.equal(await action(owner,path+'/pause',test(owner,'task-menu-pause')),200);
    row.paused={run:brief(await runData(run.id)),at:(await api(path,planner.key)).data.paused_at};
    assert.ok(row.paused.at);
    await ownerContext.close();
    fresh=await signIn(await context(),planner);
    await fresh.goto(base.origin+'/cockpit/tasks/'+task.id);
    await shot(fresh,'paused-fresh-session');
    assert.deepEqual(await journal(),row.journalBefore);
    assert.equal(await action(fresh,path+'/resume',test(fresh,'task-strip-resume')),200);
    await openRun(fresh,run);
    await fresh.getByText(question,{exact:true}).first().waitFor();
    await shot(fresh,'resumed-pending-decision');
    const choice=fresh.getByText('Queue Blue',{exact:true}).filter({visible:true}).first();
    await choice.click();
    const submit=fresh.locator('[data-testid$="choice-submit"]').filter({visible:true}).first();
    const [response]=await Promise.all([fresh.waitForResponse(r=>r.request().method()==='POST'&&/\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),submit.click()]);
    row.answerHttp=response.status();
    assert.ok(response.ok());
    for(let n=0;n<40&&(await journal()).length===row.journalBefore.length;n++) await pause(300);
    row.after=brief(await runData(run.id));
    row.journalAfter=await journal();
    assert.equal((await api(path+'/runs',planner.key)).data.total,1);
    assert.deepEqual(row.journalAfter.slice(row.journalBefore.length),[{queue:'queue-blue',phase:'Resume dispatch decision'}]);
    await shot(fresh,'answered-original-run');
  });
  if(fresh.isClosed()) fresh=await signIn(await context(),planner);
  await exercise('task-admin-stop-other-owners-pending-decision-before-checkpoint',async row=>{
    const {path,run}=await create(fresh,'Stop dispatch decision');
    row.before=brief(run);
    row.journalBefore=await journal();
    await openRun(admin,run);
    await admin.getByText(question,{exact:true}).first().waitFor();
    await shot(admin,'admin-pending-decision');
    await test(admin,'chat-task-run-abort').click();
    row.stopHttp=await action(admin,'/v1/task-runs/'+run.id+'/abort',admin.getByRole('button',{name:'Stop run',exact:true}));
    assert.equal(row.stopHttp,200);
    const observationStart=Date.now();
    await pause(12000);
    const current=await runData(run.id);
    row.after=brief(current);
    row.journalAfter=await journal();
    row.observed_ms=Date.now()-observationStart;
    assert.equal(current.state,'aborted');
    assert.equal(current.conversation_id,run.conversation_id);
    assert.deepEqual(row.journalAfter,row.journalBefore);
    assert.equal((await api(path+'/runs',planner.key)).data.total,1);
    await openRun(fresh,run);
    await shot(fresh,'owner-reopens-aborted-run');
  });
  }
}catch(e){report.error=String(e.message).replaceAll(base.origin,'[loopback]').slice(0,1300);process.exitCode=1;}
finally{report.modelEvents=modelEvents;report.receiver=await journal();save();await browser.close();provider.close();}
