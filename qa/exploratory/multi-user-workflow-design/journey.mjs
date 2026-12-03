import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const report = {
  release: env.QA_RELEASE_TAG, engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA, machine_sha256: env.QA_FIRST_MACHINE_SHA,
  http: [], cases: [],
};
let key;
const get = async path => {
  const response = await call(path);
  report.http.push({ method: 'GET', path, status: response.status });
  return ensure(response, 200, path);
};
async function call(path, { method = 'GET', body, state, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(state ? { 'x-subkit-csrf': state.csrf } : credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  if (state) return state.page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options });
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
async function signIn(browser, credential) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(credential);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = page.getByTestId('setup-skip');
  const navigation = page.getByTestId('nav-settings');
  await skip.or(navigation).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await navigation.waitFor();
  const bootstrap = ensure(await call('/v1/cockpit/bootstrap', { state: { page } }), 200, 'Cockpit bootstrap');
  return { page, csrf: bootstrap.csrf_token };
}

const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const wf = id => '/v1/workflows/' + id;
const url = id => base + '/cockpit/workflows/' + id;
const shot = (page, name) => page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' });
const test = (page, id) => page.getByTestId(id).filter({ visible: true }).first();
function transform(marker) {
  return { id: 'report', kind: 'transform', language: 'javascript',
    expression: 'return { result_markdown: '+JSON.stringify(marker)+', marker: '+JSON.stringify(marker)+' };' };
}
async function draft(name, slug, steps, authorKey) {
  return ensure(await call('/v1/workflows/drafts', { method: 'POST', credential: authorKey,
    body: { definition: { name, slug, steps } } }), 201, 'draft fixture');
}
async function approval(page) {
  await page.getByTestId('workflow-automation').getByRole('button', { name: /approve/i }).first().click();
  const dialog = test(page, 'authority-grant-dialog');
  await dialog.waitFor();
  return dialog;
}
async function action(page, method, endpoint, button) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === endpoint && r.request().method() === method),
    button.click(),
  ]);
  const facts = { status: response.status(), request: response.request().postDataJSON(),
    body: await response.json().catch(() => null) };
  assert.ok(response.ok(), method+' '+endpoint+' HTTP '+response.status()+' '+facts.body?.code);
  return facts;
}
async function preview(id, version) {
  const result = await get(wf(id)+'/versions/'+version+'/authority-preview?environment=dev');
  return { manifest: result.manifest, digest: result.digest, eligible: result.eligible_for_repeated_runs };
}
const executions = async id => (await get('/v1/executions?workflow_id='+id)).items;
async function terminal(id) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const row = await get('/v1/executions/'+id);
    if (['succeeded','failed','refused','aborted'].includes(row.status)) return row;
    await pause(300);
  }
  throw Error('workflow run did not reach a terminal state');
}

