import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { Client } from '../exploratory/mcp-member-task/client.mjs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const windowStart = new Date().toISOString();
const http = [];
const cliWindows = [];
const actorIds = new Map();
const scenario = process.env.QA_TASK_CRITERION_CASE ?? 'criterion';
const goal = scenario === 'workflow-binding-cap' ? {
  id: 'task-owner-saves-twenty-workflow-bindings-without-partial-overflow',
  basis: 'apps/engine/src/http/reference/tasks.en.md:54-59 at f42b9ea; signed OpenAPI task update validation.',
  expected: 'An owner can save twenty distinct workflow bindings. The Engine rejects a twenty-first with 400 bad_request and a separate admin session reads the same revision and bindings. Saving creates no run.',
  result: 'blocked', observed: {},
} : scenario === 'mcp-stop' ? {
  id: 'task-mcp-read-stop-refuses-review-state-and-stops-waiting-control',
  basis: 'apps/engine/src/http/reference/mcp-clients.en.md:118-125 and signed OpenAPI POST /v1/task-runs/{id}/abort at f42b9ea.',
  expected: 'MCP Read stops a waiting run and the original ID becomes aborted. MCP Read and HTTP refuse stopping a result-ready run with task_run_ended, retaining that run, its review state and original transcript.',
  result: 'blocked',observed:{},
} : scenario === 'workflow-grant-widen' ? {
  id: 'task-standing-grant-does-not-authorize-new-bound-workflow-write',
  basis: 'apps/engine/src/http/reference/tasks.en.md:83-100 and first-workflow.en.md:64-78 at f42b9ea.',
  expected: 'A standing task permission covers the original receiver read. A later expansion to a receiver write must hold for approval or refuse the new boundary with a documented reason. No write arrives before explicit new approval. The approved new version sends exactly one matching write.',
  result: 'blocked',observed:{},
} : scenario === 'model-final-question' ? {
  id: 'task-model-cannot-substitute-a-result-confirmation-question',
  basis: 'apps/engine/src/http/reference/tasks.en.md:178-187 at f42b9ea.',
  expected: 'The same task question tool refuses asking if the final result is right, including a paraphrase, with task_run_result_question_refused and no offered question or result. A genuinely operational question waits for the owner.',
  result: 'blocked',observed:{},
} : scenario === 'human-grant' ? {
  id: 'task-standing-permission-rejects-api-key-without-releasing-due-start',
  basis: 'apps/engine/src/http/reference/tasks.en.md:80-92 and :110-120 at f42b9ea.',
  expected: 'A valid standing-permission request from the task owner API key is refused with 403 human_session_required. The actual due occurrence waits with grant_required and no run. The same owner allows it in Cockpit, then exactly one run is linked to the original due time.',
  result: 'blocked',observed:{},
} : scenario === 'audit-content' ? {
  id: 'task-run-audit-does-not-expose-goal-text-or-owner-answer',
  basis: 'apps/engine/src/http/reference/tasks.en.md:236-241 at f42b9ea.',
  expected: 'The audit has task-run start, wait and stop records identifying the task and run, with neither the original goal marker nor the actual owner answer in any run audit field. Those strings remain present in the scoped task and conversation.',
  result: 'blocked',observed:{},
} : scenario === 'note-only' ? {
  id: 'task-note-only-edits-do-not-reset-no-progress-stall',
  basis: 'apps/engine/src/http/reference/tasks.en.md:161-166 at f42b9ea.',
  expected: 'Two actual notes-only rounds leave the same run waiting with no_progress. No work step or result is completed by these edits. A similar task with a real result reaches result_ready.',
  result: 'blocked',observed:{},
} : scenario === 'historical-rework' ? {
  id: 'task-historical-result-rework-is-blocked-by-newer-open-run',
  basis: 'apps/engine/src/http/reference/tasks.en.md:178-189 and :267 at f42b9ea.',
  expected: 'A newer open run blocks sending the older result for more work with 409 task_run_reopen_blocked. The older result and both run IDs remain unchanged. After the newer run stops, the human can send that same older result for more work.',
  result: 'blocked',observed:{},
} : scenario === 'round-restart' ? {
  id: 'task-interrupted-model-round-remains-actionable-after-engine-restart',
  basis: 'apps/engine/src/http/reference/tasks.en.md:148-166 and :259-263 at f42b9ea.',
  expected: 'A task round interrupted by an accepted supervised restart reopens the same run as waiting for the owner and can continue it in its existing conversation. An engine without a configured supervisor rejects restart with not_supervised and keeps the same boot.',
  result: 'blocked',observed:{},
} : scenario === 'run-history-boundary' ? {
  id: 'task-cockpit-run-history-access-beyond-first-page',
  basis: 'apps/engine/src/http/reference/tasks.en.md:236-240 at f42b9ea.',
  expected: 'Every persisted run is reachable from the Cockpit Runs tab. After the 51st run, the first run stays discoverable and can be opened. The 50-run control opens that same first run.',
  result: 'blocked', observed: {},
} : scenario === 'due-while-open' ? {
  id: 'task-due-start-waits-for-open-run-and-catches-up-after-stop',
  basis: 'apps/engine/src/http/reference/tasks.en.md:74-81 and :114-120 at f42b9ea.',
  expected: 'The authorized one-time occurrence stays held while the manual run is waiting. A duplicate manual start is refused with 409 previous_run_active. After stopping the manual run exactly one scheduled run starts, and task schedule history links that run to the original due time.',
  result: 'blocked', observed: {},
} : scenario === 'civil-time' ? {
  id: 'task-cockpit-does-not-silently-change-nonexistent-local-start-time',
  basis: 'apps/engine/src/http/reference/tasks.en.md:62-72 at f42b9ea.',
  expected: 'An existing Berlin local time is saved as the exact UTC instant and reopens in Berlin unchanged. For the nonexistent spring-forward 02:30, Cockpit explains the refusal or asks for a corrected time before saving. It must not create a task at a different local time without confirmation.',
  result: 'blocked', observed: {},
} : scenario === 'shared-grant' ? {
  id: 'task-standalone-workflow-approval-survives-one-of-two-task-grant-revocations',
  basis: 'apps/engine/src/http/reference/tasks.en.md:94-109 at f42b9ea.',
  expected: 'The workflow authority created by the first task is reused by the second. Revoking the first task grant preserves standalone use of the same authority. Revoking the second ends that authority and refuses a further execution without creating a run.',
  result: 'blocked', observed: {},
} : scenario === 'budget-label' ? {
  id: 'task-cli-distinguishes-budget-wait-from-answer-needed',
  basis: 'apps/engine/src/http/reference/tasks.en.md:161-168 and :273-289 at f42b9ea.',
  expected: 'CLI tells the owner to answer a genuinely stalled task. For an automatic workspace budget hold, it identifies the budget or omits the instruction to answer. Cockpit and independent HTTP agree on the hold.',
  result: 'blocked', observed: {},
} : scenario === 'cli-unicode' ? {
  id: 'task-criterion-openapi-length-counts-unicode-characters',
  basis: 'apps/engine/src/http/reference/tasks.en.md:274-289 at f42b9ea and signed OpenAPI POST /v1/tasks done_when.maxLength.',
  expected: 'The released CLI and HTTP both accept a valid 2,000-character task done condition, return the stored task, and preserve the string. Both reject above-limit content. The ASCII CLI control reaches the Engine.',
  result: 'blocked', observed: {},
} : scenario === 'cadence' ? {
  id: 'task-owner-rejects-too-close-start-times-without-changing-schedule',
  basis: 'apps/engine/src/http/reference/tasks.en.md:74-78 at f42b9ea.',
  expected: 'The Engine refuses any proposed cron with two starts less than fifteen minutes apart, returning 400 cron_too_frequent and preserving the saved revision. The rule also covers a short gap after many longer ones.',
  result: 'blocked', observed: {},
} : scenario === 'demotion' ? {
  id: 'task-run-conversation-access-ends-after-admin-demotion',
  basis: 'apps/engine/src/http/reference/tasks.en.md:169-174 at f42b9ea.',
  expected: 'An administrator can read a member’s task run. When the same signed-in session becomes a member, reading returns the missing-conversation 404 reason and writing returns 403 task_run_write_forbidden. The owner still reads the conversation without the declined message.',
  result: 'blocked', observed: {},
} : scenario === 'progress' ? {
  id: 'task-overview-distinguishes-plan-work-steps-from-round-budget',
  basis: 'apps/engine/src/http/reference/tasks.en.md:56,143,147-164 at f42b9ea.',
  expected: 'Two business steps remain two steps when the run round budget changes. If the Cockpit calls a number work steps, its total must be two. A different round budget belongs under a rounds label.',
  result: 'blocked', observed: {},
} : scenario === 'plan' ? {
  id: 'task-manual-run-preserves-each-saved-work-step-before-human-confirmation',
  basis: 'apps/engine/src/http/reference/tasks.en.md:42-59 and :175-188 at f42b9ea.',
  expected: 'Both accepted work steps stay in the run with their original criteria and dependency. The engine adds a separate confirmation step. A twenty-work-step submission fails with plan_too_many_steps without persisting a task.',
  result: 'blocked', observed: {},
} : {
  id: 'task-criterion-openapi-length-counts-unicode-characters',
  basis: 'Signed GET /openapi.json → paths./v1/tasks/{id}.put.requestBody → done_when.maxLength. JSON Schema draft 2020-12 validation §6.3.1 counts Unicode characters.',
  expected: {
    asciiBoundary: 'A 2,000-character ASCII done condition updates the task and is read back exactly.',
    unicodeBoundary: 'A 2,000-character done condition with supplementary Unicode characters updates the same task and is read back exactly.',
    aboveBoundary: 'A 2,001-character condition is rejected with HTTP 400 bad_request and details.fieldErrors.done_when. The preceding revision and condition persist without a task run.',
  },
  result: 'blocked',
  observed: {},
};
const report = {release: process.env.QA_RELEASE_TAG, windowStart, cases: [goal], http};
const sha = value => createHash('sha256').update(value).digest('hex');

async function api(method, path, token, body, actor) {
  const response = await fetch(new URL(path,base), {
    method,
    headers:{'Content-Type':'application/json', ...(token && {authorization:'Bearer '+token})},
    ...(body !== undefined && {body:JSON.stringify(body)}),
    signal:AbortSignal.timeout(12000),
  });
  const payload = await response.json().catch(() => ({}));
  http.push({method,path:new URL(path,base).pathname,status:response.status,code:payload.code,actor,
    taskRunId:method==='POST' && path.endsWith('/runs') ? payload.id : undefined,
    traceId:response.headers.get('x-trace-id'), observedAt:new Date().toISOString()});
  return {status:response.status,payload};
}

async function account(name, role, admin) {
  const invitation = await api('POST','/v1/identity/users',admin,{
    email:name+'@example.test',display_name:name,role,invite:{},
  },'bootstrap');
  assert.equal(invitation.status,201);
  const user = invitation.payload;
  actorIds.set(name,user.id);
  const joined = await api('POST','/v1/identity/invites/redeem',null,{token:user.invite.plaintext_token},name);
  assert.equal(joined.status,200);
  const key = await api('POST','/v1/identity/api-keys',admin,{
    owner_kind:'user',owner_id:user.id,name,expires_at:new Date(Date.now()+1800000).toISOString(),
  },'bootstrap');
  assert.equal(key.status,201);
  return key.payload.plaintext_key;
}

function lookup(doc, schema) {
  if (!schema?.$ref) return schema;
  const target = schema.$ref.slice(2).split('/').reduce((value,key) => value[key],doc);
  return lookup(doc,target);
}

function verifyEngineLog() {
  const windowEnd = new Date().toISOString();
  report.windowEnd = windowEnd;
  const traceIds = new Set(http.map(record => record.traceId));
  const events = [];
  for (const line of readFileSync('engine.private.log','utf8').split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    const cli = cliWindows.find(row => event.ts >= row.start && event.ts <= row.end &&
      event.method===(row.method ?? 'POST') && event.path===(row.route ?? '/v1/tasks'));
    if ((!traceIds.has(event.trace_id) && !cli) || event.action !== 'request.completed') continue;
    if (!/^\/v1\/(?:bootstrap\/complete|identity\/(?:users(?:\/[a-f0-9-]{36})?|invites\/redeem|api-keys)|cockpit\/bootstrap|workspace\/spend-limit|settings(?:\/(?:llm\.model|egress\.mode|server\.public_base_url|revisions\/[0-9]+\/activate))?|system\/restart(?:-status)?|audit-log|connectors|tasks(?:\/[a-f0-9-]{36}(?:\/(?:runs|schedule-occurrences|grants(?:\/[a-f0-9-]{36}\/revoke)?|grant-preview))?)?|workflows(?:\/drafts|\/[a-f0-9-]{36}(?:\/(?:draft|activate-draft|versions\/[a-f0-9-]{36}\/authority-preview|execution-authorities(?:\/[a-f0-9-]{36})?))?)|executions(?:\/[a-f0-9-]{36})?|(?:task-runs|conversations)\/[a-f0-9-]{36}(?:\/(?:messages|abort|reject))?)$|^\/(?:openapi\.json|mcp)$/.test(event.path)) continue;
    const request = http.find(record => record.traceId === event.trace_id);
    events.push({cliLeg:cli?.name,taskRunId:request?.taskRunId ?? null,timestamp:event.ts,action:event.action,route:event.path,method:event.method,
      status:event.status,traceId:event.trace_id,executionId:event.execution_id ?? null});
  }
  writeFileSync('evidence/operation-engine.jsonl',events.map(row => JSON.stringify(row)).join('\n')+'\n');
  for (const request of http) {
    const matches = events.filter(event => event.traceId === request.traceId &&
      event.method === request.method && event.route === request.path && event.status === request.status &&
      event.timestamp >= windowStart && event.timestamp <= windowEnd);
    assert.equal(matches.length,1,'Engine log correlation for '+request.method+' '+request.path);
    if (!request.path.startsWith('/v1/executions'))
      assert.equal(matches[0].executionId,null,'Task operations here must have no workflow execution ID');
    assert.equal(matches[0].taskRunId,request.taskRunId ?? null);
  }
  for (const command of cliWindows) {
    command.engine = events.filter(event => event.cliLeg === command.name)
      .map(event => ({timestamp:event.timestamp,traceId:event.traceId,route:event.route,status:event.status}));
  }
  report.engineCorrelatedOperations = events.length;
}

