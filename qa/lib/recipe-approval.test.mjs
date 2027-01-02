import assert from 'node:assert/strict';
import {test} from 'node:test';
import {allowOnce,approvalCard,approveDraft,assertApprovedRun,nextToolCall,observeApproval,product,ProductDiscrepancy,startApprovalModel} from './recipe-approval.mjs';

const preview = {environments:{dev:{possible:true},prod:{possible:false}}};
const page = (...ids) => ({
  getByTestId(id) {
    return {
      filter({visible}) { assert.equal(visible,true); return this; },
      first() { return this; },
      async isVisible() { return ids.includes(id); },
      async isEnabled() { return false; },
      async waitFor() { throw Object.assign(new Error('hidden'),{name:'TimeoutError'}); },
    };
  },
});
const timeout = async () => { throw Object.assign(new Error('private output'),{name:'TimeoutError'}); };
test('an absent grant keeps the actual dialog state without raw output', async () => {
  const view = page('authority-grant-dialog','authority-decision-blocked');
  await assert.rejects(observeApproval(view,preview,true,'button',timeout), {
    message:'approval button timeout expected=grant control=absent dev=yes prod=no visible=grant-dialog,decision-blocked',
  });
});
test('submission timeout distinguishes disabled activation from a missing button', async () => {
  await assert.rejects(observeApproval(page('authority-activate-only'),{},false,'response',timeout), {
    message:'approval response timeout expected=activate control=disabled dev=unknown prod=unknown visible=activate-only',
  });
});
test('a closed page still fails without passing through exception text', async () => {
  await assert.rejects(observeApproval(null,null,true,'response',timeout), {
    message:'approval response timeout expected=grant control=unknown dev=unknown prod=unknown visible=none',
  });
});
test('success returns the original response and does not repeat the action', async () => {
  let calls = 0;
  const response = [{}];
  assert.equal(await observeApproval(null,preview,true,'response',async () => {
    calls++;
    return response;
  }),response);
  assert.equal(calls,1);
});
test('click failure remains distinct from an outstanding response',async () => {
  await assert.rejects(observeApproval(page('authority-grant-confirm'),preview,true,'click',timeout),
    /approval click timeout expected=grant control=disabled/);
});

const draft = {workflow_id:'w1',version_id:'v1'};
const granted = {id:'authority',execution_environment:'dev'};
function dialogPage(shown, {dialogPayload = granted, sessionReview = {eligible_for_repeated_runs:true,digest:'d1',
  suggested_bounds:{valid_from:'from',valid_until:'until',max_runs:1}}, onGrant = () => {}} = {}) {
  const calls = [];
  const ids = Array.isArray(shown) ? () => shown : shown;
  let enabled = true;
  const locator = names => ({
    filter() { return this; }, first() { return this; }, getByRole() { return this; },
    or(other) { return locator([...names,...other.names]); }, names,
    async isVisible() { return names.some(name => ids().includes(name)); },
    async isEnabled() { return enabled; },
    async waitFor() { if (!await this.isVisible()) throw Object.assign(new Error('hidden'),{name:'TimeoutError'}); },
    async click() { calls.push('click:' + names[0]); },
    async innerText() { return 'dialog text'; },
  });
  return {calls, disable() { enabled = false; }, async goto() {}, getByTestId: id => locator([id]),
    async waitForResponse() { return {status:() => 201, json:async () => dialogPayload}; },
    async evaluate(_fn, request) {
      calls.push(request);
      if (request.path === '/v1/cockpit/bootstrap') return {status:200,data:{csrf_token:'csrf'}};
      if (request.method === 'GET') return {status:200,data:sessionReview};
      onGrant();
      return {status:201,data:granted};
    }};
}
const approve = (view, options = {}) => approveDraft(view, {base:'http://127.0.0.1',draft,preview,grant:true,sent:() => 0,timeout:60,pause:2,...options});

