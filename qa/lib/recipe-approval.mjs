import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';

// Collect only fixed state names on failure. Never include dialog text or request data.
export async function observeApproval(page, preview, grant, phase, action) {
  try {
    return await action();
  } catch (error) {
    const visible = [];
    let control = 'absent';
    try {
      for (const id of ['grant-dialog', 'decision-blocked', 'decision-single', 'incomplete',
        'needs-adjustment', 'load-failed', 'prepare', 'activate-only', 'grant-confirm', 'sign-in']) {
        const locator = page.getByTestId('authority-' + id).filter({visible:true}).first();
        if (!await locator.isVisible()) continue;
        visible.push(id);
        if (id === (grant ? 'grant-confirm' : 'activate-only')) {
          control = await locator.isEnabled() ? 'enabled' : 'disabled';
        }
      }
    } catch {
      control = 'unknown';
    }
    const possible = env => preview?.environments?.[env]?.possible === true ? 'yes'
      : preview?.environments?.[env]?.possible === false ? 'no' : 'unknown';
    const reason = error?.name === 'TimeoutError' ? 'timeout' : 'failed';
    throw new Error('approval ' + (phase === 'button' || phase === 'click' ? phase : 'response') + ' ' + reason +
      ' expected=' + (grant ? 'grant' : 'activate') + ' control=' + control +
      ' dev=' + possible('dev') + ' prod=' + possible('prod') +
      ' visible=' + (visible.join(',') || 'none'));
  }
}

export class ProductDiscrepancy extends Error {
  name = 'ProductDiscrepancy';
}

// Wrap only comparisons of completed product observations; harness errors must stay harness errors.
export function product(compare) {
  try {
    return compare();
  } catch (error) {
    if (error instanceof assert.AssertionError) throw new ProductDiscrepancy(error.message, {cause:error});
    throw error;
  }
}

export function onEarlyStop(goals, describe, record) {
  process.once('uncaughtException', error => {
    const diagnostic = 'stopped before this case finished: ' + describe(error);
    try {
      record(Object.entries(goals).map(([id,expected]) =>
        ({id,expected,measurements:[],status:'needs_review',diagnostic})), diagnostic);
    } finally {
      console.error(diagnostic);
      process.exit(1);
    }
  });
}

async function session(page, method, path, {csrf, body} = {}) {
  return page.evaluate(async ({method, path, csrf, body}) => {
    const response = await fetch(path, {method, signal:AbortSignal.timeout(15000),
      headers:{...(csrf ? {'x-subkit-csrf':csrf} : {}), ...(body ? {'content-type':'application/json'} : {})},
      body:body ? JSON.stringify(body) : undefined});
    return {status:response.status, data:await response.json().catch(() => null)};
  }, {method, path, csrf, body});
}

async function grantInSession(page, path, versionId, maxRuns, currentVersionId) {
  const boot = await session(page, 'GET', '/v1/cockpit/bootstrap');
  assert.ok(boot.data?.csrf_token, 'the reviewer has no signed-in Cockpit session');
  const review = await session(page, 'GET', path + '/versions/' + versionId + '/authority-preview?environment=dev');
  assert.equal(review.status, 200, 'development review');
  assert.equal(review.data.eligible_for_repeated_runs, true, 'the development review no longer allows a grant');
  const granted = await session(page, 'POST', path + '/execution-authorities', {csrf:boot.data.csrf_token, body:{
    workflow_version_id:versionId, expected_manifest_digest:review.data.digest, execution_environment:'dev',
    valid_from:review.data.suggested_bounds.valid_from, valid_until:review.data.suggested_bounds.valid_until,
    max_runs:maxRuns, activation:{expected_current_version_id:currentVersionId},
  }});
  return {status:granted.status, payload:granted.data};
}

// The dialog can show its button before the review has loaded and then turn blocked. Wait for the state that stays.
async function settled(read, timeout = 9000, pause = 300) {
  const end = Date.now() + timeout;
  let previous = null;
  for (;;) {
    const state = await read();
    if (state !== null && state === previous) return state;
    if (Date.now() >= end) throw Object.assign(new Error('the approval dialog did not settle'), {name:'TimeoutError'});
    previous = state;
    await new Promise(resolve => setTimeout(resolve, pause));
  }
}