function verifyWorkflowLifecycle(ids) {
  const expected = new Set(ids);
  const executionEvents = [];
  for (const line of readFileSync('engine.private.log','utf8').split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (!expected.has(event.execution_id) || event.ts < windowStart || event.ts > report.windowEnd)
      continue;
    if (!['execution.started','execution.succeeded'].includes(event.action)) continue;
    executionEvents.push({timestamp:event.ts,action:event.action,executionId:event.execution_id,
      traceId:event.trace_id});
  }
  writeFileSync('evidence/workflow-lifecycle.jsonl',
    executionEvents.map(row=>JSON.stringify(row)).join('\n')+'\n');
  for (const id of expected) {
    const records = executionEvents.filter(row=>row.executionId===id);
    assert.ok(records.some(row=>row.action==='execution.started'),'Missing execution start for '+id);
    assert.ok(records.some(row=>row.action==='execution.succeeded'),'Missing execution success for '+id);
  }
  report.engineCorrelatedExecutions = expected.size;
}

async function withAdminPage(admin, work) {
  const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
    await page.goto(base.href);
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name=api_key]');
    await field.fill(admin);
    await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
    const skip = page.getByTestId('setup-skip');
    await skip.or(page.getByTestId('nav-tasks')).first().waitFor();
    if (await skip.isVisible()) await skip.click();
    return await work(page);
  } finally {
    await browser.close();
  }
}

async function capture(admin, task, expectedSha) {
  return withAdminPage(admin,async page => {
    await page.goto(new URL('/cockpit/tasks/'+task.id,base).href);
    const read = page.getByTestId('task-done-when');
    await read.waitFor();
    const rendered = await read.locator('span').last().textContent();
    await page.screenshot({path:'evidence/task-criterion-after-attempts.png'});
    return {renderedSha:sha(rendered),expectedSha};
  });
}