async function scopeReview(author, reviewer, authorKey, row) {
  const connector = ensure(await call('/v1/connectors', { method: 'POST', body: {
    name: 'Dispatch review fixture', slug: 'dispatch-review-fixture', driver: 'http', auth_type: 'none',
    environment: 'dev', base_url: 'https://dispatch-fixture.example.test/',
  } }), 201, 'synthetic connector');
  const item = await draft('Dispatch review scope', 'dispatch-review-scope', [
    { id: 'lookup', kind: 'request', method: 'GET', path: '/orders/pending', connector_id: connector.id },
  ], authorKey);
  const id = item.workflow_id;
  await reviewer.goto(url(id));
  const first = await approval(reviewer);
  await first.getByText(/orders\/pending/).first().waitFor();
  row.before = { ui: await first.innerText(), api: await preview(id, item.version_id) };
  await shot(reviewer, 'review-before-author-edit');
  await author.goto(url(id));
  await test(author, 'workflow-steps-edit').click();
  await test(author, 'workflow-step-0').click();
  await test(author, 'workflow-step-0-sheet-edit').click();
  await author.locator('#step-path').fill('/orders/verified');
  await test(author, 'step-submit').click();
  row.saved = await action(author, 'PUT', wf(id)+'/draft', test(author, 'step-savebar-save'));
  const saved = await get(wf(id)+'/draft');
  assert.equal(saved.definition.steps[0].path, '/orders/verified');
  assert.equal(saved.definition.steps[0].method, 'GET');
  row.whileOpen = await first.innerText();
  // An already mounted review has no documented push-refresh guarantee.
  await reviewer.reload();
  const after = await approval(reviewer);
  await after.getByText(/orders\/verified/).first().waitFor();
  row.after = { ui: await after.innerText(), api: await preview(id, saved.version_id), version: saved.version_id };
  await shot(reviewer, 'review-after-author-edit');
  assert.notEqual(saved.version_id, item.version_id);
  assert.ok(!row.after.ui.includes('orders/pending'));
  for (const review of [row.before.ui, row.after.ui]) assert.match(review, /1 read.*0 writes/);
  assert.ok(JSON.stringify(row.before.api.manifest).includes('/orders/pending'));
  assert.ok(JSON.stringify(row.after.api.manifest).includes('/orders/verified'));
  assert.deepEqual(await executions(id), []);
}

async function applyOnly(reviewer, authorKey, row) {
  const item = await draft('Staged dispatch handoff', 'staged-dispatch-handoff', [transform('staged-only')], authorKey);
  const id = item.workflow_id;
  await reviewer.goto(url(id));
  await approval(reviewer);
  const apply = test(reviewer, 'authority-activate-only');
  const menu = test(reviewer, 'authority-more-actions');
  await apply.or(menu).first().waitFor();
  if (!(await apply.isVisible())) await menu.click();
  row.applyBeforeFocus = await apply.boundingBox();
  await apply.focus();
  await reviewer.getByText('Activates without allowing runs.', { exact: true }).waitFor();
  row.applyAfterFocus = await apply.boundingBox();
  await shot(reviewer, 'apply-only-choice');
  row.reviewRequests = [];
  const capture = response => {
    const path = new URL(response.url()).pathname;
    if (response.request().method() === 'POST')
      row.reviewRequests.push({ path, status: response.status() });
  };
  reviewer.on('response', capture);
  try {
    row.applied = await action(reviewer, 'POST', wf(id)+'/activate-draft', apply);
  } catch (error) {
    row.activationDiagnostic = String(error.message);
    row.reviewText = await reviewer.locator('body').innerText();
  } finally {
    reviewer.off('response', capture);
  }
  await reviewer.reload();
  row.workflow = await get(wf(id));
  row.authorities = await get(wf(id)+'/execution-authorities');
  row.runs = await executions(id);
  await shot(reviewer, 'apply-only-persisted-state');
  assert.equal(row.workflow.current_version_id, item.version_id);
  assert.equal(row.applied?.status, 200);
  assert.deepEqual(row.authorities.items ?? row.authorities, []);
  assert.deepEqual(row.runs, []);
}