test('a Production dialog that blocks a dev connector leads to a dev grant by the signed-in reviewer', async () => {
  const view = dialogPage(['authority-grant-dialog','authority-decision-blocked','authority-activate-only']);
  const result = await approve(view, {maxRuns:2});
  assert.equal(result.surface,'cockpit-session');
  assert.equal(result.dialogState,'decision-blocked');
  const request = view.calls.at(-1);
  assert.equal(request.path,'/v1/workflows/w1/execution-authorities');
  assert.equal(request.csrf,'csrf');
  assert.deepEqual(request.body,{workflow_version_id:'v1',expected_manifest_digest:'d1',execution_environment:'dev',
    valid_from:'from',valid_until:'until',max_runs:2,activation:{expected_current_version_id:null}});
});
test('a dialog that offers the grant is used', async () => {
  const view = dialogPage(['authority-grant-dialog','authority-grant-confirm']);
  assert.equal((await approve(view)).surface,'cockpit-dialog');
  assert.ok(view.calls.includes('click:authority-grant-confirm'));
  await assert.rejects(approve(dialogPage(['authority-grant-dialog','authority-grant-confirm'],
    {dialogPayload:{execution_environment:'prod'}})),/another environment/);
});
test('a button that shows before the review loads is not taken for a grant', async () => {
  let reads = 0;
  const view = dialogPage(() => ['authority-grant-dialog', ++reads < 12 ? 'authority-grant-confirm' : 'authority-decision-blocked']);
  view.disable();
  assert.equal((await approve(view)).surface,'cockpit-session');
  assert.ok(!view.calls.includes('click:authority-grant-confirm'));
  let flash = 0;
  const flashing = dialogPage(() => ['authority-grant-dialog', ++flash < 4 ? 'authority-grant-confirm' : 'authority-decision-blocked']);
  assert.equal((await approve(flashing)).surface,'cockpit-session');
  const stuck = dialogPage(['authority-grant-dialog','authority-grant-confirm']);
  stuck.disable();
  await assert.rejects(approve(stuck),/approval button timeout expected=grant control=disabled/);
});
test('a button that disappears while its state is read keeps the dialog under observation', async () => {
  let loaded = false;
  const view = dialogPage(() => ['authority-grant-dialog', loaded ? 'authority-decision-blocked' : 'authority-grant-confirm']);
  const byId = view.getByTestId;
  view.getByTestId = id => Object.assign(byId(id), id === 'authority-grant-confirm' && {async isEnabled({timeout} = {}) {
    loaded = true;
    assert.ok(timeout <= 1000,'the read waits for the page default');
    throw Object.assign(new Error('gone'),{name:'TimeoutError'});
  }});
  assert.equal((await approve(view)).surface,'cockpit-session');
  view.getByTestId = id => Object.assign(byId(id), id === 'authority-grant-confirm' && {async isVisible() { return true; },
    async isEnabled() { throw new Error('page closed'); }});
  loaded = false;
  await assert.rejects(approve(view),/approval button failed expected=grant/);
});
test('an ineligible draft is only activated', async () => {
  const view = dialogPage(['authority-grant-dialog','authority-decision-blocked','authority-activate-only'],{dialogPayload:{}});
  const result = await approve(view,{grant:false});
  assert.equal(result.endpoint,'/v1/workflows/w1/activate-draft');
  assert.ok(!view.calls.some(call => call.method === 'POST'));
});
test('a provider call during the approval or a withdrawn review stops the journey', async () => {
  let sent = 0;
  const ids = ['authority-grant-dialog','authority-decision-blocked'];
  await assert.rejects(approve(dialogPage(ids,{onGrant:() => { sent++; }}),{sent:() => sent}),/called the provider/);
  await assert.rejects(approve(dialogPage(ids,{sessionReview:{eligible_for_repeated_runs:false}})),/no longer allows a grant/);
});
test('only failed comparisons count as product discrepancies', () => {
  assert.throws(() => product(() => assert.equal(1,2)),ProductDiscrepancy);
  assert.throws(() => product(() => { throw new TypeError('harness'); }),TypeError);
});

