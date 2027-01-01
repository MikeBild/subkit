import { createAgentFromChat, localAgentProvider } from '../lib/create-agent-from-chat.mjs';
import { openTaskControls } from '../lib/cockpit-screens.mjs';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const selected = new Set(process.argv.slice(2));
for (const goal of selected) assert.ok(['plan', 'cancel-edit', 'review', 'retry', 'rework', 'withdraw', 'held-permit', 'held-decline', 'continue-workflow','convert-exact-run','workspace-language-task', 'task-language-revision'].includes(goal));
const report = {release: process.env.QA_RELEASE_TAG, fixture: 'Scripted loopback OpenAI-compatible provider, provisioned synthetic accounts, no task state seeded', cases: outcomes};
async function api(path, key, method = 'GET', body, expected = 200, language) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(language && {'accept-language': language}), ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', ...localAgentProvider(process.env.QA_OPENAI_URL),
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
const planner = await account('qa-task-planner', [...selected].some(id=>id.startsWith('held-'))?'admin':'member');
const reviewer = await account('qa-task-reviewer', 'admin');
const unrelated = await account('qa-task-unrelated', 'member');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
const goalField = page => page.locator('#task-form-goal').filter({visible:true}).first();
const outputField = page => page.locator('#task-form-done-when').filter({visible:true}).first();
async function signIn(context, actor) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  async function login() {
    const provider = test(page, 'auth-provider-api-key');
    const key = page.locator('input[name=api_key]').filter({visible:true}).first();
    const limited = page.getByText('Too many attempts', {exact:true}).filter({visible:true}).first();
    const cooldown = async () => {
      const notice = await page.getByText(/Wait [0-9]+ seconds?, then reload the page/i).first().innerText();
      const seconds = Number(/[0-9]+/.exec(notice)?.[0]);
      assert.ok(seconds > 0 && seconds <= 120, 'browser login cooldown exceeds the bounded run budget');
      return {status:()=>429, headers:()=>({'retry-after': String(seconds)}), cooldownSurface:'browser'};
    };
    await page.goto(new URL('/v1/identity/login/start?redirect_to=/cockpit', base).href);
    await provider.or(limited).first().waitFor();
    if (await limited.isVisible()) return cooldown();
    await provider.click();
    await key.or(limited).first().waitFor();
    if (await limited.isVisible()) return cooldown();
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
    report.loginCooldowns.push({http:429,seconds,surface:response.cooldownSurface??'login-response'});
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
const goal = '1. Read synthetic lines A=2 and B=3. 2. Add them. 3. Return the labeled total.';
const output = 'The visible result contains QA_TOTAL=5 and the calculation 2+3.';
async function shot(page, name) {
  await page.screenshot({path:'evidence/' + name + '.png', mask: [
    page.locator('input,textarea,[contenteditable=true],[data-sensitive=true]'),
    page.getByText(/@example\.test|wf_live_/).filter({visible:true}),
  ]});
}
async function action(page, method, pattern, click) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === method && pattern.test(new URL(r.url()).pathname)),
    click(),
  ]);
  if ((response.headers()['content-type']??'').includes('text/event-stream')) {
    const frames=(await response.text()).split(/\r?\n/).filter(line=>line.startsWith('data:')).flatMap(line=>{
      try {return [JSON.parse(line.slice(5))];} catch {return [];}
    });
    const events=frames.map(frame=>{
      const result=frame.output??frame.result??frame.error??{};
      return {type:frame.type,tool:frame.tool,code:frame.error_code??frame.code??result.error_code??result.code,
        status:frame.status??result.status??result.data?.status,ok:result.ok,
        reason:result.reason??result.data?.reason,dispatched:result.data?.dispatched};
    });
    const output=response.request().postDataJSON()?.output??{};
    return {http:response.status(), data:null, events,
      answer:{confirmed:output.confirmed,decision:output.decision,choice:output.choice}};
  }
  return {http: response.status(), data: await response.json().catch(() => null)};
}
const submit = page => page.getByRole('dialog').locator('button[type=submit]').filter({visible:true}).first().click();
async function create(page, id, row, workflowName, taskGoal = goal, workflowId) {
  await test(page, 'nav-tasks').click();
  const legacy = test(page, 'tasks-new');
  const modern = test(page, 'agents-new');
  await legacy.or(modern).first().waitFor();
  const text = 'QA ' + id + ' | ' + taskGoal;
  if (await modern.isVisible()) {
    const name = 'QA agent ' + id;
    const request = { name, goal: text, done_when: output };
    if (workflowId) Object.assign(request, { workflow_ids: [workflowId], environment: 'dev' });
    const stored = await createAgentFromChat(page, request);
    row.create = { entry: 'chat', name: stored.name, taskId: stored.id };
    return { path: '/v1/tasks/' + stored.id, id: stored.id, text, name };
  }
  await legacy.click();
  await goalField(page).fill(text);
  await outputField(page).fill(output);
  if (workflowName) {
    await test(page,'task-form-workflows').getByRole('checkbox',{name:workflowName,exact:true}).check();
    await test(page,'task-form-more-toggle').click();
    await test(page,'task-form-environment').getByText('Test',{exact:true}).click();
  }
  const response = await action(page, 'POST', /^\/v1\/tasks$/, () => submit(page));
  row.create = {http:response.http, code:response.data?.code};
  assert.equal(response.http, 201);
  const taskId = response.data.id;
  assert.match(taskId, /^[a-f0-9-]{36}$/);
  return {path:'/v1/tasks/' + taskId, id:taskId, text};
}
async function openTask(page, task) {
  await test(page, 'nav-tasks').click();
  await page.getByText(task.name ?? task.text,{exact:true}).filter({visible:true}).first().click();
  await openTaskControls(page);
}
async function edit(page) {
  await test(page, 'task-menu').click();
  await test(page, 'task-menu-edit').click();
}
function taskState(data) {
  return Object.fromEntries(Object.entries(data).filter(([key]) =>
    ['name','goal','done_when','plan','schedule_cron','schedule_run_at','revision','lifecycle','schedule_kind','schedule','bindings','environment','kind','status'].includes(key)));
}
const readTask = async (task, actor) => taskState((await api(task.path, actor.key)).data);
async function runCase(id, fn) {
  if (selected.size ? !selected.has(id) : ['rework','withdraw','held-permit','held-decline','continue-workflow','convert-exact-run','task-language-revision'].includes(id)) return;
  const row = {id,status:'blocked'};
  outcomes.push(row);
  const contexts = [];
  async function fresh(actor) {
    const context = await browser.newContext({locale:'en-US', timezoneId:'UTC', viewport:{width:1440,height:960}});
    contexts.push(context);
    return signIn(context, actor);
  }
  try {
    await fn(row, fresh);
    row.status = 'passed';
  } catch (error) {
    row.error = String(error.message).split('\n').slice(0,5).join(' ').replace(/[a-f0-9-]{36}/g, '<id>').slice(0,260);
    const visible = contexts.flatMap(context => context.pages()).at(-1);
    if (id.startsWith('held-')) {
      row.locatorClue=String(error.message).split('Call log:')[1]?.trim().split('\n')[0].slice(0,180);
    }
    if (visible) {
      row.controls = (await visible.getByRole('button').allTextContents()).map(x=>x.trim()).filter(Boolean).slice(-25);
      await shot(visible,id+'-stopped').catch(()=>{});
    }
  } finally {
    for (const context of contexts) await context.close();
    writeFileSync('evidence/observations.json', JSON.stringify(report,null,2)+'\n');
    console.log(id,row.status,row.error??'');
  }
}
try {
  await runCase('plan', async (row, fresh) => {
    const task = await create(await fresh(planner),row.id,row);
    row.initial = await readTask(task,planner);
    assert.deepEqual(row.initial.bindings,{web_search:false,skill_slugs:[],workflow_ids:[],connector_ids:[]});
    assert.equal(row.initial.schedule_cron,null);
    assert.equal(row.initial.schedule_run_at,null);
    assert.equal(row.initial.goal,task.text);
    assert.equal(row.initial.done_when,output);
    assert.equal(row.initial.plan.steps.length,1,'manual form stores one assessment step');
    assert.equal(row.initial.plan.steps[0].criterion.description,output);
    const runs = await api(task.path+'/runs',planner.key);
    assert.equal(runs.data.total,0,'creating a task must not start a run');
    const page = await fresh(planner);
    await openTask(page,task);
    await edit(page);
    assert.equal(await outputField(page).inputValue(),output);
    const edited = output + ' Include the synthetic currency EUR.';
    await outputField(page).fill(edited);
    const result = await action(page,'PUT',/^\/v1\/tasks\/[^/]+$/,()=>submit(page));
    row.save = {http:result.http,code:result.data?.code};
    assert.equal(result.http,200);
    row.final = await readTask(task,planner);
    assert.equal(row.final.done_when,edited);
    assert.ok(row.final.revision > row.initial.revision);
    await shot(page,'plan-saved');
  });
  await runCase('cancel-edit', async (row, fresh) => {
    const task = await create(await fresh(planner),row.id,row);
    row.before = await readTask(task,planner);
    const page = await fresh(planner);
    await openTask(page,task);
    await edit(page);
    await outputField(page).fill('Unsaved cancellation sentinel');
    let writes = 0;
    page.on('request', request => {
      if (request.method()==='PUT' && new URL(request.url()).pathname===task.path) writes++;
    });
    await shot(page,'cancel-edit-before');
    await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    await outputField(page).waitFor({state:'hidden'});
    await page.reload();
    row.after = await readTask(task,planner);
    row.writes = writes;
    assert.deepEqual(row.after,row.before);
    assert.equal(writes,0);
    await edit(page);
    assert.equal(await outputField(page).inputValue(),output);
    await shot(page,'cancel-edit-reopened');
  });
  await runCase('review', async (row, fresh) => {
    const page = await fresh(planner);
    const task = await create(page,row.id,row);
    const reviewerPage = await fresh(reviewer);
    row.reviewerRead = (await api(task.path,reviewer.key,'GET',undefined,null)).http;
    assert.equal(row.reviewerRead,200);
    const denied = await api(task.path,unrelated.key,'GET',undefined,null);
    row.unrelatedMemberRead = {http:denied.http,code:denied.data?.code};
    assert.equal(denied.http,404);
    await openTask(page,task);
    const start = await action(page,'POST',/\/v1\/tasks\/[^/]+\/runs$/,()=>test(page,'task-start').click());
    row.start = {http:start.http,code:start.data?.code};
    assert.ok([200,201,202].includes(start.http));
    const deadline=Date.now()+45000;
    const states = [];
    let run;
    do {
      const {data} = await api(task.path+'/runs',planner.key);
      run = data.items?.[0] ?? data.runs?.[0];
      if (run) {
        const state = {status:run.state, waiting_reason:run.waiting_reason, failure_code:run.failure_code};
        if (JSON.stringify(states.at(-1)) !== JSON.stringify(state)) states.push(state);
      }
      if (await test(page,'task-review-section').isVisible() || ['failed','aborted','completed','result_ready'].includes(run?.state)) break;
      await new Promise(resolve=>setTimeout(resolve,800));
    } while (Date.now()<deadline);
    row.states = states;
    row.runFields = Object.keys(run ?? {});
    if (run?.id) {
      const runPath='/v1/task-runs/'+run.id;
      const {data} = await api(runPath,planner.key);
      const detail=data.run ?? data;
      row.detail = {state:detail.state, trigger:detail.trigger, waiting_reason:detail.waiting_reason, failure_code:detail.failure_code};
      assert.equal(detail.trigger,'manual');
      assert.equal(detail.state,'result_ready','Run did not reach result review under the offline provider');
      await test(page,'task-review-section').waitFor();
      const path = '/v1/conversations/' + detail.conversation_id;
      const conversation = (await api(path, reviewer.key)).data;
      row.output = (conversation.messages ?? []).filter(message => message.role==='assistant')
        .flatMap(message=>message.parts ?? []).filter(part=>part.type==='text').map(part=>part.text)
        .find(text=>text?.includes('QA_TOTAL=5')) ?? null;
      assert.match(row.output ?? '', /QA_TOTAL=5.*2\+3=5/);
      const bearer = await api(runPath+'/complete',reviewer.key,'POST',undefined,null);
      row.bearerCompletion = {http:bearer.http,code:bearer.data?.code};
      assert.equal(bearer.http,403);
      assert.equal(bearer.data?.code,'human_session_required');
      await openTask(reviewerPage,task);
      await test(reviewerPage,'task-review-section').waitFor();
      row.visibleOutput = await test(reviewerPage,'task-review-section-results').innerText();
      assert.match(row.visibleOutput,/QA_TOTAL=5/);
      await shot(reviewerPage,'review-before');
      const completed = await action(reviewerPage,'POST',/\/v1\/task-runs\/[^/]+\/complete$/,()=>reviewerPage.getByRole('button',{name:'Looks good',exact:true}).click());
      row.complete = {http:completed.http,code:completed.data?.code};
      assert.ok([200,202].includes(completed.http));
      const final = (await api(runPath,planner.key)).data;
      const finalRun=final.run??final;
      row.final = {status:finalRun.state,reviewerRecorded:finalRun.completed_by===reviewer.id};
      assert.equal(row.final.reviewerRecorded,true);
      assert.equal(finalRun.state,'completed');
      await reviewerPage.getByText('The last run is done.',{exact:true}).filter({visible:true}).first().waitFor();
      await shot(reviewerPage,'review-completed');
      await reviewerPage.getByRole('tab',{name:'History',exact:true}).click();
      await test(reviewerPage,'task-history-timeline').waitFor();
      row.visibleHistory = (await test(reviewerPage,'task-history-timeline').innerText()).split('\n').filter(Boolean);
      assert.ok(row.visibleHistory.some(line=>line.includes('Result confirmed')));
      const audit = (await api('/v1/audit-log?task_id='+task.id,reviewer.key)).data;
      row.audit = (audit.items ?? []).map(item=>item.action);
      assert.ok(row.audit.includes('task_run.completed'),'independent audit records completion');
      await shot(reviewerPage,'review-history');
    } else assert.fail('No task run in released HTTP readback');
  });
  await runCase('convert-exact-run', async (row, fresh) => {
    row.expected='A completed run handoff distinguishes the selected execution from another run of the same task.';
    const owner=await fresh(planner);
    const approver=await fresh(reviewer);
    const task=await create(owner,'conversion-same-task',row);
    row.runs=[];
    const runRead=async id=>{
      const {data}=await api('/v1/task-runs/'+id,planner.key);
      return data.run??data;
    };
    const resultRead=async id=>{
      const {data}=await api('/v1/conversations/'+id,planner.key);
      return data.messages.filter(m=>m.role==='assistant').flatMap(m=>m.parts??[])
        .filter(part=>part.type==='text').map(part=>part.text);
    };
    for(const label of ['NORTH','SOUTH']) {
      writeFileSync('conversion-variant','QA_BATCH_'+label);
      await openTask(owner,task);
      const start=await action(owner,'POST',/\/v1\/tasks\/[^/]+\/runs$/,()=>test(owner,'task-start').click());
      assert.equal(start.http,201);
      let run;
      for(let i=0;i<60;i++){
        run=await runRead(start.data.id);
        if(['result_ready','completed','failed','aborted'].includes(run.state)) break;
        await new Promise(resolve=>setTimeout(resolve,750));
      }
      // A confirmed result also completes the next run of an unchanged task.
      if(run.state==='completed') {
        assert.equal(run.result_basis_run_id,row.runs[0]?.id);
        row.runs.push({label,id:run.id,conversationId:run.conversation_id,state:run.state,basis:run.result_basis_run_id,
          readback:await resultRead(run.conversation_id)});
        continue;
      }
      assert.equal(run.state,'result_ready');
      await openTask(approver,task);
      await test(approver,'task-review-section-results').getByText(new RegExp('QA_BATCH_'+label)).first().waitFor();
      const complete=await action(approver,'POST',/\/v1\/task-runs\/[^/]+\/complete$/,
        ()=>approver.getByRole('button',{name:'Looks good',exact:true}).click());
      assert.equal(complete.http,200);
      const done=await runRead(run.id);
      assert.equal(done.state,'completed');
      assert.equal(done.completed_by,reviewer.id);
      row.runs.push({label,id:done.id,conversationId:done.conversation_id,state:done.state,
        readback:await resultRead(done.conversation_id)});
    }
    assert.ok(row.runs.every(r=>r.readback.some(x=>x.includes('QA_BATCH_'+r.label))));
    assert.notEqual(row.runs[0].id,row.runs[1].id);
    const originalTask=await readTask(task,planner);
    const workflowSnapshot=async()=> (await api('/v1/workflows',planner.key)).data;
    const before=await workflowSnapshot();
    row.handoff=[];
    const writes=[];
    owner.on('request',r=>{
      const path=new URL(r.url()).pathname;
      if (/^(POST|PUT|PATCH|DELETE)$/.test(r.method()) && /^\/v1\/(workflows|conversations|executions|task-runs)\b/.test(path))
        writes.push({method:r.method(),path:path.replace(/[a-f0-9-]{36}/g,'<id>')});
    });
    for(const index of [0,1]) {
      await openTask(owner,task);
      await owner.getByRole('tab',{name:'Runs',exact:true}).click();
      await test(owner,'task-runs-row-'+index).click();
      const sourceHref=await test(owner,'task-run-open').getAttribute('href');
      const match=row.runs.find(r=>new URL(sourceHref,base).pathname==='/cockpit/chat/'+r.conversationId);
      assert.ok(match,'Opened run link is not one of the two confirmed runs');
      const menu=test(owner,'task-run-menu');
      if(await menu.isVisible()) await menu.click();
      await shot(owner,'conversion-'+match.label+'-run');
      await test(owner,'task-run-continue').click();
      // The hand-off opens a new request or the conversation of the selected run.
      await owner.waitForURL(url=>['/cockpit/chat/new','/cockpit/chat/'+match.conversationId].includes(url.pathname));
      const composer=test(owner,'chat-composer-input');
      await composer.waitFor();
      row.handoff.push({label:match.label,prompt:await composer.inputValue(),
        sourceConversation:new URL(owner.url()).pathname==='/cockpit/chat/'+match.conversationId,
        route:new URL(owner.url()).pathname,queryKeys:[...new URL(owner.url()).searchParams.keys()]});
      await owner.screenshot({path:'evidence/conversion-'+match.label+'-prefill.png',
        mask:[owner.locator('input[name=api_key]'),owner.getByText(/@example\.test/).filter({visible:true})]});
    }
    assert.equal(new Set(row.handoff.map(r=>r.label)).size,2);
    row.noWorkflowChangeBeforeSend=JSON.stringify(await workflowSnapshot())===JSON.stringify(before);
    row.writesBeforeSend=[...writes];
    assert.equal(row.noWorkflowChangeBeforeSend,true);
    assert.deepEqual(row.writesBeforeSend,[]);
    const chosen=row.handoff.at(-1);
    if(chosen.sourceConversation) {
      assert.equal(chosen.prompt,'');
      // The scripted model repeats this marker; the run results keep their own.
      writeFileSync('conversion-variant','QA_HANDOFF_'+chosen.label);
      await test(owner,'chat-composer-input').fill('Build a workflow that carries out the same steps as this run.');
    }
    await test(owner,'chat-composer-submit').click();
    await owner.waitForURL(url=>/^\/cockpit\/chat\/[a-f0-9-]{36}$/.test(url.pathname));
    const chatId=new URL(owner.url()).pathname.split('/').at(-1);
    for(let i=0;i<45;i++) {
      const transcript=(await api('/v1/conversations/'+chatId,planner.key)).data;
      row.sentMessages=transcript.messages.filter(m=>m.role==='user').flatMap(m=>m.parts??[]).filter(p=>p.type==='text').map(p=>p.text);
      if(transcript.messages.some(m=>m.role==='assistant'&&m.parts?.some(p=>/before I draft|QA_HANDOFF_/.test(p.text??'')))) break;
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    row.writesAfterSend=[...writes];
    assert.equal(JSON.stringify(await workflowSnapshot()),JSON.stringify(before));
    assert.deepEqual(await readTask(task,planner),originalTask);
    for(const run of row.runs) {
      const reopened=await runRead(run.id);
      assert.equal(reopened.state,run.state);
      assert.equal(reopened.conversation_id,run.conversationId);
      // A request sent in the source conversation adds to it; the result itself stays.
      assert.deepEqual((await resultRead(run.conversationId)).slice(0,run.readback.length),run.readback);
    }
    row.sourceUnchanged=true;
    if(chosen.sourceConversation) {
      assert.equal(chatId,row.runs.find(run=>run.label===chosen.label).conversationId);
      const saved=await resultRead(chatId);
      assert.ok(saved.some(text=>text.includes('QA_BATCH_'+chosen.label)));
      assert.ok(row.runs.every(run=>run.label===chosen.label||!saved.some(text=>text.includes('QA_BATCH_'+run.label))));
    }
    const indistinguishable=row.handoff[0].route===row.handoff[1].route && row.handoff[0].prompt===row.handoff[1].prompt;
    if (indistinguishable) row.status='failed';
    assert.equal(indistinguishable,false,
      'Both completed runs of the same task handed off the same request and discarded the selected run');
  });
  await runCase('continue-workflow', async (row, fresh) => {
    row.expected = 'Each committed run opens editable workflow-building text in normal Chat without changing its task or result.';
    const owner = await fresh(planner);
    const operator = await fresh(reviewer);
    row.tasks = [];
    async function snapshot(task, runPath, conversationId) {
      const run = (await api(runPath, reviewer.key)).data;
      const detail = run.run ?? run;
      const transcript = (await api('/v1/conversations/' + conversationId, reviewer.key)).data;
      return {
        task: await readTask(task, reviewer),
        run: { id: detail.id, state: detail.state, completedBy: detail.completed_by,
          conversationId: detail.conversation_id },
        result: transcript.messages.filter(message => message.role === 'assistant')
          .flatMap(message => message.parts ?? []).filter(part => part.type === 'text').map(part => part.text),
      };
    }
    for (const label of ['north', 'south']) {
      const observed = { label };
      row.tasks.push(observed);
      observed.stage = 'create and start different saved task';
      const task = await create(owner, 'workflow-handoff-' + label, observed, undefined,
        'Follow the ' + label + ' dispatch checklist. ' + goal);
      observed.taskId = task.id;
      await openTask(owner, task);
      const start = await action(owner, 'POST', /\/v1\/tasks\/[^/]+\/runs$/, () => test(owner, 'task-start').click());
      assert.equal(start.http, 201);
      const runId = start.data.id;
      const runPath = '/v1/task-runs/' + runId;
      observed.runId = runId;
      observed.stage = 'commit actual result through normal review';
      let detail;
      for (let attempt = 0; attempt < 55; attempt++) {
        const run = (await api(runPath, planner.key)).data;
        detail = run.run ?? run;
        if (['result_ready', 'failed', 'aborted'].includes(detail.state)) break;
        await new Promise(resolve => setTimeout(resolve, 750));
      }
      observed.stateBeforeReview = detail.state;
      assert.equal(detail.state, 'result_ready');
      await openTask(operator, task);
      await test(operator, 'task-review-section-results').getByText(/QA_TOTAL=5/).first().waitFor();
      const completion = await action(operator, 'POST', /\/v1\/task-runs\/[^/]+\/complete$/,
        () => operator.getByRole('button', { name: 'Looks good', exact: true }).click());
      observed.completionHttp = completion.http;
      assert.ok([200, 202].includes(completion.http));
      await operator.getByText('The last run is done.', { exact: true }).filter({ visible: true }).first().waitFor();
      const before = await snapshot(task, runPath, detail.conversation_id);
      observed.before = before;
      assert.equal(before.run.id, runId);
      assert.equal(before.run.state, 'completed');
      assert.equal(before.run.completedBy, reviewer.id);
      assert.ok(before.result.some(text => text.includes('QA_TOTAL=5')));

      observed.stage = 'open completed Runs row and use workflow handoff';
      await operator.getByRole('tab', { name: 'Runs', exact: true }).click();
      const runRow = test(operator, 'task-runs-row-0');
      await runRow.click();
      const sheet = test(operator, 'task-run-sheet');
      await sheet.waitFor();
      assert.ok((await sheet.innerText()).includes(before.task.name));
      const sourceLink = await test(operator, 'task-run-open').getAttribute('href');
      assert.equal(new URL(sourceLink, base).pathname, '/cockpit/chat/' + detail.conversation_id);
      const menu = test(operator, 'task-run-menu');
      observed.handoffPresentation = await menu.isVisible() ? 'menu' : 'direct action';
      if (observed.handoffPresentation === 'menu') await menu.click();
      const handoff = test(operator, 'task-run-continue');
      await handoff.waitFor();
      await shot(operator, 'handoff-' + label + '-menu');
      await handoff.click();
      await operator.waitForURL(url => /^\/cockpit\/chat\/(new|[a-f0-9-]{36})$/.test(url.pathname));
      const composer = test(operator, 'chat-composer-input');
      await composer.waitFor();
      if (new URL(operator.url()).pathname !== '/cockpit/chat/new') {
        // Documented in tasks.en.md: the request to build the workflow is already written in the conversation.
        observed.prompt = await composer.inputValue();
        await shot(operator, 'handoff-' + label + '-opened');
        row.status = 'failed';
        row.actual = 'Continue as a workflow opened the conversation of the run with ' +
          (observed.prompt ? 'another text than the workflow request' : 'an empty message field') + ' instead of an editable workflow request';
        assert.fail(row.actual);
      }
      const taskTitle = 'Build a workflow from the task “' + before.task.name + '”';
      const major = Number(/^v(\d+)\./.exec(report.release)?.[1]);
      assert.ok(Number.isInteger(major), 'release must have a major version');
      let expected = taskTitle + ' that carries out the same steps as fixed steps.';
      if (major >= 13) {
        const createdAt = await operator.evaluate(iso => new Intl.DateTimeFormat('en-US', {
          timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short',
        }).format(new Date(iso)), detail.created_at);
        expected = taskTitle + '. Use its completed run ' + runId + ' from ' + createdAt +
          ' and carry out the same steps as fixed steps.';
      }
      observed.prompt = await composer.inputValue();
      assert.equal(observed.prompt, expected);
      const amended = expected + ' Keep the ' + label + ' checkpoint explicit.';
      await composer.fill(amended);
      observed.edited = await composer.inputValue();
      assert.equal(observed.edited, amended);
      // The captured source and editable prompt are synthetic. Login fields are absent.
      await operator.screenshot({ path: 'evidence/handoff-' + label + '-draft.png' });

      observed.stage = 'independently reopen source task and committed result';
      observed.after = await snapshot(task, runPath, detail.conversation_id);
      assert.deepEqual(observed.after, before);
      observed.stage = 'verified';
    }
    assert.notEqual(row.tasks[0].taskId, row.tasks[1].taskId);
    assert.notEqual(row.tasks[0].runId, row.tasks[1].runId);
    assert.notEqual(row.tasks[0].prompt, row.tasks[1].prompt);
  });
  await runCase('retry', async (row, fresh) => {
    const page = await fresh(planner);
    const task = await create(page,row.id,row);
    await openTask(page,task);
    const start = () => action(page,'POST',/\/v1\/tasks\/[^/]+\/runs$/,()=>test(page,'task-start').click());
    const first = await start();
    row.firstStart = first.http;
    assert.equal(first.http,201);
    await test(page,'task-menu').click();
    await test(page,'task-menu-stop').click();
    const stopped = await action(page,'POST',/\/v1\/task-runs\/[^/]+\/abort$/,()=>
      page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button',{name:'Stop run',exact:true}).click());
    row.stop = {http:stopped.http,code:stopped.data?.code};
    assert.equal(stopped.http,200);
    await shot(page,'retry-aborted');
    const prior = (await api('/v1/task-runs/'+first.data.id,planner.key)).data;
    assert.equal(prior.state,'aborted');
    await test(page,'task-start').waitFor();
    const next = await start();
    row.secondStart = next.http;
    assert.equal(next.http,201);
    const history = (await api(task.path+'/runs',planner.key)).data;
    row.history = history.items.map(item=>({state:item.state, trigger:item.trigger, attempt:item.id===first.data.id?1:2}));
    assert.equal(history.total,2);
    assert.notEqual(next.data.id,first.data.id);
    assert.equal(history.items.find(item=>item.id===first.data.id)?.state,'aborted');
    await page.getByRole('tab',{name:'Runs',exact:true}).click();
    await page.getByText(/aborted|stopped/i).filter({visible:true}).first().waitFor();
    await shot(page,'retry-history');
  });
  await runCase('rework', async (row, fresh) => {
    const ownerPage = await fresh(planner);
    const task = await create(ownerPage,row.id,row);
    row.taskId = task.id;
    await openTask(ownerPage,task);
    const started = await action(ownerPage,'POST',/\/v1\/tasks\/[^/]+\/runs$/,()=>test(ownerPage,'task-start').click());
    assert.equal(started.http,201);
    row.runId = started.data.id;
    const runPath = '/v1/task-runs/' + row.runId;
    const run = async () => (await api(runPath,planner.key)).data;
    const snippets = async conversationId => (await api('/v1/conversations/'+conversationId,reviewer.key)).data.messages
      .filter(message=>message.role==='assistant').flatMap(message=>message.parts??[])
      .filter(part=>part.type==='text').map(part=>part.text);
    await test(ownerPage,'task-review-section').waitFor({timeout:45000});
    const initial = await run();
    assert.equal(initial.state,'result_ready');
    row.original = (await snippets(initial.conversation_id)).find(text=>text.includes('QA_TOTAL=5'));
    assert.ok(row.original);
    const reviewerPage = await fresh(reviewer);
    await openTask(reviewerPage,task);
    await reviewerPage.getByRole('button',{name:'Needs more work',exact:true}).waitFor();
    await shot(reviewerPage,'rework-original');
    const bounced = await action(reviewerPage,'POST',/\/v1\/task-runs\/[^/]+\/reject$/,
      ()=>reviewerPage.getByRole('button',{name:'Needs more work',exact:true}).click());
    row.reject = {http:bounced.http,state:bounced.data?.state,id:bounced.data?.id};
    assert.equal(bounced.http,200);
    assert.equal(bounced.data.state,'running');
    assert.equal(bounced.data.id,row.runId);
    const deadline=Date.now()+60000;
    while (Date.now()<deadline) {
      const after = await run();
      const texts = await snippets(after.conversation_id);
      if (after.state==='result_ready' && texts.some(text=>text.includes('QA_REVISED_TOTAL=6'))) {
        row.revised = {id:after.id,state:after.state,conversationId:after.conversation_id,revision:after.last_playbook_revision,texts};
        break;
      }
      await new Promise(resolve=>setTimeout(resolve,600));
    }
    assert.ok(row.revised,'Revised output did not reach result review');
    assert.equal(row.revised.id,row.runId);
    assert.ok(row.revised.revision>initial.last_playbook_revision);
    assert.equal(row.revised.conversationId,initial.conversation_id);
    assert.ok(row.revised.texts.includes(row.original));
    const reopened = await fresh(reviewer);
    await openTask(reopened,task);
    await test(reopened,'task-review-section-results').getByText(/QA_REVISED_TOTAL=6/).waitFor();
    await shot(reopened,'rework-revised-reopened');
    const audit=(await api('/v1/audit-log?task_id='+task.id,reviewer.key)).data.items;
    row.audit=audit.map(item=>({action:item.action,actor_id:item.actor_id,at:item.created_at,
      run_id:item.metadata?.task_run_id,source:item.metadata?.access_type}));
    assert.ok(row.audit.some(item=>item.action==='task_run.resumed' && item.actor_id===reviewer.id &&
      item.run_id===row.runId && item.source==='browser_session'));
    assert.equal((await api(task.path+'/runs',planner.key)).data.total,1);
    const executions=(await api('/v1/executions',reviewer.key)).data;
    row.unintendedExecutions=executions.items.length;
    assert.equal(row.unintendedExecutions,0);
  });
  await runCase('withdraw', async (row, fresh) => {
    const ownerPage=await fresh(planner);
    const task=await create(ownerPage,row.id,row);
    row.taskId=task.id;
    await openTask(ownerPage,task);
    const started=await action(ownerPage,'POST',/\/v1\/tasks\/[^/]+\/runs$/,()=>test(ownerPage,'task-start').click());
    assert.equal(started.http,201);
    row.runId=started.data.id;
    assert.equal((await api('/v1/task-runs/'+row.runId,planner.key)).data.state,'running');
    await test(ownerPage,'task-menu').click();
    await test(ownerPage,'task-menu-delete').click();
    await shot(ownerPage,'withdraw-confirmation');
    const removed=await action(ownerPage,'DELETE',/^\/v1\/tasks\/[^/]+$/,()=>ownerPage.getByRole('alertdialog').or(ownerPage.getByRole('dialog')).getByRole('button',{name:'Delete',exact:true}).click());
    row.delete=removed.http;
    assert.equal(removed.http,200);
    const taskRead=(await api(task.path,reviewer.key)).data;
    const runs=(await api(task.path+'/runs',reviewer.key)).data;
    const retired=(await api('/v1/task-runs/'+row.runId,reviewer.key)).data;
    row.persisted={lifecycle:taskRead.lifecycle,state:retired.state,total:runs.total,same:retired.id===row.runId};
    assert.deepEqual(row.persisted,{lifecycle:'archived',state:'aborted',total:1,same:true});
    const reopened=await fresh(reviewer);
    await test(reopened,'nav-tasks').click();
    await reopened.getByText(task.text,{exact:true}).waitFor({state:'hidden'});
    await shot(reopened,'withdraw-reopened-list');
    const audit=(await api('/v1/audit-log?task_id='+task.id,reviewer.key)).data.items;
    row.audit=audit.map(item=>({action:item.action,actor_id:item.actor_id,at:item.created_at,run_id:item.metadata?.task_run_id}));
    assert.ok(audit.some(item=>item.action==='task.deleted' && item.actor_id===planner.id));
  });
  for (const decision of ['permit','decline']) await runCase('held-'+decision, async (row, fresh) => {
    const owner=await fresh(planner);
    const ref=decision==='permit'?'QA-ALLOW-74':'QA-DECLINE-74';
    const slug='qa-held-'+decision;
    const workflowName='QA task notice '+decision;
    const receiver=new URL(process.env.QA_OPENAI_URL);
    assert.equal(receiver.hostname,'127.0.0.1');
    const receipts=async()=>await (await fetch(new URL('/qa-receiver',receiver),{signal:AbortSignal.timeout(5000)})).json();
    row.stage='configure-isolated-loopback-egress';
    if (decision==='permit' || !selected.has('held-permit')) {
      await api('/v1/settings/egress.mode',boot.api_key,'PUT',{value:'permissive'});
    }
    for (let attempt=0; attempt<15; attempt++) {
      const mode=(await api('/v1/settings/egress.mode',boot.api_key)).data.value;
      row.fixtureEgress=mode;
      if (mode==='permissive') break;
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    assert.equal(row.fixtureEgress,'permissive');
    const before=await receipts();
    if (decision==='permit') {
      await api('/v1/connectors',reviewer.key,'POST',{
        name:'QA unbound environment selector',slug:'qa-unbound-environment',driver:'http',
        environment:'prod',auth_type:'none',base_url:receiver.origin,
      },201);
    }
    row.stage='provision-and-activate';
    const connector=(await api('/v1/connectors',reviewer.key,'POST',{
      name:workflowName,slug,driver:'http',environment:'dev',auth_type:'none',base_url:receiver.origin,
    },201)).data;
    const draft=(await api('/v1/workflows/drafts',reviewer.key,'POST',{definition:{
      name:workflowName,slug,steps:[{id:'notice',kind:'request',method:'POST',path:'/qa-receiver/notice',
        connector_id:connector.id,body:{reference:ref},boundary:{variables:{},max_body_bytes:4096,max_calls:1}}],input_schema:{type:'object'},
    }},201)).data;
    const workflow='/v1/workflows/'+draft.workflow_id;
    const preview=(await api(workflow+'/versions/'+draft.version_id+'/authority-preview?environment=dev',reviewer.key)).data;
    const reviewerPage=await fresh(reviewer);
    row.activation=await reviewerPage.evaluate(async ({path,payload})=>{
      const session=await (await fetch('/v1/cockpit/bootstrap')).json();
      const response=await fetch(path+'/activate-draft',{method:'POST',headers:{
        'content-type':'application/json','x-subkit-csrf':session.csrf_token,
      },body:JSON.stringify(payload)});
      const data=await response.json();
      return {http:response.status,authorized:data.execution_authorized,code:data.code};
    },{path:workflow,payload:{workflow_version_id:draft.version_id,expected_current_version_id:null,
      expected_manifest_digest:preview.digest,execution_environment:'dev'}});
    assert.deepEqual(row.activation,{http:200,authorized:false,code:undefined});
    row.stage='bind-workflow-in-task-form';
    const task=await create(owner,row.id,row,workflowName,goal,draft.workflow_id);
    row.task=await readTask(task,planner);
    assert.deepEqual(row.task.bindings.workflow_ids,[draft.workflow_id]);
    assert.equal(row.task.environment,'dev');
    await openTask(owner,task);
    const start=await action(owner,'POST',/\/v1\/tasks\/[^/]+\/runs$/,()=>test(owner,'task-start').click());
    assert.equal(start.http,201);
    const runPath='/v1/task-runs/'+start.data.id;
    const getRun=async()=> (await api(runPath,reviewer.key)).data;
    async function waitForRun(predicate) {
      const limit=Date.now()+35000;
      do {
        const state=await getRun();
        if (predicate(state)) return state;
        await new Promise(resolve=>setTimeout(resolve,400));
      } while (Date.now()<limit);
      return getRun();
    }
    row.stage='observe-held-task';
    const pending=await waitForRun(state=>state.state==='waiting'||['failed','aborted','result_ready'].includes(state.state));
    row.pending={id:pending.id,state:pending.state,reason:pending.waiting_reason,failure:pending.failure_code};
    row.receiverBeforeDecision=await receipts();
    assert.deepEqual(row.receiverBeforeDecision,before);
    const conversation=(await api('/v1/conversations/'+pending.conversation_id,reviewer.key)).data;
    row.runTools=(conversation.messages??[]).flatMap(message=>{
      if (message.role==='tool') return [{tool:message.tool,output:message.output}];
      return (message.parts??[]).filter(part=>String(part.type).includes('tool')).map(part=>({
        tool:part.toolName??part.type,output:part.output,
      }));
    }).map(call=>({tool:call.tool,code:call.output?.error_code??call.output?.code,
      reason:call.output?.reason,status:call.output?.status,denied:call.output?.denied}));
    const staged=(await api('/v1/executions?workflow_id='+draft.workflow_id,reviewer.key)).data;
    row.previewExecutions=await Promise.all(staged.items.map(async item=>{
      const steps=(await api('/v1/executions/'+item.id+'/steps',reviewer.key)).data.items;
      return {id:item.id,status:item.status,steps:steps.map(step=>({status:step.status,held:step.held,code:step.error?.code}))};
    }));
    assert.equal(pending.state,'waiting');
    assert.equal(pending.waiting_reason,'approval');
    await openTask(reviewerPage,task);
    row.stage='open-review-and-decide';
    // The task page carries the held step with its two answers.
    const decisionPage=reviewerPage;
    const button=decisionPage.getByRole('button',{name:decision==='permit'?/^(Allow once|Run once)$/:/^Decline$/}).filter({visible:true}).first();
    await button.waitFor();
    await shot(decisionPage,row.id+'-pending');
    const choice=await action(decisionPage,'POST',/\/cards\/[^/]+\/act$/,()=>button.click());
    row.decision={http:choice.http,code:choice.data?.code,choice:decision,
      responseFields:Object.keys(choice.data??{}),events:choice.events,answer:choice.answer};
    assert.equal(choice.http,200);
    row.stage='compare-decision-and-receiver';
    const final=await waitForRun(state=>!['waiting','running'].includes(state.state));
    row.final={id:final.id,state:final.state,reason:final.waiting_reason,failure:final.failure_code};
    if (decision==='permit') {
      const end=Date.now()+8000;
      while ((await receipts()).length===before.length && Date.now()<end) {
        await new Promise(resolve=>setTimeout(resolve,400));
      }
    }
    row.receiverAfter=await receipts();
    const wanted=decision==='permit'?[...before,{method:'POST',path:'/qa-receiver/notice',body:{reference:ref}}]:before;
    assert.equal(final.id,pending.id);
    assert.notEqual(final.waiting_reason,'approval');
    const audit=(await api('/v1/audit-log?task_id='+task.id,reviewer.key)).data.items;
    row.audit=audit.map(item=>({action:item.action,actor_id:item.actor_id,id:item.metadata?.task_run_id}));
    const execution=(await api('/v1/executions?workflow_id='+draft.workflow_id,reviewer.key)).data;
    row.execution=await Promise.all(execution.items.map(async item=>{
      const steps=(await api('/v1/executions/'+item.id+'/steps',reviewer.key)).data.items;
      return {id:item.id,status:item.status,source:item.trigger_source,steps:steps.map(step=>({
        key:step.step_key,status:step.status,held:step.held,code:step.error?.code,output:step.output_preview,
      }))};
    }));
    const postConversation=(await api('/v1/conversations/'+pending.conversation_id,reviewer.key)).data;
    row.decisionTools=(postConversation.messages??[]).flatMap(message=>(message.parts??[])
      .filter(part=>String(part.type).includes('tool')).map(part=>({
        type:part.type,tool:part.name??part.toolName,
        code:part.output?.error_code??part.output?.code??part.output?.error?.code,
        message:part.output?.message??part.output?.error?.message??part.output?.errorText,
        status:part.output?.status??part.output?.data?.status,ok:part.output?.ok,
      })));
    const workflowAudit=(await api('/v1/audit-log?workflow_id='+draft.workflow_id,reviewer.key)).data.items;
    row.workflowAudit=workflowAudit.map(item=>({action:item.action,result:item.result,reason:item.reason,
      code:item.metadata?.code??item.metadata?.reason_code}));
    const auditRecent=(await api('/v1/audit-log?limit=100',reviewer.key)).data.items;
    row.approvalAudit=auditRecent.filter(item=>/approv|policy_denied|write_held/i.test(item.action)).map(item=>({
      action:item.action, result:item.result,reason:item.reason,resource:item.resource_type,
      code:item.metadata?.error_code??item.metadata?.code??item.metadata?.cause,
    }));
    await shot(decisionPage,row.id+'-decided');
    if (decision==='permit') {
      const control=(await api('/v1/workflows/drafts',reviewer.key,'POST',{definition:{
        name:'QA driver control',slug:'qa-driver-control',input_schema:{type:'object'},
        steps:[{id:'notice',kind:'request',method:'POST',path:'/qa-receiver/notice',connector_id:connector.id,
          body:{reference:'QA-DRIVER-75'},boundary:{variables:{},max_body_bytes:4096,max_calls:1}}],
      }},201)).data;
      const controlPath='/v1/workflows/'+control.workflow_id;
      const review=(await api(controlPath+'/versions/'+control.version_id+'/authority-preview?environment=dev',reviewer.key)).data;
      const grant=await reviewerPage.evaluate(async ({path,payload})=>{
        const session=await (await fetch('/v1/cockpit/bootstrap')).json();
        const response=await fetch(path+'/execution-authorities',{method:'POST',headers:{
          'content-type':'application/json','x-subkit-csrf':session.csrf_token,
        },body:JSON.stringify(payload)});
        const data=await response.json();
        return {http:response.status,id:data.id??data.authority?.id,code:data.code};
      },{path:controlPath,payload:{workflow_version_id:control.version_id,expected_manifest_digest:review.digest,
        execution_environment:'dev',valid_from:review.suggested_bounds.valid_from,
        valid_until:review.suggested_bounds.valid_until,max_runs:1,activation:{expected_current_version_id:null}}});
      row.control={grant,before:await receipts()};
      if (grant.http===201) {
        const reply=await fetch(new URL('/v1/executions',base),{method:'POST',headers:{authorization:'Bearer '+reviewer.key,
          'content-type':'application/json','x-subkit-environment':'dev'},body:JSON.stringify({source:'saved',
          workflow_id:control.workflow_id,execution_authority_id:grant.id,input:{}})});
        const result=await reply.json();
        row.control.run={http:reply.status,id:result.execution_id,status:result.status,code:result.code};
        row.control.after=await receipts();
      }
    }
    if (decision==='permit' && row.decision.http===200 && row.decision.answer?.confirmed===true &&
        JSON.stringify(row.receiverAfter)===JSON.stringify(before) &&
        row.execution.some(item=>item.steps.some(step=>step.held===true)) &&
        row.control?.run?.status==='succeeded' && row.control.after?.length===row.control.before.length+1) {
      row.status='failed';
    }
    assert.deepEqual(row.receiverAfter,wanted);
  });
  await runCase('task-language-revision', async (row, fresh) => {
    row.expected = 'After an English task is saved in German, its new result is written in German. The old run and English result stay readable under their original IDs.';
    const page = await fresh(reviewer);
    const goal = 'QA WORKSPACE LANGUAGE TASK | Record the stock check in the saved task language.';
    const ownerDefinition = (name, criterion) => ({
      name, goal, done_when: criterion, environment: 'dev', max_turns: 4, run_deadline_minutes: 20,
      plan: {title: name, goal, cancelled: false, completion_step_id: null,
        steps: [{id: 'read-count', label: 'Read the synthetic count',
          criterion: {kind: 'assessment', description: criterion, result: null},
          depends_on: [], evidence_ids: [], note: null, progress: 'open', next_action: null}]},
      bindings: {workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false},
    });
    const initial = ownerDefinition('QA language en', 'Record the count for North Street.');
    const created = await api('/v1/tasks', planner.key, 'POST', initial, 201, 'en-US');
    const taskId = created.data.id;
    const path = '/v1/tasks/' + taskId;
    async function persisted(runId, marker) {
      const run = (await api('/v1/task-runs/' + runId, reviewer.key)).data;
      const conversation = (await api('/v1/conversations/' + run.conversation_id, reviewer.key)).data;
      const snippet = (conversation.messages ?? []).flatMap(message => message.parts ?? [])
        .filter(part => part.type === 'text').map(part => part.text)
        .find(value => value.includes(marker));
      return {id: run.id, task: run.task_id, revision: run.task_revision, state: run.state, marker: snippet ?? null};
    }
    async function runAndRead(marker) {
      const started = await api(path+'/runs', planner.key, 'POST', undefined, 201);
      const startedAt = Date.now();
      while (Date.now() - startedAt < 50000) {
        const run = (await api('/v1/task-runs/' + started.data.id, reviewer.key)).data;
        if (run.state === 'result_ready') break;
        await new Promise(resolve => setTimeout(resolve, 700));
      }
      return persisted(started.data.id, marker);
    }
    row.english = await runAndRead('LANGUAGE_CONTROL=EN');
    await page.goto(new URL('/cockpit/tasks/'+taskId, base).href);
    await page.getByText(initial.name, {exact:true}).first().waitFor();
    await shot(page, 'task-result-language-before-edit');
    const german = ownerDefinition('QA language de', 'Bestandsgröße für die Große Straße erfassen.');
    const saved = await api(path, planner.key, 'PUT', {...german, expected_revision: created.data.revision}, 200, 'de-DE');
    const stored = (await api(path, reviewer.key)).data;
    row.edited = {status: saved.http, revision: stored.revision, criterion: stored.done_when};
    row.german = await runAndRead('SPRACHKONTROLLE=DE');
    row.reopenedEnglish = await persisted(row.english.id, 'LANGUAGE_CONTROL=EN');
    row.provider = JSON.parse(readFileSync('evidence/workspace-language-provider.json', 'utf8'));
    await page.reload();
    await page.getByText(german.name, {exact:true}).first().waitFor();
    await shot(page, 'task-result-language-after-edit');
    assert.equal(row.english.state, 'result_ready');
    assert.ok(row.english.marker);
    assert.deepEqual(row.reopenedEnglish, row.english);
    assert.deepEqual(row.edited, {status:200, revision:2, criterion:german.done_when});
    assert.equal(row.german.task, taskId);
    assert.equal(row.german.revision, 2);
    assert.equal(row.german.state, 'result_ready');
    assert.ok(row.german.marker);
    assert.ok(row.provider.some(item => item.task_language === 'en' && item.instruction === 'en'));
    assert.ok(row.provider.some(item => item.task_language === 'de' && item.instruction === 'de'));
  });
  await runCase('workspace-language-task', async (row, fresh) => {
    const page = await fresh(planner);
    const observed = [];
    // Bootstrap is the public, authenticated read surface for workspace state.
    // Refuse to mutate if it cannot provide an exact supported original value.
    const original = await page.evaluate(async () => {
      const response = await fetch('/v1/cockpit/bootstrap', {cache: 'no-store'});
      const payload = await response.json();
      return {http: response.status, language: payload.tenant?.language};
    });
    assert.deepEqual(original.http, 200);
    assert.ok(['de', 'en'].includes(original.language), 'bootstrap lacks a restorable workspace language');
    row.workspace_before = original;
    async function createAndRun(language, marker) {
      const workspace = await api('/v1/identity/workspace', boot.api_key, 'PATCH', {language});
      assert.equal(workspace.http, 200);
      assert.equal(workspace.data.language, language);
      const taskGoal = 'QA WORKSPACE LANGUAGE TASK | Return the language marker after reviewing the synthetic task.';
      // api() intentionally sends no Accept-Language header. The release must
      // therefore use the workspace default when it persists this new task.
      const created = await api('/v1/tasks', planner.key, 'POST', {
        name: 'QA language ' + language,
        goal: taskGoal,
        done_when: 'Show the requested language marker.',
        plan: {title: 'QA language ' + language, goal: taskGoal, cancelled: false, completion_step_id: null,
          steps: [{id: 'language-result', label: 'Read the requested language marker',
            criterion: {kind: 'assessment', description: 'Show the language marker', result: null},
            depends_on: [], evidence_ids: [], note: null, progress: 'open', next_action: null}]},
        bindings: {workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false},
        environment: 'dev', max_turns: 4, run_deadline_minutes: 20,
      }, 201);
      const task = {id: created.data.id, path: '/v1/tasks/' + created.data.id, text: 'QA language ' + language};
      await openTask(page, task);
      const start = await action(page, 'POST', /\/v1\/tasks\/[^/]+\/runs$/, () => test(page, 'task-start').click());
      assert.equal(start.http, 201);
      const deadline = Date.now() + 60000;
      let run;
      while (Date.now() < deadline) {
        run = (await api('/v1/task-runs/' + start.data.id, planner.key)).data;
        if (run.state === 'result_ready') break;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      assert.equal(run?.state, 'result_ready');
      const conversation = (await api('/v1/conversations/' + run.conversation_id, planner.key)).data;
      const text = (conversation.messages ?? []).flatMap(message => message.parts ?? [])
        .filter(part => part.type === 'text').map(part => part.text).find(value => value.includes(marker));
      assert.ok(text, 'Visible task result lacks '+marker);
      observed.push({workspace_language: language, create_http: created.http, start_http: start.http,
        run_state: run.state, marker, visible_result: text});
      await shot(page, 'workspace-language-task-' + language);
    }
    try {
      await createAndRun('de', 'SPRACHKONTROLLE=DE');
      await createAndRun('en', 'LANGUAGE_CONTROL=EN');
      row.no_accept_language_header = true;
      row.runs = observed;
      const provider = JSON.parse(readFileSync('evidence/workspace-language-provider.json', 'utf8'));
      row.provider_instructions = provider.map(item => ({task_language: item.task_language, instruction: item.instruction}));
      for (const language of ['de', 'en']) {
        assert.ok(provider.some(item => item.task_language === language && item.instruction === language),
          'provider lacks the release prompt instruction for task '+language);
      }
      assert.notEqual(observed[0].visible_result, observed[1].visible_result);
    } finally {
      const restored = await api('/v1/identity/workspace', boot.api_key, 'PATCH', {language: original.language});
      assert.equal(restored.http, 200);
      // A separate no-store Bootstrap GET, rather than the PATCH echo, proves
      // restoration through the published read surface.
      const readback = await page.evaluate(async () => {
        const response = await fetch('/v1/cockpit/bootstrap', {cache: 'no-store'});
        const payload = await response.json();
        return {http: response.status, language: payload.tenant?.language};
      });
      row.workspace_restore = {requested: original.language, patch_http: restored.http, readback};
      assert.deepEqual(readback, {http: 200, language: original.language});
    }
  });
} finally {
  await browser.close();
}
if (outcomes.some(row=>row.status!=='passed')) process.exitCode=1;