async function selectAndRun(author, reviewer, authorKey, reviewerId, row) {
  const main = await draft('Dispatch ledger verified', 'dispatch-ledger-verified', [transform('VERIFIED_LEDGER')], authorKey);
  const sibling = await draft('Dispatch ledger draft', 'dispatch-ledger-draft', [transform('DRAFT_LEDGER')], authorKey);
  row.siblingBefore = await get(wf(sibling.workflow_id));
  await reviewer.goto(base+'/cockpit/workflows');
  await reviewer.getByText('Dispatch ledger verified', { exact: true }).first().click();
  await reviewer.waitForURL(target => target.pathname.endsWith(main.workflow_id));
  await approval(reviewer);
  row.approved = await action(reviewer, 'POST', wf(main.workflow_id)+'/execution-authorities',
    test(reviewer, 'authority-grant-confirm'));
  const state = await get(wf(main.workflow_id));
  assert.equal(state.current_version_id, main.version_id);
  assert.deepEqual(await executions(main.workflow_id), []);
  const start = reviewer.getByRole('button', { name: 'Start', exact: true }).filter({ visible: true }).first();
  await start.click();
  await shot(reviewer, 'selected-draft-start');
  row.started = await action(reviewer, 'POST', '/v1/executions', test(reviewer, 'workflow-run-submit'));
  const id = row.started.body.execution_id;
  row.execution = await terminal(id);
  row.steps = await get('/v1/executions/'+id+'/steps');
  row.siblingAfter = await get(wf(sibling.workflow_id));
  row.siblingRuns = await executions(sibling.workflow_id);
  await author.goto(url(main.workflow_id));
  await author.getByText('Dispatch ledger verified', { exact: true }).first().waitFor();
  await shot(author, 'selected-draft-author-readback');
  assert.equal(row.execution.status, 'succeeded');
  assert.equal(row.execution.workflow_id, main.workflow_id);
  assert.equal(row.execution.workflow_version_id, main.version_id);
  assert.equal(row.execution.caller.principal_id, reviewerId);
  assert.ok(JSON.stringify(row.steps).includes('VERIFIED_LEDGER'));
  assert.equal(row.siblingBefore.current_version_id, row.siblingAfter.current_version_id);
  assert.deepEqual(row.siblingRuns, []);
}

async function check(id, page, work) {
  const row = { id, result: 'unverified' };
  report.cases.push(row);
  try {
    await work(row);
    row.result = 'passed';
  } catch (error) {
    row.diagnostic = String(error.message).slice(0, 2000);
    row.path = new URL(page.url()).pathname;
    await shot(page, id+'-diagnostic').catch(() => {});
    process.exitCode = 1;
  }
}
try {
  assert.equal((await get('/health')).version, PIN.version);
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'workflow-reviewer@example.test',
    tenant_name: 'Synthetic multi-user workflow design', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  const member = ensure(await call('/v1/identity/users', { method: 'POST', credential: boot.api_key,
    body: { email: 'workflow-creator@example.test', display_name: 'Workflow creator', role: 'member', invite: {} } }), 201, 'invite creator');
  ensure(await call('/v1/identity/invites/redeem', { method: 'POST',
    body: { token: member.invite.plaintext_token } }), 200, 'redeem creator invitation');
  const issue = async (id, name) => ensure(await call('/v1/identity/api-keys', {
    method: 'POST', credential: boot.api_key, body: { owner_kind: 'user', owner_id: id, name },
  }), 201, 'issue synthetic account key').plaintext_key;
  key = await issue(boot.user_id, 'Reviewer');
  const authorKey = await issue(member.id, 'Creator');
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    const { page: author } = await signIn(browser, authorKey);
    const { page: reviewer } = await signIn(browser, key);
    const principal = page => page.evaluate(async () => (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id);
    report.actors = { creator: await principal(author), reviewer: await principal(reviewer) };
    assert.deepEqual(report.actors, { creator: member.id, reviewer: boot.user_id });
    assert.notEqual(member.id, boot.user_id);
    await check('reviewer-reopen-scope-after-creator-target-edit', reviewer, row => scopeReview(author, reviewer, authorKey, row));
    await check('reviewer-stage-version-without-run-permission', reviewer, row => applyOnly(reviewer, authorKey, row));
    await check('reviewer-publish-and-run-correct-similar-draft', reviewer, row => selectAndRun(author, reviewer, authorKey, boot.user_id, row));
  } finally { await browser.close(); }
} catch (error) {
  report.error = String(error.message).slice(0, 1600);
  process.exitCode = 1;
} finally {
  writeFileSync(output+'/observations.json', JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({ error: report.error, cases: report.cases.map(({ id, result, diagnostic })=>({ id, result, diagnostic })) }));
}