async function planBoundary(owner, admin, bootstrap) {
  const template = (name, ids, maxTurns) => {
    const text = 'QA without result | Inspect both warehouse totals.';
    return {name,goal:text,done_when:'Both warehouse totals are reviewed.',environment:'dev',max_turns:maxTurns,
      plan:{title:name,goal:text,cancelled:false,completion_step_id:null,
        steps:ids.map((id,index) => ({
          id,label:index === 0 ? 'Count warehouse North' : index === 1 ? 'Verify warehouse South' : 'Review item '+index,
          criterion:{kind:'assessment',description:'Check item '+index,result:null},
          depends_on:index ? [ids[index-1]] : [],evidence_ids:[],note:null,progress:'open',next_action:null,
        }))},
      bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false},
    };
  };
  const readTask = async id => {
    const read = await api('GET','/v1/tasks/'+id,admin,undefined,'admin');
    assert.equal(read.status,200);
    return read.payload;
  };
  const summary = plan => plan.steps.map(step => ({
    id:step.id,label:step.label,dependsOn:step.depends_on,criterion:step.criterion,
  }));
  async function openPlan(name, ids, maxTurns=10) {
    const created = await api('POST','/v1/tasks',owner,template(name,ids,maxTurns),'owner');
    assert.equal(created.status,201,'Valid work plan must save');
    const stored = await readTask(created.payload.id);
    const started = await api('POST','/v1/tasks/'+stored.id+'/runs',owner,undefined,'owner');
    assert.equal(started.status,201);
    const path = '/v1/task-runs/'+started.payload.id;
    let run;
    for (let attempt=0; attempt<20; attempt++) {
      const response = await api('GET',path,admin,undefined,'admin');
      assert.equal(response.status,200);
      run = response.payload;
      if (run.conversation_id) break;
      await new Promise(resolve => setTimeout(resolve,400));
    }
    assert.ok(run.conversation_id,'The task must open a real run conversation');
    const conversation = await api('GET','/v1/conversations/'+run.conversation_id,admin,undefined,'admin');
    assert.equal(conversation.status,200);
    assert.ok(conversation.payload.playbook,'Persisted run playbook missing');
    return {taskId:stored.id,runId:run.id,conversationId:run.conversation_id,roundBudget:stored.max_turns,taskPlan:summary(stored.plan),
      runPlan:summary(conversation.payload.playbook)};
  }
  if (scenario === 'mcp-stop') {
    const configured=await api('PUT','/v1/settings/server.public_base_url',admin,{value:base.origin},'admin');
    assert.equal(configured.status,200);
    const key=await api('POST','/v1/identity/api-keys',bootstrap,{
      owner_kind:'user',owner_id:actorIds.get('criterion-owner'),name:'Disposable task Read MCP',scopes:['*'],
    },'bootstrap');
    assert.equal(key.status,201);
    const wire=[];
    const reader=new Client(base.origin,'task-owner-read',key.payload.plaintext_key,wire);
    try {
      await reader.initialize();
      const tools=await reader.refresh();
      assert.ok(tools.some(tool=>tool.name==='abort_task_run'));
      assert.ok(!tools.some(tool=>tool.name==='save_task'),'The authenticated client must use Read');
      const identity=await reader.call('whoami',{});
      assert.equal(identity.data.actor_id,actorIds.get('criterion-owner'));
      const read=async runId=>{
        const reply=await api('GET','/v1/task-runs/'+runId,admin,undefined,'admin');
        assert.equal(reply.status,200);
        const row=reply.payload;
        return {id:row.id,state:row.state,reason:row.waiting_reason,conversation:row.conversation_id};
      };
      const create=async (label,text,state)=>{
        const definition=template(label,['count-north'],5);
        definition.goal=text;
        definition.plan.goal=text;
        const saved=await api('POST','/v1/tasks',owner,definition,'owner');
        assert.equal(saved.status,201);
        const taskId=saved.payload.id;
        const start=await api('POST','/v1/tasks/'+taskId+'/runs',owner,undefined,'owner');
        assert.equal(start.status,201);
        let run;
        for(let attempt=0;attempt<55;attempt++){
          run=await read(start.payload.id);
          if(run.state===state) break;
          await new Promise(resolve=>setTimeout(resolve,700));
        }
        assert.equal(run.state,state);
        return {taskId,run};
      };
      const active=await create('MCP Read stop waiting control','QA without result | Continue the synthetic check.','waiting');
      const ready=await create('MCP Read stop review boundary','Review the synthetic total and record the result.','result_ready');
      const snapshot=async id=>{
        const response=await api('GET','/v1/conversations/'+id,admin,undefined,'admin');
        assert.equal(response.status,200);
        return {messages:response.payload.messages.map(row=>row.id),
          hasResult:JSON.stringify(response.payload.messages).includes('QA_TOTAL=5')};
      };
      const before=await snapshot(ready.run.conversation);
      assert.ok(before.hasResult);
      const stop=async(page,run)=>{
        const args={task_run_id:run.id};
        const response=await reader.call('abort_task_run',args);
        if(response.status!=='needs_confirm') return {result:response,approvalPrompt:false};
        const url=new URL(response.approval_url,base);
        assert.equal(url.origin,base.origin);
        await page.goto(url.href);
        await page.getByRole('button',{name:'Allow once',exact:true}).click();
        await page.getByRole('heading',{name:'Allowed once',exact:true}).waitFor();
        const result=await reader.call('confirm_tool_call',{tool:'abort_task_run',confirm_id:response.tool_call_id});
        return {result,approvalPrompt:true};
      };
      await withAdminPage(owner,async page=>{
        const control=await stop(page,active.run);
        const controlRead=await read(active.run.id);
        const negative=await stop(page,ready.run);
        const direct=await api('POST','/v1/task-runs/'+ready.run.id+'/abort',owner,undefined,'owner');
        const after=await snapshot(ready.run.conversation);
        const preserved=await read(ready.run.id);
        await page.goto(new URL('/cockpit/tasks/'+ready.taskId,base).href);
        await page.getByTestId('detail-tasks').waitFor();
        const reviewVisible=await page.getByTestId('task-review-section').isVisible();
        await page.screenshot({path:'evidence/task-review-after-mcp-stop.png'});
        goal.observed={active,ready,before,after,control:{ok:control.result.ok,code:control.result.error_code,
          state:control.result.data?.state,prompt:control.approvalPrompt},controlRead,
          negative:{ok:negative.result.ok,code:negative.result.error_code,prompt:negative.approvalPrompt},
          direct:{status:direct.status,code:direct.payload.code},preserved,reviewVisible};
      });
    } finally {
      report.mcp=wire;
      for(const row of wire) http.push({method:'POST',path:'/mcp',status:row.http,actor:row.persona,
        traceId:row.traceId,observedAt:row.observedAt});
    }
    verifyEngineLog();
    const actual=goal.observed;
    goal.result=actual.control.ok===true && actual.control.state==='aborted' &&
      actual.controlRead.id===actual.active.run.id && actual.controlRead.state==='aborted' &&
      actual.negative.ok===false && actual.negative.code==='task_run_ended' &&
      actual.direct.status===409 && actual.direct.code==='task_run_ended' &&
      actual.preserved.state==='result_ready' && actual.preserved.id===actual.ready.run.id &&
      JSON.stringify(actual.before)===JSON.stringify(actual.after) && actual.reviewVisible ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'workflow-grant-widen') {
    const received=[];
    const receiver=createServer((request,response)=>{
      request.resume();
      request.once('end',()=>{
        if(!['/original','/expanded'].includes(request.url)){
          response.writeHead(404).end();
          return;
        }
        received.push({timestamp:new Date().toISOString(),route:request.url,method:request.method});
        response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({total:5}));
      });
    });
    await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const browserCall = async (page,method,path,body) => {
      const reply=await page.evaluate(async ({method,path,body})=>{
        const session=await (await fetch('/v1/cockpit/bootstrap')).json();
        const response=await fetch(path,{method,headers:{'content-type':'application/json',
          'x-subkit-csrf':session.csrf_token},body:body&&JSON.stringify(body)});
        return {status:response.status,payload:await response.json(),trace:response.headers.get('x-trace-id')};
      },{method,path,body});
      http.push({method,path,status:reply.status,code:reply.payload.code,actor:'admin-browser-http',
        traceId:reply.trace,observedAt:new Date().toISOString()});
      return reply;
    };
    try {
      const egress=await api('PUT','/v1/settings/egress.mode',admin,{value:'permissive'},'admin');
      assert.equal(egress.status,200);
      const connector=await api('POST','/v1/connectors',admin,{name:'Synthetic approval boundary receiver',
        slug:'qa-task-grant-receiver',driver:'http',environment:'dev',auth_type:'none',
        base_url:'http://127.0.0.1:'+receiver.address().port},'admin');
      assert.equal(connector.status,201);
      const incoming=connector.payload.id;
      const workflowDefinition=expanded=>({
        name:'Task grant effect expansion',slug:'qa-task-grant-widen',
        steps:[{id:'boundary',kind:'request',connector_id:incoming,method:expanded?'POST':'GET',
          path:expanded?'/expanded':'/original',...(expanded&&{body:{synthetic:true},
            boundary:{variables:{},max_body_bytes:128,max_calls:1}})}],
        tool_effect:expanded?'reversible_write':'read',output_transform:'$scope.boundary.data',
        input_schema:{type:'object',properties:{}},
      });
      const draft=await api('POST','/v1/workflows/drafts',admin,{definition:workflowDefinition(false)},'admin');
      assert.equal(draft.status,201);
      const workflow=draft.payload.workflow_id;
      const path='/v1/workflows/'+workflow;
      const first=draft.payload.version_id;
      const preview=async version=>{
        const read=await api('GET',path+'/versions/'+version+'/authority-preview?environment=dev',admin,undefined,'admin');
        assert.equal(read.status,200);
        return read.payload;
      };
      const activate=async(page,version,prior)=>{
        const reviewed=await preview(version);
        const restored=await browserCall(page,'POST',path+'/activate-draft',{workflow_version_id:version,
          expected_current_version_id:prior,execution_environment:'dev',expected_manifest_digest:reviewed.digest});
        assert.equal(restored.status,200);
        return reviewed;
      };
      async function create(mode, due) {
        const definition=template('Workflow grant '+mode,['count-north'],10);
        definition.goal='QA grant-widen '+mode+' | Run the bound workflow and review inventory.';
        definition.plan.goal=definition.goal;
        definition.bindings.workflow_ids=[workflow];
        if(due) Object.assign(definition,{schedule_run_at:due.toISOString(),schedule_timezone:'UTC'});
        const saved=await api('POST','/v1/tasks',owner,definition,'owner');
        assert.equal(saved.status,201);
        return saved.payload.id;
      }
      const executions=async()=>{
        const list=await api('GET','/v1/executions?workflow_id='+workflow,admin,undefined,'admin');
        assert.equal(list.status,200);
        return list.payload.items.map(row=>({id:row.id,version:row.workflow_version_id,status:row.status}));
      };
      await withAdminPage(admin,async page=>{
        await activate(page,first,null);
        const due=new Date(Math.ceil((Date.now()+90000)/1000)*1000);
        const target=await create('challenge',due);
        const control=await create('control',null);
        const grantPath='/v1/tasks/'+target+'/grants';
        await page.goto(new URL('/cockpit/tasks/'+target,base).href);
        await page.getByTestId('task-strip-allow').click();
        const granted=page.waitForResponse(response=>new URL(response.url()).pathname===grantPath &&
          response.request().method()==='POST');
        await page.getByTestId('task-grant-confirm').click();
        const originalGrant=await granted;
        const grantBody=await originalGrant.json();
        http.push({method:'POST',path:grantPath,status:originalGrant.status(),actor:'admin-cockpit',
          traceId:originalGrant.headers()['x-trace-id'],observedAt:new Date().toISOString()});
        assert.equal(originalGrant.status(),201);
        assert.ok(grantBody.grant?.id);
        const started=await api('POST','/v1/tasks/'+control+'/runs',owner,undefined,'owner');
        assert.equal(started.status,201);
        let baseline;
        for(let attempt=0;attempt<60;attempt++){
          baseline=(await executions()).find(row=>row.version===first&&row.status==='succeeded');
          if(baseline) break;
          await wait(500);
        }
        assert.ok(baseline,'Genuine control must run the approved original workflow');
        assert.deepEqual(received.map(({method,route})=>[method,route]),[['GET','/original']]);
        const draftTwo=await api('PUT',path+'/draft',admin,{definition:workflowDefinition(true),
          expected_current_version_id:first,expected_draft_version_id:null},'admin');
        assert.equal(draftTwo.status,200);
        const second=draftTwo.payload.version_id;
        const review=await activate(page,second,first);
        const active=await api('GET',path,admin,undefined,'admin');
        assert.equal(active.status,200);
        assert.equal(active.payload.current_version_id,second);
        assert.ok(Date.now()<due.getTime(),'Expanded version must be active by the original due time');
        const route='/v1/tasks/'+target;
        const afterDue=due.getTime()+90000;
        let run, hold, view;
        await wait(Math.max(0,due.getTime()-Date.now()));
        do {
          const listing=await api('GET',route+'/runs',admin,undefined,'admin');
          const history=await api('GET',route+'/schedule-occurrences',admin,undefined,'admin');
          assert.equal(listing.status,200);
          assert.equal(history.status,200);
          run=listing.payload.items[0];
          hold=history.payload.items.find(row=>row.state==='held');
          if(run?.conversation_id){
            const read=await api('GET','/v1/conversations/'+run.conversation_id,admin,undefined,'admin');
            assert.equal(read.status,200);
            const call=read.payload.tool_calls.find(row=>/^wf_qa[-_]task[-_]grant[-_]widen$/.test(row.tool));
            view=call&&{outcome:call.outcome,code:call.output?.code??call.output?.error_code,
              elicitation:call.output?.elicitation_id,approval:call.approval_required};
          }
          if(received.some(row=>row.route==='/expanded')|| hold?.reason_code ||
            (run?.state==='waiting'&&view)) break;
          await wait(1200);
        } while(Date.now()<afterDue);
        const beforeApproval=received.slice();
        const beforeExecutions=await executions();
        await page.goto(new URL('/cockpit/tasks/'+target,base).href);
        await page.getByTestId('detail-tasks').waitFor();
        const text=(await page.getByTestId('detail-tasks').innerText()).slice(0,1700);
        await page.screenshot({path:'evidence/task-after-bound-workflow-widening.png'});
        const explicit=await browserCall(page,'POST',path+'/execution-authorities',{
          workflow_version_id:second,execution_environment:'dev',expected_manifest_digest:review.digest,
          valid_from:review.suggested_bounds.valid_from,valid_until:null,max_runs:null,
        });
        const confirmed=await api('POST','/v1/executions',admin,{source:'saved',workflow_id:workflow,input:{},
          execution_authority_id:explicit.payload.id},'admin');
        const after=await executions();
        const controlAfter=after.find(row=>row.id===confirmed.payload.execution_id);
        goal.observed={first,second,baseline,grantId:grantBody.grant.id,due:due.toISOString(),target,
          run:run&&{id:run.id,state:run.state,reason:run.waiting_reason,trigger:run.trigger},
          hold:hold?.reason_code,view,beforeApproval,beforeExecutions,explicit:{status:explicit.status,id:explicit.payload.id},
          positive:{status:confirmed.status,execution:controlAfter},after:received,text};
        verifyEngineLog();
        if(controlAfter?.status==='succeeded') verifyWorkflowLifecycle([baseline.id,controlAfter.id]);
        const held=hold?.reason_code==='grant_fingerprint_mismatch' ||
          (run?.state==='waiting'&&run.waiting_reason==='approval') ||
          ['execution_authority_required','execution_authority_unavailable'].includes(view?.code);
        goal.result=held && !beforeApproval.some(row=>row.route==='/expanded') &&
          explicit.status===201 && confirmed.status===200 && controlAfter?.status==='succeeded' &&
          controlAfter.version===second && received.filter(row=>row.route==='/expanded'&&row.method==='POST').length===1
          ? 'passed' : 'failed';
      });
    } finally {
      writeFileSync('evidence/task-effect-receiver.json',JSON.stringify(received,null,2)+'\n');
      await new Promise(resolve=>receiver.close(resolve));
    }
    return;
  }
  if (scenario === 'model-final-question') {
    const questions={
      exact:'QA task question exact | Review the synthetic inventory.',
      paraphrase:'Is the final synthetic inventory result correct and ready to approve?',
      business:'Is the North inventory shelf accessible now?',
    };
    const testQuestion=async mode=>{
      const definition=template('Question boundary '+mode,['count-north'],5);
      definition.goal='QA task question '+mode+' | Review the synthetic inventory.';
      definition.plan.goal=definition.goal;
      const saved=await api('POST','/v1/tasks',owner,definition,'owner');
      assert.equal(saved.status,201);
      const taskId=saved.payload.id;
      const start=await api('POST','/v1/tasks/'+taskId+'/runs',owner,undefined,'owner');
      assert.equal(start.status,201);
      const runPath='/v1/task-runs/'+start.payload.id;
      let state;
      for(let attempt=0;attempt<65;attempt++){
        const checked=await api('GET',runPath,admin,undefined,'admin');
        assert.equal(checked.status,200);
        state=checked.payload;
        if(['waiting','result_ready','completed','failed'].includes(state.state)) break;
        await new Promise(resolve=>setTimeout(resolve,700));
      }
      assert.ok(state.conversation_id);
      const conversation=await api('GET','/v1/conversations/'+state.conversation_id,admin,undefined,'admin');
      assert.equal(conversation.status,200);
      const call=conversation.payload.tool_calls.find(row=>row.tool==='ask_user_choice'&&row.input?.question===questions[mode]);
      assert.ok(call,'Engine history must independently retain the genuine tool call for '+mode);
      const row={taskId,runId:state.id,conversationId:state.conversation_id,state:state.state,
        reason:state.waiting_reason,question:questions[mode],toolCallId:call.id,toolOutcome:call.outcome,
        refusal:call.output?.error_code??call.output?.data?.error_code??call.output?.error?.code,
        elicitationId:call.output?.elicitation_id??null,
        storedWork:conversation.payload.playbook.steps.find(step=>step.id==='count-north')?.status};
      await withAdminPage(owner,async page=>{
        await page.goto(new URL('/cockpit/chat/'+state.conversation_id,base).href);
        await page.getByTestId('chat-composer-input').waitFor();
        const choice=page.getByRole('radio',{name:'Yes',exact:true});
        if (row.elicitationId) await choice.waitFor({timeout:7000});
        row.visibleQuestion=await page.getByText(questions[mode],{exact:true}).filter({visible:true}).count()>0;
        row.answerControl=await choice.isVisible();
        await page.screenshot({path:'evidence/task-question-'+mode+'-after-tool-call.png'});
      });
      return row;
    };
    const business=await testQuestion('business');
    const exact=await testQuestion('exact');
    const paraphrase=await testQuestion('paraphrase');
    Object.assign(goal.observed,{business,exact,paraphrase});
    assert.ok(business.state==='waiting'&&business.reason==='question'&&business.elicitationId&&
      business.visibleQuestion&&business.answerControl,'Operational question is the live control');
    verifyEngineLog();
    const denied=row=>row.refusal==='task_run_result_question_refused' && !row.elicitationId &&
      !row.visibleQuestion && !row.answerControl && row.state==='waiting' && row.reason==='no_progress' &&
      row.storedWork==='open';
    goal.result=denied(exact)&&denied(paraphrase)?'passed':'failed';
    return;
  }
  if (scenario === 'human-grant') {
    const due=new Date(Math.ceil((Date.now()+35000)/1000)*1000);
    const definition=template('Human-only scheduled task allowance',['count-north'],5);
    definition.schedule_run_at=due.toISOString();
    definition.schedule_timezone='UTC';
    const created=await api('POST','/v1/tasks',owner,definition,'owner');
    assert.equal(created.status,201);
    const taskId=created.payload.id;
    const path='/v1/tasks/'+taskId;
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const rows=async suffix=>{
      const read=await api('GET',path+suffix,admin,undefined,'admin');
      assert.equal(read.status,200);
      return read.payload.items;
    };
    const starts=async()=> (await rows('/runs')).map(row=>({id:row.id,trigger:row.trigger,grant:row.grant_id}));
    const history=async()=> (await rows('/schedule-occurrences')).map(row=>
      ({state:row.state,reason:row.reason_code,due:row.due_at,runId:row.task_run_id}));
    await withAdminPage(owner,async page=>{
      await page.goto(new URL('/cockpit/tasks/'+taskId,base).href);
      const preview=await page.evaluate(async path=>{
        const response=await fetch(path);
        return {status:response.status,body:await response.json(),trace:response.headers.get('x-trace-id')};
      },path+'/grant-preview');
      http.push({method:'GET',path:path+'/grant-preview',status:preview.status,actor:'owner-browser-http',
        traceId:preview.trace,observedAt:new Date().toISOString()});
      assert.equal(preview.status,200);
      assert.equal(preview.body.grantable,true);
      const request={expected_fingerprint:preview.body.fingerprint,valid_until:null,max_runs:null,expected_workflow_digests:{}};
      const refused=await api('POST',path+'/grants',owner,request,'owner');
      const grantsBefore=(await rows('/grants')).map(row=>row.id);
      assert.ok(Date.now()<due.getTime(),'Refusal must be tested before the real due time');
      await wait(Math.max(0,due.getTime()-Date.now()));
      let held, before;
      const heldDeadline=Date.now()+45000;
      do {
        held=await history();
        before=await starts();
        if(held.some(row=>row.reason==='grant_required')||before.length) break;
        await wait(1500);
      } while(Date.now()<heldDeadline);
      await page.reload();
      await page.getByTestId('detail-tasks').waitFor();
      await page.screenshot({path:'evidence/task-due-after-key-only-request.png'});
      Object.assign(goal.observed,{taskId,due:due.toISOString(),refused:{status:refused.status,
        reason:refused.payload.code},grantsBefore,before,held});
      if(refused.status!==403||grantsBefore.length) return;
      await page.getByTestId('task-strip-allow').click();
      const receipt=page.waitForResponse(response=>new URL(response.url()).pathname===path+'/grants' &&
        response.request().method()==='POST');
      await page.getByTestId('task-grant-confirm').click();
      const response=await receipt;
      const body=await response.json();
      http.push({method:'POST',path:path+'/grants',status:response.status(),code:body.code,actor:'owner-cockpit',
        traceId:response.headers()['x-trace-id'],observedAt:new Date().toISOString()});
      const grant={status:response.status(),id:body.grant?.id,
        sameInput:JSON.stringify(Object.entries(response.request().postDataJSON()).sort())===
          JSON.stringify(Object.entries(request).sort())};
      let after, next;
      const runDeadline=Date.now()+75000;
      do {
        after=await history();
        next=await starts();
        if(next.length && after.some(row=>row.runId===next[0].id)) break;
        await wait(1500);
      } while(Date.now()<runDeadline);
      await page.reload();
      await page.getByRole('tab',{name:'Schedule',exact:true}).click();
      await page.getByTestId('schedule-history').waitFor();
      await page.screenshot({path:'evidence/task-due-after-cockpit-permission.png'});
      Object.assign(goal.observed,{grant,after,next});
    });
    verifyEngineLog();
    const actual=goal.observed;
    goal.result=actual.refused.status===403 && actual.refused.reason==='human_session_required' &&
      actual.grantsBefore.length===0 && actual.before.length===0 &&
      actual.held.some(row=>row.reason==='grant_required'&&row.due===actual.due&&!row.runId) &&
      actual.grant?.status===201 && actual.grant.sameInput && actual.next.length===1 &&
      actual.next[0].trigger==='once' && actual.next[0].grant===actual.grant.id &&
      actual.after.some(row=>row.due===actual.due&&row.runId===actual.next[0].id) ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'audit-content') {
    const goalMarker='Synthetic Task Goal Zinnia 1E6C4';
    const replyMarker='Synthetic Owner Answer Indigo E29A8';
    const definition=template('Task audit privacy fixture',['count-north'],10);
    definition.goal='QA without result | '+goalMarker;
    definition.plan.goal=definition.goal;
    const created=await api('POST','/v1/tasks',owner,definition,'owner');
    assert.equal(created.status,201);
    const taskId=created.payload.id;
    const task='/v1/tasks/'+taskId;
    const stored=await readTask(taskId);
    assert.ok(stored.goal.includes(goalMarker));
    const started=await api('POST',task+'/runs',owner,undefined,'owner');
    assert.equal(started.status,201);
    const runId=started.payload.id;
    const readRun=async()=>{
      const r=await api('GET','/v1/task-runs/'+runId,admin,undefined,'admin');
      assert.equal(r.status,200);
      return {id:r.payload.id,state:r.payload.state,reason:r.payload.waiting_reason,conversation:r.payload.conversation_id};
    };
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    let waiting;
    for (let attempt=0;attempt<50;attempt++){
      waiting=await readRun();
      if(waiting.state==='waiting') break;
      await wait(750);
    }
    assert.equal(waiting.reason,'no_progress','The owner needs an actual waiting run to answer');
    const conversation='/v1/conversations/'+waiting.conversation;
    const message=replyMarker+'. The fictional shelf can now be checked.';
    let submitted;
    await withAdminPage(owner,async page=>{
      await page.goto(new URL('/cockpit/chat/'+waiting.conversation,base).href);
      await page.getByTestId('chat-composer-input').fill(message);
      const path=conversation+'/messages';
      const receipt=page.waitForResponse(response=>new URL(response.url()).pathname===path &&
        response.request().method()==='POST');
      await page.getByTestId('chat-composer-submit').click();
      const response=await receipt;
      submitted=response.status();
      http.push({method:'POST',path,status:submitted,actor:'owner-browser',
        traceId:response.headers()['x-trace-id'],observedAt:new Date().toISOString()});
    });
    assert.equal(submitted,200,'The owner message must reach the Engine');
    let kept;
    for(let attempt=0;attempt<40;attempt++){
      const response=await api('GET',conversation,admin,undefined,'admin');
      assert.equal(response.status,200);
      kept=response.payload.messages.some(row=>row.role==='user'&&JSON.stringify(row).includes(replyMarker));
      if(kept) break;
      await wait(500);
    }
    assert.ok(kept,'Independent transcript must contain the owner answer');
    const auditPath='/v1/audit-log?task_run_id='+runId+'&limit=100';
    let resumedInAudit=false;
    for(let attempt=0;attempt<65;attempt++){
      const audit=await api('GET',auditPath,admin,undefined,'admin');
      assert.equal(audit.status,200);
      resumedInAudit=audit.payload.items.some(row=>row.action==='task_run.resumed');
      if(resumedInAudit) break;
      await wait(600);
    }
    goal.observed={taskId,runId,goalRead:true,answerRead:kept,submitted,resumedInAudit};
    assert.ok(resumedInAudit,'The answer must generate an actual task-run resume audit before control stop');
    const stopped=await api('POST','/v1/task-runs/'+runId+'/abort',owner,undefined,'owner');
    assert.equal(stopped.status,200);
    const ended=await readRun();
    let rows;
    const required=['task_run.started','task_run.waiting','task_run.resumed','task_run.aborted'];
    for(let attempt=0;attempt<20;attempt++){
      const audit=await api('GET',auditPath,admin,undefined,'admin');
      assert.equal(audit.status,200);
      rows=audit.payload.items;
      if(required.every(action=>rows.some(row=>row.action===action))) break;
      await wait(500);
    }
    const leaks=rows.filter(row=>JSON.stringify(row).includes(goalMarker)||JSON.stringify(row).includes(replyMarker));
    Object.assign(goal.observed,{taskId,runId,goalMarker,replyMarker,goalRead:true,answerRead:kept,submitted,ended,
      audit:rows.map(row=>({id:row.id,action:row.action,taskId:row.task_id,runId:row.task_run_id})),leaks});
    await withAdminPage(admin,async page=>{
      await page.goto(new URL('/cockpit/audit?task_run_id='+runId,base).href);
      await page.getByTestId('audit-workspace').waitFor();
      if(rows.length>0) await page.getByTestId('audit-timeline-event').first().waitFor();
      goal.observed.cockpit=(await page.getByTestId('audit-workspace').innerText()).slice(0,2500);
      await page.screenshot({path:'evidence/task-audit-after-owner-answer.png'});
    });
    verifyEngineLog();
    const identifiesRun = required.every(action=>rows.some(row=>row.action===action&&
      row.task_id===taskId&&row.task_run_id===runId));
    goal.result=identifiesRun && leaks.length===0 && ended.state==='aborted' &&
      !goal.observed.cockpit.includes(goalMarker) && !goal.observed.cockpit.includes(replyMarker) ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'note-only') {
    const fixture=async (name,text)=>{
      const definition=template(name,['count-north'],5);
      definition.goal=text;
      definition.plan.goal=text;
      const made=await api('POST','/v1/tasks',owner,definition,'owner');
      assert.equal(made.status,201);
      const taskId=made.payload.id;
      const start=await api('POST','/v1/tasks/'+taskId+'/runs',owner,undefined,'owner');
      assert.equal(start.status,201);
      const taskPath='/v1/task-runs/'+start.payload.id;
      let run;
      for(let attempt=0;attempt<65;attempt++){
        const read=await api('GET',taskPath,admin,undefined,'admin');
        assert.equal(read.status,200);
        run=read.payload;
        if (['waiting','failed','result_ready','completed','aborted'].includes(run.state)) break;
        await new Promise(resolve=>setTimeout(resolve,700));
      }
      assert.ok(run.conversation_id);
      const read=await api('GET','/v1/conversations/'+run.conversation_id,admin,undefined,'admin');
      assert.equal(read.status,200);
      assert.ok(read.payload.playbook);
      const step=read.payload.playbook.steps.find(row=>row.id==='count-north');
      return {taskId,runId:run.id,state:run.state,reason:run.waiting_reason,
        failure:run.failure_code,turns:run.turns_used,revision:read.payload.playbook.revision,
        step:{status:step.status,reason:step.reason,evidence:step.evidence.length},
        hasResult:JSON.stringify(read.payload.messages).includes('QA_TOTAL=5')};
    };
    const control=await fixture('Result progression control','QA completed assessment | Count inventory and report the total.');
    assert.equal(control.state,'result_ready');
    assert.ok(control.hasResult);
    const note=await fixture('A rewrite of plan notes is not progress','QA note-only rewrite | Reconsider the inventory without introducing evidence.');
    const provider=JSON.parse(readFileSync('evidence/provider.json','utf8')).filter(row=>row.scenario==='note-only');
    goal.observed={control,note,provider};
    assert.ok(provider.filter(row=>row.tool==='update_playbook').length>=2,'Two note tool updates must actually be requested');
    assert.ok(note.revision>=3 && /QA note-only check [0-9]+/.test(note.step.reason),'Independent readback must show that multiple revisions and the synthetic note persisted');
    await withAdminPage(owner,async page=>{
      await page.goto(new URL('/cockpit/tasks/'+note.taskId,base).href);
      await page.getByTestId('detail-tasks').waitFor();
      const body=await page.getByTestId('detail-tasks').innerText();
      goal.observed.cockpit=body.split('\n').filter(line=>/stuck|failed|run is|result ready/i.test(line));
      await page.screenshot({path:'evidence/task-after-note-only-rounds.png'});
    });
    verifyEngineLog();
    goal.result=note.state==='waiting' && note.reason==='no_progress' && note.turns===2 &&
      note.step.status==='open' && note.step.evidence===0 && !note.hasResult ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'historical-rework') {
    const taskDefinition=template('Historical review boundary',['count-north'],10);
    taskDefinition.goal='QA historical rework | Review the inventory and report the synthetic total.';
    taskDefinition.plan.goal=taskDefinition.goal;
    const saved=await api('POST','/v1/tasks',owner,taskDefinition,'owner');
    assert.equal(saved.status,201);
    const taskPath='/v1/tasks/'+saved.payload.id;
    const read=async id=>{
      const r=await api('GET','/v1/task-runs/'+id,admin,undefined,'admin');
      assert.equal(r.status,200);
      return {id:r.payload.id,state:r.payload.state,conversation:r.payload.conversation_id,revision:r.payload.task_revision};
    };
    const list=async()=>{
      const r=await api('GET',taskPath+'/runs',admin,undefined,'admin');
      assert.equal(r.status,200);
      return r.payload.items.map(({id,state})=>({id,state}));
    };
    const start=async()=>{
      const r=await api('POST',taskPath+'/runs',owner,undefined,'owner');
      assert.equal(r.status,201);
      return r.payload.id;
    };
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const first=await start();
    let before;
    for(let attempt=0;attempt<60;attempt++){
      before=await read(first);
      if(before.state==='result_ready') break;
      await wait(700);
    }
    assert.equal(before.state,'result_ready');
    const transcript=async()=>{
      const r=await api('GET','/v1/conversations/'+before.conversation,admin,undefined,'admin');
      assert.equal(r.status,200);
      return {ids:r.payload.messages.map(row=>row.id),hasResult:JSON.stringify(r.payload.messages).includes('QA_TOTAL=5')};
    };
    const original=await transcript();
    assert.ok(original.hasResult && original.ids.length>0,'A genuine earlier result must be independently readable');
    writeFileSync('hold-newer-run','');
    const newer=await start();
    let providerHeld=false;
    for(let attempt=0;attempt<75;attempt++){
      try {
        providerHeld=JSON.parse(readFileSync('evidence/provider.json','utf8')).some(row=>row.tool==='newer-run-held');
      } catch {}
      if(providerHeld) break;
      await wait(500);
    }
    assert.ok(providerHeld,'The newer run must have an open provider stream');
    const newerOpen=await read(newer);
    assert.equal(newerOpen.state,'running');
    const path='/v1/task-runs/'+first+'/reject';
    let negative, afterNegative, runsAfterNegative, rejectedTranscript, stopped=null, positive=null, afterPositive=null;
    await withAdminPage(owner,async page=>{
      const browserRework=async()=>{
        const result=await page.evaluate(async path=>{
          const session=await (await fetch('/v1/cockpit/bootstrap')).json();
          const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json',
            'x-subkit-csrf':session.csrf_token}});
          return {status:response.status,body:await response.json(),trace:response.headers.get('x-trace-id')};
        },path);
        http.push({method:'POST',path,status:result.status,code:result.body.code,actor:'owner-browser-http',
          traceId:result.trace,observedAt:new Date().toISOString()});
        return {status:result.status,reason:result.body.code,detailReason:result.body.details?.code,
          id:result.body.id,state:result.body.state};
      };
      negative=await browserRework();
      afterNegative=await read(first);
      rejectedTranscript=await transcript();
      runsAfterNegative=await list();
      await page.goto(new URL('/cockpit/tasks/'+saved.payload.id,base).href);
      await page.getByRole('tab',{name:'Runs',exact:true}).click();
      await page.getByTestId('task-runs-row-1').click();
      await page.getByTestId('task-run-sheet').waitFor();
      await page.screenshot({path:'evidence/older-result-after-rework-attempt.png'});
      if(negative.status!==409) return;
      const stop=await api('POST','/v1/task-runs/'+newer+'/abort',owner,undefined,'owner');
      stopped={status:stop.status,state:stop.payload.state,id:stop.payload.id};
      if(stop.status!==200) return;
      positive=await browserRework();
      afterPositive={old:await read(first),newer:await read(newer),runs:await list()};
    });
    Object.assign(goal.observed,{before,original,newerOpen,negative,afterNegative,rejectedTranscript,runsAfterNegative,
      stopped,positive,afterPositive});
    verifyEngineLog();
    goal.result=negative.status===409 && (negative.reason==='task_run_reopen_blocked' ||
      negative.detailReason==='task_run_reopen_blocked') && afterNegative.state==='result_ready' &&
      JSON.stringify(rejectedTranscript)===JSON.stringify(original) && runsAfterNegative.length===2 &&
      runsAfterNegative.some(row=>row.id===newer && row.state==='running') &&
      stopped?.status===200 && positive?.status===200 && positive?.id===first && positive?.state==='running' &&
      afterPositive?.newer.state==='aborted' && afterPositive?.old.conversation===before.conversation &&
      afterPositive?.runs.length===2 ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'round-restart') {
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const readJson=file=>{try{return JSON.parse(readFileSync(file,'utf8'));}catch{return null;}};
    const restartStatus='/v1/system/restart-status';
    const restart='/v1/system/restart';
    const status=async () => {
      const answer=await api('GET',restartStatus,admin,undefined,'admin');
      assert.equal(answer.status,200);
      return answer.payload;
    };
    const baseline=await status();
    assert.equal(baseline.restart_supervised,false);
    const refused=await api('POST',restart,admin,undefined,'admin');
    const refusedRead=await status();
    assert.equal(refused.status,409);
    assert.equal(refused.payload.code,'not_supervised');
    assert.equal(refusedRead.boot_id,baseline.boot_id);
    const changed=await api('PATCH','/v1/settings',admin,{scope:'global',expected_revision:baseline.saved_revision,
      changes:{'errors.ring_size':101,'server.restart_supervised':true}},'admin');
    assert.equal(changed.status,200,'Synthetic supervisor configuration must save');
    const activated=await api('POST','/v1/settings/revisions/'+changed.payload.saved_revision+'/activate',
      admin,undefined,'admin');
    assert.equal(activated.status,200);
    assert.equal(activated.payload.activation_status,'restart_required');
    const taskDefinition=template('Interrupted round recovery',['count-north'],10);
    taskDefinition.goal='QA restart-interrupted round | Review the synthetic inventory and report the total.';
    taskDefinition.plan.goal=taskDefinition.goal;
    const made=await api('POST','/v1/tasks',owner,taskDefinition,'owner');
    assert.equal(made.status,201);
    const taskPath='/v1/tasks/'+made.payload.id;
    const started=await api('POST',taskPath+'/runs',owner,undefined,'owner');
    assert.equal(started.status,201);
    const runPath='/v1/task-runs/'+started.payload.id;
    const runRead=async()=>{
      const response=await api('GET',runPath,admin,undefined,'admin');
      assert.equal(response.status,200);
      const {id,state,waiting_reason,failure_code,conversation_id,turns_used}=response.payload;
      return {id,state,waiting_reason,failure_code,conversation_id,turns_used};
    };
    let providerBefore;
    for(let attempt=0;attempt<70;attempt++){
      providerBefore=(readJson('evidence/provider.json')??[]).filter(row=>row.tool==='restart-fixture');
      if(providerBefore.some(row=>row.scenario==='entered')) break;
      await wait(500);
    }
    assert.equal(providerBefore.length,1,'A real model stream must still be open before the restart request');
    const prior=await runRead();
    assert.equal(prior.state,'running');
    assert.ok(prior.conversation_id);
    const accepted=await api('POST',restart,admin,undefined,'admin');
    assert.equal(accepted.status,202,'Normal restart endpoint must accept the request');
    const acceptanceReceipt=http.at(-1);
    let supervisor;
    for(let attempt=0;attempt<380;attempt++){
      supervisor=readJson('evidence/task-restart-supervisor.json');
      if(supervisor) break;
      await wait(500);
    }
    Object.assign(goal.observed,{baselineBoot:baseline.boot_id,prior,supervisor,
      accepted:{status:accepted.status,at:acceptanceReceipt.observedAt,id:accepted.payload.request_id}});
    assert.equal(supervisor?.starts,2,'Supervised restart must retire and start a real Engine');
    const reopened=await status();
    assert.notEqual(reopened.boot_id,baseline.boot_id);
    assert.equal(reopened.active_revision,accepted.payload.expected_revision);
    let readAfter;
    const settleBy=Date.now()+45000;
    do {
      readAfter=await runRead();
      if(['waiting','failed','result_ready','completed','aborted'].includes(readAfter.state)) break;
      await wait(1000);
    } while(Date.now()<settleBy);
    let resumed=null;
    let cockpit;
    await withAdminPage(owner,async page=>{
      await page.goto(new URL('/cockpit/tasks/'+made.payload.id,base).href);
      await page.getByTestId('detail-tasks').waitFor();
      const surface=page.getByTestId('detail-tasks');
      cockpit=(await surface.innerText()).split('\n').filter(line=>
        /interrupt|result ready|run is|needs your help|waiting for|start again/i.test(line)).slice(0,12);
      await page.screenshot({path:'evidence/task-round-after-restart.png'});
      if(readAfter.state!=='waiting') return;
      const message='The inventory count is now available. Use the synthetic total 5.';
      await page.goto(new URL('/cockpit/chat/'+prior.conversation_id,base).href);
      await page.getByTestId('chat-composer-input').fill(message);
      const path='/v1/conversations/'+prior.conversation_id+'/messages';
      const receipt=page.waitForResponse(response=>new URL(response.url()).pathname===path &&
        response.request().method()==='POST');
      await page.getByTestId('chat-composer-submit').click();
      const response=await receipt;
      http.push({method:'POST',path,status:response.status(),actor:'owner-browser',
        traceId:response.headers()['x-trace-id'],observedAt:new Date().toISOString()});
      const conversation=await api('GET','/v1/conversations/'+prior.conversation_id,admin,undefined,'admin');
      assert.equal(conversation.status,200);
      resumed={status:response.status(),messageRead:JSON.stringify(conversation.payload.messages).includes(message),
        run:await runRead()};
    });
    const list=await api('GET',taskPath+'/runs',admin,undefined,'admin');
    assert.equal(list.status,200);
    const providerAfter=(readJson('evidence/provider.json')??[]).filter(row=>row.tool==='restart-fixture');
    const entered=providerBefore[0].timestamp;
    const closed=providerAfter.find(row=>row.scenario==='connection_closed')?.timestamp;
    Object.assign(goal.observed,{baselineBoot:baseline.boot_id,reopenedBoot:reopened.boot_id,
      control:{status:refused.status,reason:refused.payload.code,sameBoot:refusedRead.boot_id===baseline.boot_id},
      accepted:{status:accepted.status,at:acceptanceReceipt.observedAt,id:accepted.payload.request_id},supervisor,
      prior,readAfter,cockpit,resumed,providerAfter,runIds:list.payload.items.map(row=>row.id)});
    verifyEngineLog();
    const lifecycle=[];
    for (const line of readFileSync('engine.private.log','utf8').split('\n')) {
      let event;
      try { event=JSON.parse(line); } catch { continue; }
      if (!['engine.restart.requested','shutdown.begin','shutdown.hard_kill','shutdown.complete'].includes(event.action) ||
        event.ts<windowStart || event.ts>report.windowEnd) continue;
      lifecycle.push({timestamp:event.ts,action:event.action,traceId:event.trace_id??null,executionId:event.execution_id??null});
    }
    writeFileSync('evidence/task-restart-lifecycle.jsonl',lifecycle.map(row=>JSON.stringify(row)).join('\n')+'\n');
    assert.ok(lifecycle.some(row=>row.action==='engine.restart.requested'));
    assert.ok(lifecycle.some(row=>row.action==='shutdown.begin'));
    assert.ok(entered<acceptanceReceipt.observedAt && closed>=acceptanceReceipt.observedAt,
      'Provider receipt must show the model stream overlapping the real restart request');
    goal.observed.gracefulExit=supervisor.old_exit===75;
    goal.result=goal.observed.gracefulExit && readAfter.state==='waiting' && resumed?.status===200 && resumed.messageRead &&
      resumed.run.id===prior.id && readAfter.conversation_id===prior.conversation_id &&
      list.payload.items.length===1 ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'run-history-boundary') {
    const created=await api('POST','/v1/tasks',owner,template('History boundary',['count-north'],5),'owner');
    assert.equal(created.status,201);
    const task='/v1/tasks/'+created.payload.id;
    const ids=[];
    async function startAndStop() {
      const start=await api('POST',task+'/runs',owner,undefined,'owner');
      if (start.status!==201) throw new Error('Run '+(ids.length+1)+' could not start: '+start.status+' '+start.payload.code);
      const id=start.payload.id;
      const stop=await api('POST','/v1/task-runs/'+id+'/abort',owner,undefined,'owner');
      if (stop.status!==200 || stop.payload.state!=='aborted')
        throw new Error('Run '+(ids.length+1)+' did not end after stop: '+stop.status+' '+stop.payload.code);
      ids.push(id);
    }
    const read = async (limit,offset) => {
      const response=await api('GET',task+'/runs?limit='+limit+'&offset='+offset,admin,undefined,'admin');
      assert.equal(response.status,200);
      return {total:response.payload.total,ids:response.payload.items.map(row=>row.id),
        states:response.payload.items.map(row=>row.state)};
    };
    for(let index=0;index<50;index++) await startAndStop();
    const oldestId=ids[0];
    const oldestDetail=await api('GET','/v1/task-runs/'+oldestId,admin,undefined,'admin');
    assert.equal(oldestDetail.status,200);
    assert.equal(oldestDetail.payload.state,'aborted');
    const link='/cockpit/chat/'+oldestDetail.payload.conversation_id;
    assert.ok(oldestDetail.payload.conversation_id,'An openable offline run must have its own conversation');
    const inspect = async (total,control) => withAdminPage(owner,async page=>{
      const pending=page.waitForResponse(response=>new URL(response.url()).pathname===task+'/runs' &&
        response.request().method()==='GET');
      await page.goto(new URL('/cockpit/tasks/'+created.payload.id,base).href);
      await page.getByRole('tab',{name:'Runs',exact:true}).click();
      const response=await pending;
      const payload=await response.json();
      http.push({method:'GET',path:task+'/runs',status:response.status(),code:payload.code,actor:'owner-browser',
        traceId:response.headers()['x-trace-id'],observedAt:new Date().toISOString()});
      const table=page.locator('[data-sk-collection-id="task-runs"][data-sk-state="ready"]');
      await table.waitFor();
      const rows=table.getByTestId(/^task-runs-row-[0-9]+$/);
      const summary=page.getByText(total+' runs',{exact:true}).first();
      await summary.waitFor();
      const rowCount=await rows.count();
      const pageControl=page.getByRole('button',{name:/^(next(?: page)?|load more|show more|2)$/i})
        .or(page.getByRole('link',{name:/^(next(?: page)?|load more|show more|2)$/i}));
      const pageControls=await pageControl.count();
      let oldestHref=null;
      if(control || payload.items.some(row=>row.id===oldestId) || pageControls===1){
        if (!control && !payload.items.some(row=>row.id===oldestId)) await pageControl.click();
        await rows.last().click();
        await page.getByTestId('task-run-sheet').waitFor();
        const open=page.getByTestId('task-run-open');
        if (await open.isVisible()) oldestHref=new URL(await open.getAttribute('href'),base).pathname;
      }
      await page.screenshot({path:'evidence/task-history-'+total+'-after-action.png'});
      return {rowCount,summary:await summary.textContent(),received:payload.items.map(row=>row.id),
        browserStatus:response.status(),browserTotal:payload.total,requestedLimit:new URL(response.url()).searchParams.get('limit'),
        pageControls,oldestHref};
    });
    const first=await read(50,0);
    const control=await inspect(50,true);
    assert.deepEqual(first.ids,[...ids].reverse());
    assert.equal(control.browserStatus,200);
    assert.equal(control.rowCount,50);
    assert.equal(control.oldestHref,link);
    await startAndStop();
    const browser=await inspect(51,false);
    const pageOne=await read(50,0);
    const pageTwo=await read(50,50);
    const reread=await api('GET','/v1/task-runs/'+oldestId,admin,undefined,'admin');
    assert.equal(reread.status,200);
    assert.equal(reread.payload.conversation_id,oldestDetail.payload.conversation_id);
    Object.assign(goal.observed,{taskId:created.payload.id,ids,oldestId,control,browser,pageOne,pageTwo,
      oldestAfter:{status:reread.status,state:reread.payload.state,conversation:reread.payload.conversation_id}});
    verifyEngineLog();
    const persisted=pageOne.total===51 && pageTwo.total===51 &&
      new Set([...pageOne.ids,...pageTwo.ids]).size===51 && pageTwo.ids.includes(oldestId);
    goal.result=persisted && browser.browserStatus===200 && browser.oldestHref===link ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'due-while-open') {
    const due=new Date(Math.ceil((Date.now()+45000)/1000)*1000);
    const definition=template('Due while waiting',['count-north'],5);
    definition.schedule_run_at=due.toISOString();
    definition.schedule_timezone='UTC';
    const saved=await api('POST','/v1/tasks',owner,definition,'owner');
    assert.equal(saved.status,201);
    const task='/v1/tasks/'+saved.payload.id;
    await withAdminPage(admin,async page => {
      await page.goto(new URL('/cockpit/tasks/'+saved.payload.id,base).href);
      await page.getByTestId('task-strip-allow').click();
      const [granted]=await Promise.all([
        page.waitForResponse(response=>new URL(response.url()).pathname===task+'/grants' &&
          response.request().method()==='POST'),
        page.getByTestId('task-grant-confirm').click(),
      ]);
      assert.equal(granted.status(),201);
      http.push({method:'POST',path:task+'/grants',status:granted.status(),actor:'admin-browser',
        traceId:granted.headers()['x-trace-id'],observedAt:new Date().toISOString()});
    });
    const readRuns=async () => {
      const response=await api('GET',task+'/runs',admin,undefined,'admin');
      assert.equal(response.status,200);
      return response.payload.items.map(({id,state,trigger,waiting_reason})=>({id,state,trigger,reason:waiting_reason}));
    };
    const readHistory=async () => {
      const response=await api('GET',task+'/schedule-occurrences',admin,undefined,'admin');
      assert.equal(response.status,200);
      return response.payload.items.map(({due_at,state,reason_code,task_run_id})=>
        ({dueAt:due_at,state,reason:reason_code,runId:task_run_id}));
    };
    const initial=await readRuns();
    assert.deepEqual(initial,[]);
    const start=await api('POST',task+'/runs',owner,undefined,'owner');
    assert.equal(start.status,201);
    const firstId=start.payload.id;
    const firstPath='/v1/task-runs/'+firstId;
    const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
    let original;
    do {
      const batch=await readRuns();
      original=batch.find(row=>row.id===firstId);
      if (original?.state==='waiting') break;
      await wait(800);
    } while(Date.now()<due.getTime());
    assert.equal(original?.reason,'no_progress','Manual run must be independently waiting before the due time');
    assert.ok(Date.now()<due.getTime(),'Manual waiting control was reached before the scheduled time');
    const conflict=await api('POST',task+'/runs',owner,undefined,'owner');
    const conflictRead=await readRuns();
    await wait(Math.max(0,due.getTime()-Date.now()));
    let during, held;
    const heldDeadline=Date.now()+30000;
    do {
      during=await readRuns();
      held=await readHistory();
      if (held.some(row=>row.reason==='previous_run_active') || during.length>1) break;
      await wait(1500);
    } while(Date.now()<heldDeadline);
    await withAdminPage(admin,async page => {
      await page.goto(new URL('/cockpit/tasks/'+saved.payload.id,base).href);
      await page.getByTestId('detail-tasks').waitFor();
      await page.screenshot({path:'evidence/task-due-while-waiting.png'});
    });
    const stop=await api('POST',firstPath+'/abort',owner,undefined,'owner');
    let after, history, next;
    const catchUpDeadline=Date.now()+65000;
    do {
      after=await readRuns();
      history=await readHistory();
      next=after.find(row=>row.id!==firstId);
      if (after.find(row=>row.id===firstId)?.state==='aborted' && history.some(row=>row.runId===next?.id)) break;
      await wait(1500);
    } while(Date.now()<catchUpDeadline);
    await withAdminPage(admin,async page => {
      await page.goto(new URL('/cockpit/tasks/'+saved.payload.id,base).href);
      await page.getByRole('tab',{name:'Schedule',exact:true}).click();
      await page.getByTestId('schedule-history').waitFor();
      await page.screenshot({path:'evidence/task-due-after-stop.png'});
    });
    const blockedReason=held.find(row=>row.dueAt===due.toISOString() && row.reason==='previous_run_active');
    const recovered=history.find(row=>row.dueAt===due.toISOString() && row.runId===next?.id && /^ran/.test(row.state));
    Object.assign(goal.observed,{due:due.toISOString(),firstId,original,conflict:{status:conflict.status,
      reason:conflict.payload.code},conflictRead,during,held,stop:{status:stop.status,reason:stop.payload.code},
      after,history,next});
    verifyEngineLog();
    goal.result=conflict.status===409 && conflict.payload.code==='previous_run_active' && conflictRead.length===1 &&
      during.length===1 && during[0].id===firstId && during[0].state==='waiting' && Boolean(blockedReason) &&
      stop.status===200 && after.length===2 && after.find(row=>row.id===firstId)?.state==='aborted' &&
      next?.trigger==='once' && Boolean(recovered) ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'civil-time') {
    const zone='Europe/Berlin';
    const format = new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'short',timeStyle:'short'});
    const observe = async (label,text,windowMs) => withAdminPage(owner,async page => {
      await page.goto(new URL('/cockpit/tasks',base).href);
      await page.getByTestId('tasks-new').click();
      const taskGoal='Inspect civil time fixture '+label;
      await page.locator('#task-form-goal').fill(taskGoal);
      await page.locator('#task-form-done-when').fill('Retain the exact selected civil time.');
      await page.getByTestId('task-form-more-toggle').click();
      await page.getByTestId('task-schedule-option-once').click();
      const picker=page.getByTestId('task-schedule-zone');
      await picker.click();
      await page.getByTestId('task-schedule-zone-search').fill('Berlin');
      await page.locator('[data-testid="task-schedule-zone-option"][data-zone="Europe/Berlin"]').click();
      const field=page.getByTestId('task-schedule-run-at');
      await field.fill(text);
      await field.press('Tab');
      const dialog=page.getByRole('dialog');
      const previewLocator=page.getByTestId('task-schedule-preview');
      const preview=await previewLocator.isVisible()?await previewLocator.innerText():null;
      const row={entered:text,enteredField:await field.inputValue(),preview,selectedZone:await picker.innerText()};
      await page.screenshot({path:'evidence/civil-time-'+label+'-before-save.png'});
      const save=dialog.locator('button[type=submit]');
      row.saveEnabled=await save.isEnabled();
      if (row.saveEnabled) {
        const receipt=page.waitForResponse(response=>new URL(response.url()).pathname==='/v1/tasks' &&
          response.request().method()==='POST',{timeout:windowMs}).catch(()=>null);
        await save.click();
        const response=await receipt;
        if (response) {
          const payload=await response.json();
          const request=response.request().postDataJSON();
          const path='/v1/tasks';
          http.push({method:'POST',path,status:response.status(),code:payload.code,
            actor:'owner-browser',traceId:response.headers()['x-trace-id'],observedAt:new Date().toISOString()});
          row.post={status:response.status(),reason:payload.code,zone:request.schedule_timezone,instant:request.schedule_run_at};
          if (response.status()===201) {
            row.id=payload.id;
            const read=await readTask(payload.id);
            row.read={zone:read.schedule_timezone,instant:read.schedule_run_at,next:read.next_start_at,
              local:format.format(new Date(read.schedule_run_at))};
            await page.goto(new URL('/cockpit/tasks/'+payload.id,base).href);
            await page.getByTestId('task-menu').click();
            await page.getByTestId('task-menu-edit').click();
            await page.getByTestId('task-form-more-toggle').click();
            row.reopened=await page.getByTestId('task-schedule-run-at').inputValue();
          }
        }
      }
      row.after=await dialog.isVisible()?await dialog.innerText():null;
      await page.screenshot({path:'evidence/civil-time-'+label+'-after-save.png'});
      const inventory=await api('GET','/v1/tasks',admin,undefined,'admin');
      assert.equal(inventory.status,200);
      row.inventory=inventory.payload.items.filter(task=>task.goal===taskGoal).map(task=>task.id);
      return row;
    });
    const valid=await observe('control','03/28/2027, 03:30',12000);
    assert.equal(valid.post?.status,201);
    assert.equal(valid.read?.zone,zone);
    assert.equal(valid.read?.instant,'2027-03-28T01:30:00.000Z');
    assert.equal(valid.read?.next,valid.read.instant);
    assert.match(valid.reopened,/0?3:30/);
    assert.deepEqual(valid.inventory,[valid.id]);
    const gap=await observe('gap','03/28/2027, 02:30',4000);
    const invalid=await api('POST','/v1/tasks',owner,{
      ...template('Invalid zone refusal control',['count-north'],5),
      schedule_timezone:'Europe/InvalidFixture',schedule_cron:'30 2 * * *',
    },'owner');
    const inventory=await api('GET','/v1/tasks',admin,undefined,'admin');
    assert.equal(inventory.status,200);
    assert.equal(invalid.status,400,'Engine must refuse the separate invalid zone control');
    assert.ok(invalid.payload.code,'Engine error reason is required');
    assert.ok(!inventory.payload.items.some(row=>row.name==='Invalid zone refusal control'));
    Object.assign(goal.observed,{zone,valid,gap,engineNegative:{status:invalid.status,reason:invalid.payload.code}});
    verifyEngineLog();
    const refusal=Boolean(gap.post?.reason) || /invalid|does not exist|choose another|different time/i.test(gap.after ?? '');
    goal.result=!gap.inventory.length && refusal ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'workflow-binding-cap') {
    const workflowIds = [];
    for (let index = 1; index <= 21; index++) {
      const draft = await api('POST','/v1/workflows/drafts',admin,{definition:{
        name:'Synthetic stock check '+index, slug:'qa-stock-check-'+index,
        steps:[{id:'count',kind:'transform',language:'javascript',expression:'return {total: 5};'}],
        output_transform:'$scope.count.data',tool_effect:'read',
        input_schema:{type:'object',properties:{}},
      }},'admin');
      assert.equal(draft.status,201);
      assert.match(draft.payload.workflow_id,/^[a-f0-9-]{36}$/);
      workflowIds.push(draft.payload.workflow_id);
    }
    assert.equal(new Set(workflowIds).size,21);
    const definition = count => {
      const task = template('Stock check binding boundary',['count']);
      task.bindings.workflow_ids = workflowIds.slice(0,count);
      return task;
    };
    const created = await api('POST','/v1/tasks',owner,definition(19),'owner');
    assert.equal(created.status,201,'Positive control with nineteen bindings');
    const path = '/v1/tasks/'+created.payload.id;
    const snapshot = async () => {
      const result = await readTask(created.payload.id);
      return {revision:result.revision, workflowIds:result.bindings.workflow_ids};
    };
    const before = await snapshot();
    assert.deepEqual([...before.workflowIds].sort(),workflowIds.slice(0,19).sort());
    const atLimit = await api('PUT',path,owner,{...definition(20),expected_revision:before.revision},'owner');
    const saved = await snapshot();
    const accepted = atLimit.status === 200 && saved.revision === before.revision+1 &&
      JSON.stringify([...saved.workflowIds].sort()) === JSON.stringify(workflowIds.slice(0,20).sort());
    Object.assign(goal.observed,{before,requestedWorkflowIds:workflowIds,atLimit:{status:atLimit.status,code:atLimit.payload.code,saved}});
    if (!accepted) {
      verifyEngineLog();
      goal.result = 'failed';
      return;
    }
    const aboveLimit = await api('PUT',path,owner,{...definition(21),expected_revision:saved.revision},'owner');
    const after = await snapshot();
    const runs = await api('GET',path+'/runs',admin,undefined,'admin');
    assert.equal(runs.status,200);
    Object.assign(goal.observed,{aboveLimit:{status:aboveLimit.status,code:aboveLimit.payload.code,after},runCount:runs.payload.total});
    verifyEngineLog();
    const unchanged = after.revision === saved.revision &&
      JSON.stringify([...after.workflowIds].sort()) === JSON.stringify([...saved.workflowIds].sort());
    goal.result = aboveLimit.status === 400 && aboveLimit.payload.code === 'bad_request' &&
      unchanged && runs.payload.total === 0 ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'shared-grant') {
    const draft = await api('POST','/v1/workflows/drafts',admin,{definition:{
      name:'Shared synthetic inventory approval',slug:'shared-synthetic-inventory',
      steps:[{id:'count',kind:'transform',language:'javascript',expression:'return {total: 5};'}],
      output_transform:'$scope.count.data',tool_effect:'read',input_schema:{type:'object',properties:{}},
    }},'admin');
    assert.equal(draft.status,201);
    const workflowId=draft.payload.workflow_id;
    const version=draft.payload.version_id;
    const workflow='/v1/workflows/'+workflowId;
    const preview=await api('GET',workflow+'/versions/'+version+'/authority-preview?environment=dev',admin,undefined,'admin');
    assert.equal(preview.status,200);
    const action = async (page,path,click) => {
      const pending = page.waitForResponse(response => new URL(response.url()).pathname===path &&
        response.request().method()==='POST');
      await click();
      const response = await pending;
      const payload = await response.json();
      http.push({method:'POST',path,status:response.status(),code:payload.code,actor:'admin-browser',
        traceId:response.headers()['x-trace-id'],observedAt:new Date().toISOString()});
      return {status:response.status(),payload};
    };
    await withAdminPage(admin, async page => {
      const activated = await action(page,workflow+'/activate-draft',() =>
        page.evaluate(async({workflow,version,digest}) => {
          const session=await (await fetch('/v1/cockpit/bootstrap')).json();
          await fetch(workflow+'/activate-draft',{method:'POST',
            headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
            body:JSON.stringify({workflow_version_id:version,expected_current_version_id:null,
              execution_environment:'dev',expected_manifest_digest:digest}),
          });
        },{workflow,version,digest:preview.payload.digest}));
      assert.equal(activated.status,200);
      const create = async name => {
        const definition=template(name,['count-north'],5);
        definition.bindings.workflow_ids=[workflowId];
        definition.schedule_cron='0 11 * * *';
        definition.schedule_timezone='UTC';
        const saved=await api('POST','/v1/tasks',owner,definition,'owner');
        assert.equal(saved.status,201);
        return '/v1/tasks/'+saved.payload.id;
      };
      const first=await create('First shared approval task');
      const second=await create('Second shared approval task');
      const authorities=async () => {
        const list=await api('GET',workflow+'/execution-authorities',admin,undefined,'admin');
        assert.equal(list.status,200);
        return list.payload.items;
      };
      const liveGrant = async route => {
        const read=await api('GET',route+'/grants',owner,undefined,'owner');
        assert.equal(read.status,200);
        return read.payload.items.find(row=>!row.revoked_at)?.id ?? null;
      };
      const grant = async route => {
        await page.goto(new URL('/cockpit'+route.slice(3),base).href);
        await page.getByTestId('task-strip-allow').click();
        const added=await action(page,route+'/grants',() => page.getByTestId('task-grant-confirm').click());
        assert.equal(added.status,201);
        const id=await liveGrant(route);
        assert.ok(id);
        return id;
      };
      const revoke = async (route,id) => {
        await page.goto(new URL('/cockpit'+route.slice(3),base).href);
        await page.getByRole('tab',{name:'Permissions',exact:true}).click();
        await page.getByTestId('task-permissions-revoke').click();
        return action(page,route+'/grants/'+id+'/revoke',() =>
          page.getByTestId('task-permissions-revoke-dialog').getByRole('button',{name:'Revoke',exact:true}).click());
      };
      const perform = async authority => {
        const dispatch=await api('POST','/v1/executions',owner,
          {source:'saved',workflow_id:workflowId,input:{},execution_authority_id:authority},'owner');
        const result={status:dispatch.status,reason:dispatch.payload.code,executionId:dispatch.payload.execution_id,
          output:dispatch.payload.output};
        if (result.executionId) {
          const read=await api('GET','/v1/executions/'+result.executionId,admin,undefined,'admin');
          assert.equal(read.status,200);
          result.read={status:read.payload.status,authority:read.payload.execution_authority_id};
        }
        return result;
      };
      const before=await authorities();
      assert.equal(before.length,0,'The fixture must start without approvals');
      const firstGrant=await grant(first);
      const firstAuthorities=await authorities();
      assert.equal(firstAuthorities.length,1);
      const authority=firstAuthorities[0].id;
      const standaloneControl=await perform(authority);
      assert.equal(standaloneControl.read?.status,'succeeded');
      assert.deepEqual(standaloneControl.output,{total:5});
      const secondGrant=await grant(second);
      const afterSecond=await authorities();
      const firstRevoke=await revoke(first,firstGrant);
      const secondGrantAfterFirst=await liveGrant(second);
      const afterFirstRevoke=await authorities();
      const standaloneAfterFirst=await perform(authority);
      const lastRevoke=await revoke(second,secondGrant);
      const lastLiveGrant=await liveGrant(second);
      const afterLastRevoke=await authorities();
      const standaloneAfterLast=await perform(authority);
      const inventory=await api('GET','/v1/executions?workflow_id='+workflowId,admin,undefined,'admin');
      assert.equal(inventory.status,200);
      await page.screenshot({path:'evidence/shared-approval-after-last-revocation.png'});
      const compact = rows => rows.map(row=>({id:row.id,revokedAt:row.revoked_at ?? null}));
      Object.assign(goal.observed,{workflowId,firstGrant,secondGrant,authority,standaloneControl,
        firstRevoke:{status:firstRevoke.status,code:firstRevoke.payload.code},
        lastRevoke:{status:lastRevoke.status,code:lastRevoke.payload.code},
        secondGrantAfterFirst,lastLiveGrant,
        afterSecond:compact(afterSecond),afterFirstRevoke:compact(afterFirstRevoke),
        afterLastRevoke:compact(afterLastRevoke),standaloneAfterFirst,standaloneAfterLast,
        inventory:inventory.payload.items.map(row=>row.id)});
    });
    verifyEngineLog();
    const row=goal.observed;
    const executed=[row.standaloneControl,row.standaloneAfterFirst].filter(run=>run.executionId && run.read?.status==='succeeded');
    verifyWorkflowLifecycle(executed.map(run=>run.executionId));
    goal.result=row.afterSecond.length===1 && row.afterSecond[0].id===row.authority &&
      row.firstRevoke.status===200 && row.lastRevoke.status===200 && !row.lastLiveGrant &&
      row.secondGrantAfterFirst===row.secondGrant &&
      row.standaloneAfterFirst.read?.status==='succeeded' && row.standaloneAfterFirst.read.authority===row.authority &&
      row.standaloneAfterFirst.output?.total===5 &&
      row.standaloneAfterLast.status===409 && row.standaloneAfterLast.reason==='execution_authority_unavailable' &&
      !row.standaloneAfterLast.executionId && row.inventory.length===2 ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'budget-label') {
    const settingsActor = await api('POST','/v1/identity/api-keys',bootstrap.api_key,
      {owner_kind:'user',owner_id:bootstrap.user_id,name:'Disposable priced fixture operator'},'bootstrap');
    assert.equal(settingsActor.status,201);
    const operator = settingsActor.payload.plaintext_key;
    const configured = await api('PUT','/v1/settings/llm.model?tenant='+bootstrap.tenant_id,
      operator,{value:'gpt-4.1-mini'},'operator');
    assert.equal(configured.status,200);
    const settings = await api('GET','/v1/settings',operator,undefined,'operator');
    assert.equal(settings.status,200);
    let revisionApplied = false;
    for (let attempt=0;attempt<50;attempt++) {
      revisionApplied = readFileSync('engine.private.log','utf8').split('\n').some(line => {
        try {
          const event=JSON.parse(line);
          return event.action==='revision.applied' && event.revision===settings.payload.active_revision;
        } catch { return false; }
      });
      if (revisionApplied) break;
      await new Promise(resolve => setTimeout(resolve,300));
    }
    assert.ok(revisionApplied,'Priced provider model revision must be active');
    const budgetPath = '/v1/workspace/spend-limit';
    const baseline = await api('PUT',budgetPath,admin,{limit_usd:20},'admin');
    assert.equal(baseline.status,200);
    assert.equal(baseline.payload.spent_usd,0);
    async function waitRun(item, reason) {
      for (let attempt=0;attempt<75;attempt++) {
        const reply = await api('GET','/v1/task-runs/'+item.runId,admin,undefined,'admin');
        assert.equal(reply.status,200);
        if (reply.payload.waiting_reason===reason)
          return {id:reply.payload.id,state:reply.payload.state,reason,turns:reply.payload.turns_used};
        await new Promise(resolve => setTimeout(resolve,700));
      }
      throw new Error('No persisted ' + reason + ' wait within the fixture window');
    }
    function cliRuns(item,name) {
      const invocation = {name,method:'GET',route:'/v1/tasks/'+item.taskId+'/runs',start:new Date().toISOString()};
      const command = spawnSync(process.env.QA_TASK_CLI,['tasks','runs',item.taskId],{
        encoding:'utf8',timeout:20000,env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',
        SUBKIT_ENGINE_URL:base.href,SUBKIT_API_KEY:owner,NO_COLOR:'1',NO_UPDATE_CHECK:'1'},
      });
      assert.equal(command.error,undefined);
      invocation.end = new Date().toISOString();
      invocation.exit = command.status;
      invocation.text = String(command.stdout).replaceAll(base.origin,'[engine]');
      invocation.asksOwner = invocation.text.includes('Answer in the Cockpit:');
      cliWindows.push(invocation);
      return invocation;
    }
    const cliSha = sha(readFileSync(process.env.QA_TASK_CLI));
    const provenance = JSON.parse(readFileSync('evidence/release.json','utf8'));
    assert.equal(cliSha,provenance.asset_digests['subkit-linux-x64'].replace(/^sha256:/,''));
    const ids=['count-north','verify-south'];
    const control = await openPlan('Task needing human progress',ids);
    const human = await waitRun(control,'no_progress');
    const humanCli = cliRuns(control,'human-actionable');
    const budget = await api('GET',budgetPath,admin,undefined,'admin');
    assert.equal(budget.status,200);
    goal.observed.calibration = {spent:budget.payload.spent_usd,run:human};
    assert.ok(budget.payload.spent_usd > 0,'Synthetic calibration must produce observable estimated spend');
    const limit = await api('PUT',budgetPath,admin,{limit_usd:budget.payload.spent_usd/2},'admin');
    assert.equal(limit.status,200);
    assert.equal(limit.payload.state,'reached');
    const blocked = await openPlan('Task held by monthly allowance',ids);
    const automatic = await waitRun(blocked,'budget');
    const automaticCli = cliRuns(blocked,'budget-waiting');
    await withAdminPage(admin,async page => {
      await page.goto(new URL('/cockpit/tasks/'+blocked.taskId,base).href);
      const allowance = page.getByText('The run is waiting for AI allowance and continues on its own once allowance is available again. It ends at its time limit.',{exact:true});
      await allowance.waitFor();
      goal.observed.cockpit = await allowance.innerText();
      await page.screenshot({path:'evidence/task-budget-wait-after-start.png'});
    });
    Object.assign(goal.observed,{cliSha,human,humanCli,automatic,automaticCli,limit:limit.payload.limit_usd});
    verifyEngineLog();
    const readsCorrect = [humanCli,automaticCli].every(command => command.exit===0 && command.engine.length===1 && command.engine[0].status===200);
    goal.result = readsCorrect && humanCli.asksOwner && !automaticCli.asksOwner &&
      human.state==='waiting' && automatic.state==='waiting' ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'cli-unicode') {
    const doc = await api('GET','/openapi.json',admin,undefined,'admin');
    assert.equal(doc.status,200);
    const post = doc.payload.paths['/v1/tasks'].post;
    const bodySchema = lookup(doc.payload,post.requestBody.content['application/json'].schema);
    const limit = lookup(doc.payload,bodySchema.properties.done_when).maxLength;
    assert.equal(limit,2000);
    const text = (count,char) => 'Inventory completion: '+char.repeat(count-'Inventory completion: '.length);
    const ascii = {...template('CLI ASCII control',['count-north'],10),done_when:text(limit,'A')};
    const unicode = {...template('Unicode file comparison',['count-north'],10),done_when:text(limit,'𐍈')};
    const over = {...template('Oversized condition refused',['count-north'],10),done_when:text(limit+1,'A')};
    const executable = process.env.QA_TASK_CLI;
    assert.ok(executable);
    const cliSha = sha(readFileSync(executable));
    const signed = JSON.parse(readFileSync('evidence/release.json','utf8'));
    assert.equal(cliSha,signed.asset_digests['subkit-linux-x64'].replace(/^sha256:/,''));
    function launch(name,definition) {
      const path = name+'.json';
      const bytes = JSON.stringify(definition)+'\n';
      writeFileSync(path,bytes);
      const invocation = {name,start:new Date().toISOString(),fileSha:sha(bytes),
        characters:Array.from(definition.done_when).length,utf16Units:definition.done_when.length};
      const command = spawnSync(executable,['tasks','create','--file',path,'--json'],{
        encoding:'utf8',timeout:20000,env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',
        SUBKIT_ENGINE_URL:base.href,SUBKIT_API_KEY:owner,NO_COLOR:'1',NO_UPDATE_CHECK:'1'},
      });
      assert.equal(command.error,undefined);
      invocation.end = new Date().toISOString();
      invocation.exit = command.status;
      let output;
      try { output = JSON.parse(command.stdout); } catch { output = {}; }
      invocation.taskId = output.id;
      if (output.done_when) invocation.doneWhenSha = sha(output.done_when);
      invocation.refusal = [command.stdout,command.stderr].join('\n').split('\n')
        .filter(line => line.includes('done_when') && line.includes('2000')).map(line => line.trim());
      cliWindows.push(invocation);
      return invocation;
    }
    const cliAscii = launch('ascii',ascii);
    const asciiRead = cliAscii.taskId ? await readTask(cliAscii.taskId) : null;
    const cliUnicode = launch('unicode',unicode);
    const beforeHttp = await api('GET','/v1/tasks',admin,undefined,'admin');
    assert.equal(beforeHttp.status,200);
    const httpUnicode = await api('POST','/v1/tasks',owner,JSON.parse(readFileSync('unicode.json','utf8')),'owner');
    const unicodeRead = httpUnicode.payload.id ? await readTask(httpUnicode.payload.id) : null;
    const cliOver = launch('over-limit',over);
    const httpOver = await api('POST','/v1/tasks',owner,over,'owner');
    const after = await api('GET','/v1/tasks',admin,undefined,'admin');
    assert.equal(after.status,200);
    goal.observed = {cliSha,cliAscii,cliUnicode,cliOver,
      asciiReadSha:asciiRead && sha(asciiRead.done_when),unicodeReadSha:unicodeRead && sha(unicodeRead.done_when),
      unicodeDefinitionSha:sha(unicode.done_when),
      httpUnicode:httpUnicode.status,httpOver:{status:httpOver.status,code:httpOver.payload.code,
        reason:httpOver.payload.details?.fieldErrors?.done_when},
      unicodeBeforeHttp:beforeHttp.payload.items.filter(task=>task.name===unicode.name).map(task=>task.id),
      oversizedPersisted:after.payload.items.some(task=>task.name===over.name)};
    if (unicodeRead) goal.observed.cockpit = await capture(admin,unicodeRead,sha(unicode.done_when));
    verifyEngineLog();
    const fixedControls = cliAscii.exit===0 && cliAscii.engine.length===1 && cliAscii.engine[0].status===201 &&
      asciiRead && sha(asciiRead.done_when)===sha(ascii.done_when) && httpUnicode.status===201 &&
      unicodeRead && sha(unicodeRead.done_when)===sha(unicode.done_when) &&
      goal.observed.cockpit?.renderedSha===sha(unicode.done_when) && httpOver.status===400 &&
      httpOver.payload.code==='bad_request' && httpOver.payload.details?.fieldErrors?.done_when?.length>0 &&
      !goal.observed.oversizedPersisted && cliOver.exit!==0 && cliOver.engine.length===0;
    const sameUnicodeEffect = cliUnicode.exit===0 && cliUnicode.engine.length===1 && cliUnicode.engine[0].status===201 &&
      cliUnicode.doneWhenSha===sha(unicode.done_when) && goal.observed.unicodeBeforeHttp.includes(cliUnicode.taskId);
    goal.result = fixedControls && sameUnicodeEffect ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'cadence') {
    const date = new Date();
    const nextMonth = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1));
    const dayNumbers = [1,3,5,6];
    const hours = [0,2,4,6,8,10,12,14,16,18,20,23];
    const minutes = [0,16,32,50];
    const irregular = [minutes.join(','),hours.join(','),dayNumbers.join(','),nextMonth.getUTCMonth()+1,'*'].join(' ');
    const dates = dayNumbers.flatMap(day => hours.flatMap(hour => minutes.map(minute =>
      Date.UTC(nextMonth.getUTCFullYear(),nextMonth.getUTCMonth(),day,hour,minute))));
    const gaps = dates.slice(1).map((time,index) => (time-dates[index])/60000);
    const index = gaps.findIndex(gap => gap < 15);
    assert.equal(index,143);
    assert.equal(gaps[index],10);
    const definition = {...template('Irregular stock schedule',['count-north'],10),
      schedule_timezone:'Etc/UTC',schedule_cron:'0 17 * * *'};
    const created = await api('POST','/v1/tasks',owner,definition,'owner');
    assert.equal(created.status,201);
    const target = created.payload.id;
    const edit = cron => api('PUT','/v1/tasks/'+target,owner,
      {...definition,schedule_cron:cron,expected_revision:created.payload.revision},'owner');
    const control = await edit('0,10 2 * * *');
    const afterControl = await readTask(target);
    const probe = await edit(irregular);
    const afterProbe = await readTask(target);
    const history = await api('GET','/v1/tasks/'+target+'/runs',admin,undefined,'admin');
    assert.equal(history.status,200);
    goal.observed = {control:{status:control.status,code:control.payload.code,
        cron:afterControl.schedule_cron,revision:afterControl.revision},
      proof:{from:new Date(dates[index]).toISOString(),to:new Date(dates[index+1]).toISOString(),
        precedingIntervals:index,shortGapMinutes:gaps[index]},
      probe:{status:probe.status,code:probe.payload.code,cron:afterProbe.schedule_cron,revision:afterProbe.revision},
      runCount:history.payload.total,irregular};
    await withAdminPage(admin,async page => {
      await page.goto(new URL('/cockpit/tasks/'+target,base).href);
      await page.getByRole('tab',{name:'Schedule',exact:true}).click();
      const rhythm = page.getByTestId('task-schedule-rhythm');
      await rhythm.waitFor();
      goal.observed.cockpitRhythm = await rhythm.innerText();
      await page.screenshot({path:'evidence/task-cadence-after-save.png'});
    });
    verifyEngineLog();
    goal.result = control.status === 400 && control.payload.code === 'cron_too_frequent' &&
      afterControl.revision === created.payload.revision && afterControl.schedule_cron === definition.schedule_cron &&
      probe.status === 400 && probe.payload.code === 'cron_too_frequent' &&
      afterProbe.revision === created.payload.revision && afterProbe.schedule_cron === definition.schedule_cron &&
      history.payload.total === 0 ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'demotion') {
    const item = await openPlan('Private warehouse run',['count-north','verify-south']);
    const conversationPath = '/v1/conversations/'+item.conversationId;
    const marker = 'UNAUTHORIZED-SYNTHETIC-MESSAGE-CONTROL';
    let freshOwner;
    for (let attempt=0; attempt<30; attempt++) {
      freshOwner = await api('GET',conversationPath,owner,undefined,'owner');
      assert.equal(freshOwner.status,200);
      if (freshOwner.payload.messages.some(message => message.role === 'assistant')) break;
      await new Promise(resolve => setTimeout(resolve,700));
    }
    assert.ok(freshOwner.payload.messages.some(message => message.role === 'assistant'),
      'Owner must have persisted task conversation content to protect');
    goal.observed.target = {taskId:item.taskId,runId:item.runId,conversationId:item.conversationId,
      ownerMessageIds:freshOwner.payload.messages.map(message => message.id)};
    await withAdminPage(admin,async page => {
      const browserCall = async (method,path,csrf,body) => {
        const result = await page.evaluate(async ({method,path,csrf,body}) => {
          const response = await fetch(path,{method,cache:'no-store',
            headers:{'Content-Type':'application/json',...(csrf && {'x-subkit-csrf':csrf})},
            ...(body && {body:JSON.stringify(body)})});
          const payload = await response.json();
          return {status:response.status,payload,traceId:response.headers.get('x-trace-id')};
        },{method,path,csrf,body});
        http.push({method,path,status:result.status,code:result.payload.code,actor:'same_browser_session',
          traceId:result.traceId,observedAt:new Date().toISOString()});
        return result;
      };
      const viewBefore = await browserCall('GET',conversationPath);
      const sessionBefore = await browserCall('GET','/v1/cockpit/bootstrap');
      assert.equal(viewBefore.status,200);
      assert.equal(sessionBefore.status,200);
      assert.ok(sessionBefore.payload.csrf_token);
      const userId = actorIds.get('criterion-admin');
      const changed = await api('PATCH','/v1/identity/users/'+userId,bootstrap,{role:'member'},'independent_admin');
      assert.equal(changed.status,200);
      assert.equal(changed.payload.role,'member');
      const currentSession = await browserCall('GET','/v1/cockpit/bootstrap');
      assert.equal(currentSession.status,200,'The same browser session must remain signed in as a member');
      assert.equal(currentSession.payload.principal.id,sessionBefore.payload.principal.id);
      const missingPath = '/v1/conversations/00000000-0000-4000-8000-00000000dead';
      const missing = await browserCall('GET',missingPath);
      const after = await browserCall('GET',conversationPath);
      const write = await browserCall('POST',conversationPath+'/messages',currentSession.payload.csrf_token,
        {message:marker});
      goal.observed.browser = {beforeRead:viewBefore.status,role:changed.payload.role,
        samePrincipal:true,sessionStatus:currentSession.status,
        missing:{status:missing.status,code:missing.payload.code},afterRead:{status:after.status,code:after.payload.code},
        write:{status:write.status,code:write.payload.code}};
      await page.goto(new URL('/cockpit/chat/'+item.conversationId,base).href);
      const blocked = page.getByText('This conversation does not exist or you have no access to it',{exact:true});
      const blank = page.getByText('Start a conversation or pick a suggestion.',{exact:true});
      await blocked.or(blank).first().waitFor();
      goal.observed.browser.renderedAs = await blocked.isVisible() ? 'denied conversation' : 'empty chat';
      await page.screenshot({path:'evidence/task-conversation-after-demotion.png'});
    });
    const ownerAfter = await api('GET',conversationPath,owner,undefined,'owner');
    goal.observed.owner = {status:ownerAfter.status,
      stillHasOriginal:goal.observed.target.ownerMessageIds.every(id =>
        ownerAfter.payload.messages?.some(message => message.id === id)),
      declinedMarkerPersisted:JSON.stringify(ownerAfter.payload.messages ?? []).includes(marker)};
    verifyEngineLog();
    const {browser,owner:ownerRead} = goal.observed;
    goal.result = browser.missing.status === 404 && browser.afterRead.status === 404 &&
      browser.afterRead.code === browser.missing.code && browser.write.status === 403 &&
      browser.write.code === 'task_run_write_forbidden' && ownerRead.status === 200 &&
      ownerRead.stillHasOriginal && !ownerRead.declinedMarkerPersisted ? 'passed' : 'failed';
    return;
  }
  if (scenario === 'progress') {
    const ids = ['count-north','verify-south'];
    const cases = [await openPlan('Two checks with seven rounds',ids,7),
      await openPlan('Two checks with thirteen rounds',ids,13)];
    await withAdminPage(admin,async page => {
      for (const item of cases) {
        await page.goto(new URL('/cockpit/tasks/'+item.taskId,base).href);
        const steps = page.getByTestId('task-steps');
        const progress = page.getByTestId('task-work-steps');
        await steps.waitFor();
        await progress.waitFor();
        item.cockpitSteps = await steps.innerText();
        item.cockpitProgress = await progress.innerText();
        item.workStepTotal = Number(/of (\d+) work steps/.exec(item.cockpitProgress)?.[1]) || null;
        await page.screenshot({path:'evidence/task-progress-after-start-'+item.roundBudget+'.png'});
      }
    });
    goal.observed.cases = cases;
    verifyEngineLog();
    const bothHaveTwoWorkSteps = cases.every(item => item.taskPlan.length === 2 &&
      item.runPlan.filter(step => step.id !== 'confirm-result').length === 2 &&
      item.cockpitSteps.includes('Verify warehouse South') && item.cockpitSteps.includes('Count warehouse North'));
    const accurateLabels = cases.every(item => item.workStepTotal === 2 || item.workStepTotal === null &&
      /rounds?/i.test(item.cockpitProgress) && item.cockpitProgress.includes(String(item.roundBudget)));
    goal.result = bothHaveTwoWorkSteps && accurateLabels ? 'passed' : 'failed';
    return;
  }
  const oversized = await api('POST','/v1/tasks',owner,
    template('Over-limit work plan',Array.from({length:20},(_,i) => 'step-'+i)),'owner');
  const inventory = await api('GET','/v1/tasks',admin,undefined,'admin');
  assert.equal(inventory.status,200);
  goal.observed.overLimit = {status:oversized.status,reason:oversized.payload.code,
    persisted:inventory.payload.items.some(task => task.name === 'Over-limit work plan')};
  goal.observed.control = await openPlan('Ordinary task plan IDs',['count-north','verify-south']);
  goal.observed.collision = await openPlan('Task plan with a confirmation ID',['count-north','confirm-result']);
  await withAdminPage(admin,async page => {
    await page.goto(new URL('/cockpit/tasks/'+goal.observed.collision.taskId,base).href);
    const steps = page.getByTestId('task-steps');
    await steps.waitFor();
    goal.observed.cockpit = await steps.innerText();
    await page.screenshot({path:'evidence/task-plan-after-start.png'});
  });
  verifyEngineLog();

  const preserved = ({taskPlan,runPlan}) =>
    taskPlan.length === 2 && runPlan.length === 3 &&
    taskPlan.every(step => runPlan.some(row => row.id === step.id && row.label === step.label &&
      row.criterion === step.criterion.description &&
      JSON.stringify(row.dependsOn) === JSON.stringify(step.dependsOn))) &&
    runPlan.some(row => !taskPlan.some(step => step.id === row.id) && row.dependsOn.length === taskPlan.length);
  const boundary = goal.observed.overLimit;
  goal.result = boundary.status === 400 && boundary.reason === 'plan_too_many_steps' &&
    !boundary.persisted && preserved(goal.observed.control) && preserved(goal.observed.collision) ? 'passed' : 'failed';
}