const offer = (...names) => names.map(name => ({type:'function',function:{name}}));
const ask = {role:'user',content:'run it ref-1'};
const called = name => ({role:'assistant',tool_calls:[{function:{name}}]});
test('the model loads a workflow tool that the chat did not offer, once', () => {
  const invocation = {marker:'ref-1',tool:'wf_a',args:{n:1},modelEvents:[]};
  const search = 'search_available_tools';
  assert.deepEqual(nextToolCall({messages:[ask],tools:offer(search)},invocation),{name:search,args:{query:'wf_a'}});
  assert.equal(nextToolCall({messages:[ask,called(search)],tools:offer(search)},invocation),null);
  assert.deepEqual(nextToolCall({messages:[ask,called(search)],tools:offer(search,'wf_a')},invocation),{name:'wf_a',args:{n:1}});
  assert.equal(nextToolCall({messages:[ask,called('wf_a')],tools:offer(search,'wf_a')},invocation),null);
  assert.equal(nextToolCall({messages:[{role:'user',content:'other'}],tools:offer('wf_a')},invocation),null);
});
test('a missing approval card names why', async () => {
  const invocation = {tool:'wf_a',modelEvents:[{requested:false,searched:true}]};
  await assert.rejects(approvalCard(page(),invocation),/wf_a was not offered to the model after search_available_tools/);
});
test('a tool that the chat forces is named as the reason', async () => {
  const invocation = {marker:'ref-1',tool:'wf_a',args:{},modelEvents:[]};
  nextToolCall({messages:[ask],tools:offer('run_workflow','search_available_tools'),
    tool_choice:{type:'function',function:{name:'run_workflow'}}},invocation);
  assert.equal(invocation.modelEvents[0].forced,'run_workflow');
  await assert.rejects(approvalCard(page(),invocation),/wf_a could not be called because the chat forced run_workflow/);
});
test('the approval model answers tool calls over HTTP and refuses other credentials', async () => {
  const model = await startApprovalModel('done');
  try {
    model.use({marker:'ref-1',tool:'wf_a',args:{n:1},modelEvents:[]});
    const send = (body, credential = model.credential) => fetch(model.baseUrl + '/chat/completions',{method:'POST',
      headers:{authorization:'Bearer ' + credential},body:JSON.stringify(body)});
    const first = await (await send({messages:[ask],tools:offer('wf_a')})).json();
    assert.equal(first.choices[0].message.tool_calls[0].function.name,'wf_a');
    assert.match(await (await send({stream:true,messages:[ask,called('wf_a')],tools:offer('wf_a')})).text(),/"content":"done"[^]*\[DONE\]/);
    assert.equal((await send({messages:[ask]},'wrong')).status,404);
  } finally { await model.close(); }
});
test('a model for an engine in a container advertises the host name that the container knows', async () => {
  const model = await startApprovalModel('done',{listen:'127.0.0.1',host:'host.docker.internal'});
  try { assert.match(model.baseUrl,/^http:\/\/host\.docker\.internal:[0-9]+\/v1$/); }
  finally { await model.close(); }
  await assert.rejects(startApprovalModel('done',{listen:'192.0.2.1'}),/EADDRNOTAVAIL/);
});

function chat({card = true, decision = 200, live = {outcome:{kind:'succeeded'}}, early = false} = {}) {
  const writes = [], runs = [{execution_id:'older',request_source:'chat',hold_writes:false,status:'succeeded'}];
  const locator = id => ({
    filter() { return this; }, first() { return this; }, async fill() {},
    async waitFor() { if (!card) throw Object.assign(new Error('hidden'),{name:'TimeoutError'}); },
    async click() {
      if (id === 'chat-composer-submit') {
        runs.push({execution_id:'held',request_source:'chat',hold_writes:true,status:'succeeded'});
        if (early) writes.push({});
      } else if (live) {
        runs.push({execution_id:'live',request_source:'chat',hold_writes:false,status:'succeeded'});
        writes.push({});
      }
    },
  });
  const row = {};
  const page = {async goto() {}, getByTestId:id => locator(id), async waitForResponse() { return {status:() => decision}; }};
  return {row, run:() => allowOnce(page,{base:'http://127.0.0.1',model:{use() {}},prompt:'Run it.',row,tries:2,pause:1,
    workflow:{workflow_id:'w1'},invocation:{marker:'m',tool:'wf_a',modelEvents:[]},writes:async () => writes,
    read:async path => path.includes('?') ? {items:runs} : path.endsWith('/steps')
      ? {items:live.error ? [{error:live.error}] : []} : {workflow_version_id:'v1',status:'done',...live}})};
}
test('Allow once follows the new live run, not the held or an older one', async () => {
  const journey = chat();
  const result = await journey.run();
  assert.equal(journey.row.execution_id,'live');
  assert.equal(journey.row.decision_status,200);
  assert.equal(journey.row.requests.length,1);
  assertApprovedRun(result,'v1');
  assert.throws(() => assertApprovedRun(result,'v2'),ProductDiscrepancy);
});
test('a write before the decision is a product failure even when no card opens', async () => {
  await assert.rejects(chat({early:true}).run(),ProductDiscrepancy);
  await assert.rejects(chat({early:true,card:false}).run(),ProductDiscrepancy);
});
test('a refused decision or a failed approved run is a product failure with its error', async () => {
  await assert.rejects(chat({decision:409}).run(),ProductDiscrepancy);
  const result = await chat({live:{outcome:{kind:'failed'},error:{code:'prepared_request_changed'}}}).run();
  assert.throws(() => assertApprovedRun(result,'v1'),error =>
    error instanceof ProductDiscrepancy && /ended failed.*prepared_request_changed/.test(error.message));
});
test('a missing card or a missing live run is not a product verdict', async () => {
  const plain = pattern => error => !(error instanceof ProductDiscrepancy) && pattern.test(error.message);
  await assert.rejects(chat({card:false}).run(),plain(/wf_a was not offered/));
  await assert.rejects(chat({live:null}).run(),plain(/no finished live run/));
});
