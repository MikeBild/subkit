import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';
const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
const evidence=runtime+'/evidence';
let admin, browser, stage;

async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||'')+' '+JSON.stringify(json?.details ?? {}));
  return {status:res.status, json};
}

async function issueKey(user,name,scopes) {
  return (await request('/v1/identity/api-keys',{method:'POST',expected:201,body:{
    owner_kind:'user',owner_id:user,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+45*60000).toISOString(),
  }})).json.plaintext_key;
}

async function cockpit(browser, key) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}


async function binding(key,id,slug,secret) {
  return (await request('/v1/webhooks/inbound',{key,method:'POST',expected:201,body:{
    slug,workflow_id:id,verifier:'standard',secret,active:true,native_verifier_config:{events:[event]},
  }})).json;
}

async function signed(slug,secret,raw,ref) {
  const time=String(Math.floor(Date.now()/1000));
  const signature=createHmac('sha256',secret).update(ref+'.'+time+'.'+raw).digest('base64');
  const response=await fetch(base+'/v1/hooks/'+slug,{method:'POST',body:raw,signal:AbortSignal.timeout(18000),headers:{
    'content-type':'application/json','webhook-id':ref,'webhook-type':event,
    'webhook-timestamp':time,'webhook-signature':'v1,'+signature,
  }});
  const body=await response.json().catch(()=>({}));
  return {http:response.status,accepted:body.accepted,deduped:body.deduped,reason:body.reason,executionId:body.execution_id};
}

async function completion(key,id) {
  const end=Date.now()+22000;
  do {
    const item=await records('/v1/executions/'+id,key);
    if (['succeeded','failed','cancelled','aborted','timed_out'].includes(item.status)) {
      return {status:item.status,output:item.result_markdown,version:item.workflow_version_id,source:item.request_source, failure: item.failure_code, errorCode: item.error_code, errorMessage: item.error_message,
        ...(item.status === 'failed' && { steps: (await records('/v1/executions/' + id + '/steps', key)).items.map(step => ({
          step_id: step.step_id, status: step.status, code: step.error_code, message: step.error_message, error: step.error,
        })) })};
    }
    await new Promise(resolve=>setTimeout(resolve,300));
  } while (Date.now()<end);
  throw new Error('Execution did not reach a terminal state');
}

assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const event = 'registration.requested';
const target = 'http://capture:8080';
const recipients = ['first-requester@example.test', 'later-requester@example.test'];
const sender = 'forms-team@example.test';
const subject = 'Registration received';
const message = 'We received your registration. Thank you.';
const slug = 'synthetic-forms-reply';
const record = (path, key) => request(path, { key, expected: 200 }).then(result => result.json);
const records = record;
const report = {
  release: PIN.tag,
  gmail: {
    status: 'blocked', providerCalls: 0, confirmedInboxReceipts: 0,
    reason: 'Released Gmail profile requires the fixed Google send endpoint. No supported local connector override or approved Gmail account is available.',
  },
  local: { id: 'signed-registration-local-http-letter-receipts', status: 'inconclusive', steps: [] },
};
const note = data => report.local.steps.push({ stage, ...data });
const localLetters = () => {
  const path = runtime + '/state/letters.jsonl';
  try { return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  stage = 'bootstrap disposable workspace';
  const boot = (await request('/v1/bootstrap/complete', { method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'forms-operator@example.test', tenant_name: 'Synthetic Forms Team',
      llm_provider: 'mock', llm_api_key: 'mock' } })).json;
  admin = boot.api_key;
  const operator = await issueKey(boot.user_id, 'Forms operator');
  stage = 'configure isolated private HTTP connector';
  const settingPath = '/v1/settings/egress.mode';
  const before = await record(settingPath, operator);
  await request(settingPath, { method: 'PUT', body: { value: 'permissive' }, expected: 200 });
  let current;
  for (let i = 0; i < 20; i++) {
    current = await record(settingPath, operator);
    if (current.value === 'permissive') break;
    await wait(250);
  }
  assert.equal(current.value, 'permissive');
  const connector = (await request('/v1/connectors', { key: operator, method: 'POST', expected: 201,
    body: { name: 'Isolated registration letter capture', slug: 'registration-letter-capture',
      driver: 'http', auth_type: 'none', base_url: target, environment: 'prod' } })).json;
  note({ egressBefore: before.value, isolatedPolicy: current.value, connectorId: connector.id, provider: 'local HTTP capture' });

  stage = 'create strict workflow draft and legitimate signed source';
  const definition = {
    name: 'Forms team registration acknowledgement', slug, execution_privacy: 'sensitive',
    input_schema: {
      type: 'object', required: ['id', 'type', 'body'],
      properties: {
        id: { type: 'string', format: 'uuid' }, type: { const: event },
        body: { type: 'object', additionalProperties: false, required: ['event', 'reference', 'contact'],
          properties: { event: { const: event }, reference: { type: 'string', format: 'uuid' },
            contact: { type: 'object', additionalProperties: false, required: ['address', 'mailbox'],
              properties: { address: { enum: recipients }, mailbox: { enum: recipients.map(address => address.split('@')[0]) } },
              oneOf: recipients.map(address => ({ properties: { address: { const: address },
                mailbox: { const: address.split('@')[0] } } })) } } },
      },
    },
    steps: [{ id: 'capture-letter', kind: 'request', method: 'POST', connector_id: connector.id, path: '/letters/${input.body.contact.mailbox}',
      body: { from: sender, subject, text: message }, max_retries: 0,
      boundary: { variables: { 'input.body.contact.mailbox': { enum: recipients.map(address => address.split('@')[0]) } }, max_body_bytes: 256, max_calls: 1 } }],
  };
  const draft = (await request('/v1/workflows/drafts', { key: operator, method: 'POST', expected: 201,
    body: { definition } })).json;
  const path = '/v1/workflows/' + draft.workflow_id;
  const secret = 'whsec_' + randomBytes(32).toString('base64');
  const hook = await binding(operator, draft.workflow_id, slug, secret);
  const saved = await record(path + '/draft', operator);
  assert.equal(saved.current_version_id, null);
  assert.equal(saved.version_id, draft.version_id);
  assert.deepEqual(saved.definition.steps[0].body, definition.steps[0].body);
  assert.deepEqual(localLetters(), []);
  note({ workflowId: draft.workflow_id, version: draft.version_id, bindingId: hook.id, fixedTemplate: saved.definition.steps[0].body, recipientPath: saved.definition.steps[0].path });

  stage = 'inspect exact draft and approve production grant';
  const preview = await record(path + '/versions/' + draft.version_id + '/authority-preview?environment=prod', operator);
  note({ previewDigest: preview.digest, eligible: preview.eligible_for_repeated_runs, environments: preview.environments, issues: preview.manifest?.issues, requestRefusals: preview.request_refusals });
  assert.ok(preview.eligible_for_repeated_runs);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium' });
  const page = await cockpit(browser, operator);
  await page.goto(base + '/cockpit/workflows/' + draft.workflow_id + '#workflow-automation');
  await page.getByTestId('workflow-automation').getByRole('button', { name: /approve/i }).first().click();
  const sheet = page.getByTestId('authority-grant-dialog');
  await sheet.waitFor();
  await page.screenshot({ path: evidence + '/forms-operator-review.png', animations: 'disabled' });
  note({ visibleReview: (await sheet.innerText()).slice(0, 3000) });
  const approved = await page.evaluate(async ({ path, version, digest, validFrom, validUntil }) => {
    const boot = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path + '/execution-authorities', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-subkit-csrf': boot.csrf_token },
      body: JSON.stringify({ workflow_version_id: version, execution_environment: 'prod',
        expected_manifest_digest: digest, valid_from: validFrom, valid_until: validUntil,
        max_runs: 3, activation: { expected_current_version_id: null } }) });
    const data = await response.json();
    return { http: response.status, id: data.id, code: data.code };
  }, { path, version: draft.version_id, digest: preview.digest, validFrom: preview.suggested_bounds.valid_from,
    validUntil: preview.suggested_bounds.valid_until });
  note({ grant: approved });
  assert.equal(approved.http, 201);
  assert.equal((await record(path, operator)).current_version_id, draft.version_id);
  assert.equal((await record('/v1/webhooks/inbound/' + hook.id, operator)).active, true);

  stage = 'first form registration, identical replay and later independent registration';
  const firstId = randomUUID();
  const secondId = randomUUID();
  const raw = (reference, address) => JSON.stringify({ event, reference, contact: { address, mailbox: address.split('@')[0] } });
  const firstRaw = raw(firstId, recipients[0]);
  const first = await signed(slug, secret, firstRaw, firstId);
  note({ firstId, first });
  assert.equal(first.accepted, true);
  const firstRun = await completion(operator, first.executionId);
  const firstLetters = localLetters();
  note({ firstRun, firstLetters });
  assert.equal(firstRun.status, 'succeeded');
  assert.equal(firstRun.version, draft.version_id);
  const expectedLetter = to => ({ from: sender, to, subject, text: message });
  const fields = ({ from, to, subject, text }) => ({ from, to, subject, text });
  assert.deepEqual(firstLetters.map(fields), [expectedLetter(recipients[0])]);

  const replay = await signed(slug, secret, firstRaw, firstId);
  assert.equal(replay.deduped, true);
  const executionsPath = '/v1/executions?workflow_id=' + draft.workflow_id;
  const replayRuns = (await record(executionsPath, operator)).items.map(row => row.id);
  note({ replay, replayRuns, lettersAfterReplay: localLetters() });
  assert.deepEqual(replayRuns, [first.executionId]);
  assert.deepEqual(localLetters(), firstLetters);

  const later = await signed(slug, secret, raw(secondId, recipients[1]), secondId);
  note({ secondId, later });
  assert.equal(later.accepted, true);
  const laterRun = await completion(operator, later.executionId);
  assert.equal(laterRun.status, 'succeeded');
  const letters = localLetters();
  const executions = (await record(executionsPath, operator)).items.map(row => row.id);
  const gmailReceipts = await record(path + '/transactional-mail-receipts?limit=20&offset=0', operator);
  note({ laterRun, executions, letters, gmailReceiptCount: gmailReceipts.items.length });
  assert.deepEqual(letters.map(fields), recipients.map(expectedLetter));
  assert.equal(new Set(letters.map(letter => letter.id)).size, 2);
  assert.deepEqual(new Set(executions), new Set([first.executionId, later.executionId]));
  assert.equal(gmailReceipts.items.length, 0);
  report.local.status = 'passed';
} catch (error) {
  report.local.error = { stage, message: String(error.message).split('\n').slice(0, 8).join('\n') };
  process.exitCode = 1;
} finally {
  writeFileSync(evidence + '/forms-letter-receipt.json', JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
}