// The workflow page reviews Production. A dialog that blocks a development-only connector offers no grant, so the
// same signed-in reviewer grants the development review; the surface is part of the receipt.
export async function approveDraft(page, {base, draft, preview, grant, maxRuns = 1, currentVersionId = null, sent, capture, timeout, pause}) {
  const path = '/v1/workflows/' + draft.workflow_id;
  const control = id => page.getByTestId('authority-' + id).filter({visible:true}).first();
  const before = sent();
  await page.goto(base + '/cockpit/workflows/' + draft.workflow_id + '#workflow-automation');
  await page.getByTestId('workflow-automation').getByRole('button', {name:/approve/i}).first().click();
  const sheet = page.getByTestId('authority-grant-dialog');
  await sheet.waitFor();
  const button = control(grant ? 'grant-confirm' : 'activate-only');
  // isEnabled waits for the element; a button that disappears in between is not ready.
  const ready = async locator => await locator.isVisible() && await locator.isEnabled({timeout:500}).catch(error => {
    if (error?.name === 'TimeoutError') return false;
    throw error;
  });
  const state = await observeApproval(page, preview, grant, 'button', () => settled(async () => {
    if (grant && await control('decision-blocked').isVisible()) return 'decision-blocked';
    if (await ready(button)) return grant ? 'grant-confirm' : 'activate-only';
    return !grant && await ready(control('more-actions')) ? 'more-actions' : null;
  }, timeout, pause));
  if (state === 'more-actions') {
    await control('more-actions').click();
    await observeApproval(page, preview, grant, 'button', () => button.waitFor());
  }
  const dialog = (await sheet.innerText()).slice(0, 1500);
  await capture?.();
  assert.equal(sent(), before, 'the provider was called before the approval');
  let result;
  if (state === 'decision-blocked') {
    result = {surface:'cockpit-session', dialogState:state,
      ...await grantInSession(page, path, draft.version_id, maxRuns, currentVersionId)};
  } else {
    const endpoint = path + (grant ? '/execution-authorities' : '/activate-draft');
    const [response] = await Promise.all([
      observeApproval(page, preview, grant, 'response', () => page.waitForResponse(row =>
        row.request().method() === 'POST' && new URL(row.url()).pathname === endpoint)),
      observeApproval(page, preview, grant, 'click', () => button.click()),
    ]);
    result = {surface:'cockpit-dialog', dialogState:state,
      status:response.status(), payload:await response.json()};
  }
  assert.ok(result.status >= 200 && result.status < 300,
    'approval HTTP ' + result.status + ' ' + (result.payload?.code ?? ''));
  if (grant) assert.equal(result.payload.execution_environment, 'dev', 'the grant covers another environment');
  assert.equal(sent(), before, 'the approval itself called the provider');
  return {...result, dialog, endpoint:path + (grant ? '/execution-authorities' : '/activate-draft')};
}

const SEARCH_TOOL = 'search_available_tools';

// Chats offer at most 128 tools. Like a real model, load a tool that is missing from the first step by its name.
export function nextToolCall(body, invocation) {
  const user = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content);
  if (!invocation || !user?.includes(invocation.marker)) return null;
  const offered = name => body.tools?.some(tool => tool.function.name === name) === true;
  const called = name => body.messages.some(message => message.tool_calls?.some(call => call.function.name === name));
  const event = {offered:offered(invocation.tool), requested:false, prior:called(invocation.tool), searched:called(SEARCH_TOOL)};
  const forced = body.tool_choice?.function?.name;
  if (forced) event.forced = forced;
  if (body.tools?.length) invocation.modelEvents.push(event);
  if (event.prior) return null;
  if (event.offered) {
    event.requested = true;
    return {name:invocation.tool, args:invocation.args};
  }
  return offered(SEARCH_TOOL) && !event.searched ? {name:SEARCH_TOOL, args:{query:invocation.tool}} : null;
}

