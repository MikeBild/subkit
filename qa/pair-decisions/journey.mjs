import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const { QA_BASE: base, QA_RUNTIME: runtime } = process.env;
const report = { http: [], cases: [] };
let browser, key;

async function api(path,{method='GET',status=200,body,session,auth=key}={}){
  const options={method,headers:{...(session?{'x-subkit-csrf':session.csrf??''}:
    auth?{authorization:'Bearer '+auth}:{}),...(body!==undefined&&{'content-type':'application/json'})},
    ...(body!==undefined&&{body:JSON.stringify(body)})};
  const result=session?await session.page.evaluate(async({path,options})=>{
    const response=await fetch(path,{...options,signal:AbortSignal.timeout(12000)});
    return {status:response.status,data:await response.json().catch(()=>null)};
  },{path,options}):await fetch(base+path,{...options,signal:AbortSignal.timeout(12000)})
    .then(async r=>({status:r.status,data:await r.json().catch(()=>null)}));
  report.http.push({method,path,status:result.status,code:result.data?.code});
  if (status === null) return result;
  assert.equal(result.status,status,method+' '+path+' '+(result.data?.code??''));
  return result.data;
}

async function login(auth){
  const page=await browser.newPage({locale:'en-US'});
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(auth);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.ok(response.status() >= 200 && response.status() < 400, 'Sign-in HTTP ' + response.status());
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const bootstrap=await api('/v1/cockpit/bootstrap',{session:{page}});
  assert.ok(bootstrap.csrf_token);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:4000}).then(()=>true,()=>false))await skip.click();
  return {page,csrf:bootstrap.csrf_token};
}
try {
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const bootstrap = await api('/v1/bootstrap/complete', {method: 'POST', status: 200, auth: null,
    body: {token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'pair-qa@example.test',
      tenant_name: 'Synthetic Pair QA', llm_provider: 'openai', llm_api_key: 'synthetic-offline',
      llm_model: 'qa-offline'}});
  key = (await api('/v1/identity/api-keys', {method: 'POST', status: 201, auth: bootstrap.api_key,
    body: {owner_kind: 'user', owner_id: bootstrap.user_id, name: 'Pair requester',
      expires_at: new Date(Date.now() + 1200000).toISOString()}})).plaintext_key;
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE, args: ['--no-sandbox']});
  const requester = await login(key);
  const choice = await api('/v1/identity/me/setup', {method: 'PUT', session: requester,
    body: {approver: {kind: 'pair', email: 'partner@pair-qa.example.invalid'}}});
  const joined = await api('/v1/identity/invites/redeem', {method: 'POST', auth: null,
    body: {token: choice.invitation.plaintext_token}});
  const partnerKey = (await api('/v1/identity/api-keys', {method: 'POST', status: 201,
    body: {owner_kind: 'user', owner_id: joined.user_id, name: 'Pair reviewer',
      expires_at: new Date(Date.now() + 1200000).toISOString()}})).plaintext_key;
  assert.equal((await api('/v1/workspace/approval-policy')).workflow_approvals, 'pair');

  const scenarios = [
    ['expire', 'pair-reviewer-cannot-approve-after-window-expiry', 'The proposed window expires on the real clock. Late approval returns 409 and no authority or result exists.'],
    ['decline', 'pair-reviewer-declines-pending-workflow-authority', 'The second reviewer declines the request. It stays closed, grants no authority and cannot produce the workflow result.'],
    ['same', 'pair-requester-cannot-approve-in-second-session', 'A fresh session of the requester receives 403. A separate reviewer can then approve and the workflow produces the expected persisted result.'],
  ];
  for (const [kind, id, expected] of scenarios) {
    const row = {id, expected, observed: {}, result: 'inconclusive'};
    report.cases.push(row);
    const observe = row.observed;
    try {
      const reviewer = await login(partnerKey);
      const draft = await api('/v1/workflows/drafts', {method: 'POST', status: 201, body: {definition: {
        name: 'QA stock note ' + kind, slug: 'qa-stock-note-' + kind,
        steps: [{id: 'note', kind: 'transform', language: 'javascript',
          expression: 'return {result_markdown:"QA-STOCK-NOTE-READY"};'}],
      }}});
      const workflow = '/v1/workflows/' + draft.workflow_id;
      const requests = workflow + '/pair-approvals';
      const preview = await api(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
      const request = await api(requests, {method: 'POST', session: requester, status: 201, body: {
        workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest, execution_environment: 'dev',
        valid_from: preview.suggested_bounds.valid_from,
        valid_until: kind === 'expire' ? new Date(Date.now() + 25000).toISOString() : preview.suggested_bounds.valid_until,
        max_runs: 1, activation: {expected_current_version_id: null},
      }});
      const decide = (session, action) => api(requests + '/' + request.id + '/' + action, {method: 'POST', session, status: null});
      const read = async session => {
        const current = (await api(requests, {session})).items.find(item => item.id === request.id);
        return {state: current.state, authority: current.authority_id};
      };
      const start = authority => api('/v1/executions', {method: 'POST', status: null,
        body: {source: 'saved', workflow_id: draft.workflow_id, input: {},
          ...(authority && {execution_authority_id: authority})}});
      observe.initial = await read(reviewer);
      assert.deepEqual(observe.initial, {state: 'pending', authority: null});

      if (kind === 'expire') {
        observe.expiry = request.expires_at;
        await delay(Math.max(0, Date.parse(request.expires_at) - Date.now()) + 1200);
      }
      const actor = await login(kind === 'same' ? key : partnerKey);
      const decision = await decide(actor, kind === 'decline' ? 'decline' : 'approve');
      observe.decision = {status: decision.status, code: decision.data?.code};
      observe.reopened = await read(reviewer);
      const denied = await start();
      observe.startWithoutAuthority = {status: denied.status, code: denied.data?.code,
        execution: Boolean(denied.data?.execution_id)};
      const noExecution = denied.status >= 400 && !observe.startWithoutAuthority.execution;
      if (kind === 'same') {
        const approved = await decide(reviewer, 'approve');
        observe.distinct = {status: approved.status, state: approved.data?.pair_approval?.state};
        const authority = approved.data?.authority?.id;
        if (authority) {
          const started = await start(authority);
          observe.approvedStart = started.status;
          if (started.data?.execution_id) {
            const run = await api('/v1/executions/' + started.data.execution_id);
            observe.run = {status: run.status, stockNote: /QA-STOCK-NOTE-READY/.test(run.result_markdown ?? '')};
          }
        }
        assert.deepEqual(observe.decision, {status: 403, code: 'pair_same_person'});
        assert.deepEqual(observe.reopened, {state: 'pending', authority: null});
        assert.deepEqual(observe.run, {status: 'succeeded', stockNote: true});
      } else {
        const retry = await decide(reviewer, 'approve');
        observe.retry = {status: retry.status, code: retry.data?.code};
        assert.deepEqual(observe.reopened, {state: kind === 'expire' ? 'expired' : 'declined', authority: null});
        assert.deepEqual(observe.retry, {status: 409, code: 'pair_request_closed'});
        if (kind === 'expire') assert.deepEqual(observe.decision, {status: 409, code: 'pair_request_expired'});
        else assert.equal(decision.status, 200);
      }
      assert.ok(noExecution);
      row.result = 'passed';
    } catch (error) {
      row.interruption = String(error.message).split('\n').slice(0, 12).join('\n');
    }
  }
} catch (error) {
  report.prerequisite = String(error.message).split('\n').slice(0, 8).join('\n');
} finally {
  await browser?.close();
  writeFileSync(runtime + '/evidence/result.json', JSON.stringify(report, null, 2) + '\n');
}
if (report.cases.length !== 3 || report.cases.some(row => row.result !== 'passed')) process.exitCode = 1;