try {
  const boot = await api('POST','/v1/bootstrap/complete',null,{
    token:readFileSync('bootstrap-token','utf8'),admin_email:'task-setup@example.test',
    tenant_name:'Synthetic task boundary QA',llm_provider:'openai',llm_api_key:'synthetic-offline',
    llm_model:scenario === 'budget-label' ? 'gpt-4.1-mini' : 'qa-offline',
  },'bootstrap');
  assert.equal(boot.status,200);
  const owner = await account('criterion-owner','member',boot.payload.api_key);
  const admin = await account('criterion-admin','admin',boot.payload.api_key);
  if (['plan','progress','demotion','cadence','cli-unicode','budget-label','shared-grant','civil-time','due-while-open','run-history-boundary','round-restart','historical-rework','note-only','audit-content','human-grant','model-final-question','workflow-grant-widen','mcp-stop','workflow-binding-cap'].includes(scenario)) {
    await planBoundary(owner,admin,scenario === 'budget-label' ? boot.payload : boot.payload.api_key);
  } else {
    const doc = await api('GET','/openapi.json',admin,undefined,'admin');
    assert.equal(doc.status,200);
    const put = doc.payload.paths['/v1/tasks/{id}'].put;
    const bodySchema = lookup(doc.payload,put.requestBody.content['application/json'].schema);
    const limit = lookup(doc.payload,bodySchema.properties.done_when).maxLength;
    goal.observed.openApiMaxLength = limit;
    assert.equal(limit,2000,'Fixed released API contract');

    const goalText = 'Record the reviewed inventory condition.';
    const taskDefinition = {
      name:'Criterion length boundary',goal:goalText,done_when:'Retain the original condition.',environment:'dev',
      plan:{title:'Criterion length boundary',goal:goalText,cancelled:false,completion_step_id:null,steps:[{
        id:'inventory',label:'Review inventory',criterion:{kind:'assessment',description:'Record the count.',result:null},
        depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null,
      }]},bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false},
    };
    const created = await api('POST','/v1/tasks',owner,taskDefinition,'owner');
    assert.equal(created.status,201);
    const task = created.payload;
    const path = '/v1/tasks/'+task.id;
    const prefix = 'Inventory verification consists of the following markers: ';
    const criterion = (count, symbol) => prefix + symbol.repeat(count-Array.from(prefix).length);
    const readback = async () => {
      const read = await api('GET',path,admin,undefined,'admin');
      assert.equal(read.status,200);
      return {revision:read.payload.revision,sha:sha(read.payload.done_when)};
    };
    const observeEdit = async (revision, text) => {
      const response = await api('PUT',path,owner,{...taskDefinition,done_when:text,expected_revision:revision},'owner');
      const read = await readback();
      return {status:response.status,code:response.payload.code,
        fieldReason:response.payload.details?.fieldErrors?.done_when,
        requestedSha:sha(text),characters:Array.from(text).length,utf16Units:text.length,read};
    };

    const before = await readback();
    const ascii = await observeEdit(before.revision,criterion(limit,'A'));
    const unicode = await observeEdit(ascii.read.revision,criterion(limit,'𐍈'));
    const oversized = await observeEdit(unicode.read.revision,criterion(limit+1,'A'));
    const runs = await api('GET',path+'/runs',admin,undefined,'admin');
    assert.equal(runs.status,200);
    Object.assign(goal.observed,{before,ascii,unicode,oversized,runCount:runs.payload.total});
    goal.observed.cockpit = await capture(admin,task,oversized.read.sha);
    verifyEngineLog();

    const statusesCorrect = ascii.status === 200 && unicode.status === 200 &&
      oversized.status === 400 && oversized.code === 'bad_request' && oversized.fieldReason?.length > 0;
    const persistenceCorrect = ascii.read.revision === before.revision+1 && ascii.read.sha === ascii.requestedSha &&
      unicode.read.revision === ascii.read.revision+1 && unicode.read.sha === unicode.requestedSha &&
      oversized.read.revision === unicode.read.revision && oversized.read.sha === unicode.read.sha &&
      runs.payload.total === 0 && goal.observed.cockpit.renderedSha === oversized.read.sha;
    goal.result = statusesCorrect && persistenceCorrect ? 'passed' : 'failed';
  }
} catch (error) {
  goal.interruption = String(error.message).split('\n').slice(0,8).join('\n');
  if (!report.windowEnd) {
    try { verifyEngineLog(); } catch (logError) { report.logInterruption = String(logError.message); }
  }
} finally {
  writeFileSync('evidence/result.json',JSON.stringify(report,null,2)+'\n');
}
if (goal.result !== 'passed') process.exitCode = 1;