// An engine in a container reaches the model through `host`, so `listen` must then be the Docker bridge address.
export async function startApprovalModel(finished, {listen = '127.0.0.1', host = listen} = {}) {
  const credential = randomUUID();
  let invocation;
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer ' + credential) {
      res.writeHead(404).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const next = nextToolCall(body, invocation);
    const call = next && {index:0, id:'call_' + randomUUID().slice(0, 8), type:'function',
      function:{name:next.name, arguments:JSON.stringify(next.args)}};
    const meta = {id:'approval-control-model', created:1, model:body.model};
    const content = call ? null : finished;
    const finish = call ? 'tool_calls' : 'stop';
    const usage = {prompt_tokens:20, completion_tokens:10, total_tokens:30};
    if (!body.stream) {
      res.writeHead(200, {'content-type':'application/json'}).end(JSON.stringify({...meta, usage,
        object:'chat.completion', choices:[{index:0, finish_reason:finish,
          message:{role:'assistant', content, ...(call && {tool_calls:[call]})}}]}));
      return;
    }
    res.writeHead(200, {'content-type':'text/event-stream'});
    const frame = (choices, extra) => res.write('data: ' + JSON.stringify({...meta,
      object:'chat.completion.chunk', choices, ...extra}) + '\n\n');
    frame([{index:0, delta:{role:'assistant', ...(call ? {tool_calls:[call]} : {content})}, finish_reason:null}]);
    frame([{index:0, delta:{}, finish_reason:finish}]);
    frame([], {usage});
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, listen, resolve));
  return {credential, baseUrl:'http://' + host + ':' + server.address().port + '/v1',
    use(next) { invocation = next; },
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve); })};
}

export async function approvalCard(page, invocation, timeout = 14000) {
  const allow = page.getByTestId(/^chat-(message-[0-9]+-)?approval-approve$/).filter({visible:true}).first();
  try {
    await allow.waitFor({timeout});
  } catch (error) {
    const events = invocation.modelEvents;
    const forced = events.find(event => event.forced && event.forced !== invocation.tool)?.forced;
    const reason = events.some(event => event.requested) ? 'was called but no approval card opened'
      : forced ? 'could not be called because the chat forced ' + forced
      : events.some(event => event.searched) ? 'was not offered to the model after ' + SEARCH_TOOL
        : 'was not offered to the model and ' + SEARCH_TOOL + ' was not available';
    throw new Error(invocation.tool + ' ' + reason, {cause:error});
  }
  return allow;
}

const WAITING = ['queued', 'pending', 'running'];

// The one-time path for a workflow that cannot hold a standing grant: run it in a chat, review the held run and
// choose Allow once. `read` returns a parsed API response, `writes` the provider writes so far.
export async function allowOnce(page, {base, model, invocation, prompt, workflow, read, writes, row, capture, tries = 50, pause = 300}) {
  const runs = async () => (await read('/v1/executions?workflow_id=' + workflow.workflow_id)).items
    .map(item => ({...item, id:item.execution_id ?? item.id}));
  const earlier = new Set((await runs()).map(item => item.id));
  const before = (await writes()).length;
  model.use(invocation);
  await page.goto(base + '/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill(prompt + ' Reference ' + invocation.marker);
  await page.getByTestId('chat-composer-submit').click();
  let allow;
  try {
    allow = await approvalCard(page, invocation);
  } finally {
    const count = (await writes()).length;
    product(() => assert.equal(count, before, 'the provider was called before the one-time approval'));
  }
  await capture?.();
  row.approval_clicked = true;
  const [decision] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' &&
      /\/cards\/[^/]+\/act$/.test(new URL(response.url()).pathname)),
    allow.click(),
  ]);
  row.decision_status = decision.status();
  product(() => assert.equal(row.decision_status, 200, 'the one-time approval was refused'));
  let live;
  for (let i = 0; i < tries && !live; i++) {
    live = (await runs()).find(item => !earlier.has(item.id) && item.request_source === 'chat' &&
      item.hold_writes !== true && !WAITING.includes(item.status));
    if (!live) await new Promise(resolve => setTimeout(resolve, pause));
  }
  assert.ok(live, 'no finished live run followed the one-time approval');
  const path = '/v1/executions/' + live.id;
  const run = await read(path);
  const steps = (await read(path + '/steps')).items;
  Object.assign(row, {execution_id:live.id, execution_outcome:run.outcome, workflow_version_id:run.workflow_version_id,
    requests:(await writes()).slice(before)});
  return {run, steps};
}

export function assertApprovedRun({run, steps}, versionId) {
  product(() => {
    assert.equal(run.workflow_version_id, versionId, 'the approved run used another workflow version');
    const failed = steps.find(step => step.error);
    assert.equal(run.outcome?.kind, 'succeeded', 'the approved run ended ' + (run.outcome?.kind ?? run.status) +
      (failed ? ': ' + JSON.stringify(failed.error).slice(0, 600) : ''));
  });
}
