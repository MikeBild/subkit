import { createAgentFromChat } from '../../lib/create-agent-from-chat.mjs';
import { finishPersonalSetup } from '../../lib/personal-setup.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: token, CHROMIUM_BIN } = process.env;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(runtime && token);
const evidence = runtime + '/evidence';
mkdirSync(evidence, { recursive: true });
const report = { release: process.env.QA_RELEASE_TAG??PIN.tag, cases: [] };
const save = () => writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
const setupPath = '/v1/identity/me/setup';
const job = 'Summarize the synthetic harbor queue';
let browser, admin;
async function api(path, key, body, expected = body ? 201 : 200) {
  const reply = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await reply.json().catch(() => ({}));
  assert.equal(reply.status, expected, path + ' ' + (data.code ?? ''));
  return data;
}
const open = (page, path) => page.goto(base + '/cockpit' + path);
const screenshot = (page, name) => page.screenshot({ path: evidence + '/' + name + '.png',
  mask: [page.locator('input[type=password],input[name=api_key]')] });
const shown = locator => locator.waitFor({ timeout: 12000 });
async function signIn(key) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  page.setDefaultTimeout(12000);
  await page.goto(new URL('/v1/identity/login/start?redirect_to=/cockpit', base).href);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(), 302, 'Cockpit login HTTP ' + login.status());
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  return page;
}
async function openPersonalSetup(page) {
  const setup = page.getByTestId('setup-page');
  await shown(setup.or(page.getByTestId('nav-settings')).first());
  if (await setup.isVisible()) return;
  await open(page, '/settings?area=setup');
  await page.getByTestId('settings-setup-open').click();
  await shown(setup);
}
async function noPrompt(page) {
  await shown(page.getByTestId('nav-chat'));
  assert.equal(await page.getByTestId('setup-skip').isVisible(), false);
  assert.equal(await page.getByTestId('setup-conversation').isVisible(), false);
  await open(page, '/chat/new');
  await shown(page.getByTestId('chat-starters'));
  assert.equal(await page.getByTestId('setup-skip').isVisible(), false);
  return { setupPrompt: false, chatUsable: true };
}
async function writeSetup(page, action) {
  const [reply] = await Promise.all([page.waitForResponse(r => r.request().method() === 'PUT' &&
    new URL(r.url()).pathname === setupPath), action()]);
  return { http: reply.status(), sent: reply.request().postDataJSON() };
}
async function goal(id, expected, action) {
  const row = { id, expected, status: 'inconclusive' };
  report.cases.push(row);
  try {
    await action(row);
    if (row.status === 'inconclusive') row.status = 'passed';
  } catch (error) {
    row.error = String(error.message).split('\n')[0];
    row.location = error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0];
    process.exitCode = 1;
  } finally {
    save();
  }
}
async function inventory() {
  const workflows = await api('/v1/workflows', admin);
  const connectors = await api('/v1/connectors', admin);
  return { workflows: workflows.items.map(row => row.id), connectors: connectors.items.map(row => row.id) };
}
async function task(page, key, env, label) {
  await page.getByTestId('nav-tasks').click();
  const legacy = page.getByTestId('tasks-new');
  const modern = page.getByTestId('agents-new');
  await legacy.or(modern).first().waitFor();
  if (await modern.isVisible()) {
    const request = { name: 'QA settings ' + label, goal: 'Count the synthetic harbor queue',
      done_when: 'Return a two-line synthetic count.' };
    const created = await createAgentFromChat(page, request);
    const persisted = await api('/v1/tasks/' + created.id, key);
    assert.equal(persisted.id, created.id);
    assert.equal(persisted.goal, request.goal);
    assert.equal(persisted.done_when, request.done_when);
    assert.equal(persisted.environment, env);
    return { entry: 'chat', taskId: created.id, environmentSpecified: false, persistedEnvironment: persisted.environment };
  }
  await legacy.click();
  await page.locator('#task-form-goal').fill('QA ' + label + ' synthetic harbor queue');
  await page.locator('#task-form-done-when').fill('Return a two-line synthetic count.');
  const hint = await page.getByTestId('task-form-environment-default').innerText();
  await page.getByTestId('task-form-more-toggle').click();
  const control = page.getByTestId('task-form-environment').locator('[data-state=on]');
  const selected = (await control.getAttribute('data-testid')).split('-').at(-1);
  await screenshot(page, label + '-task-default');
  assert.equal(selected, env, hint);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/tasks'),
    page.getByRole('dialog').locator('button[type=submit]').filter({ visible: true }).first().click(),
  ]);
  assert.equal(response.status(), 201);
  const created = await response.json();
  const persisted = await api('/v1/tasks/' + created.id, key);
  assert.equal(persisted.environment, env);
  return { selected, hint, taskId: created.id, persistedEnvironment: persisted.environment };
}
async function workflow(page, key, env, label) {
  const draft = await api('/v1/workflows/drafts', key, { definition: {
    name: 'Synthetic harbor workflow ' + label, slug: 'qa-harbor-' + label, input_schema: { type: 'object' },
    steps: [{ id: 'summary', kind: 'transform', language: 'javascript', expression: '({units: 7})' }],
  } });
  const path = '/v1/workflows/' + draft.workflow_id;
  const previews = {};
  for (const target of ['dev', 'prod']) {
    const preview = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=' + target, key);
    previews[target] = { digest: preview.digest, eligible: preview.eligible_for_repeated_runs };
  }
  await open(page, '/workflows/' + draft.workflow_id + '#workflow-automation');
  const dialog = page.getByTestId('authority-grant-dialog');
  const action = page.getByTestId('workflow-automation').locator('[data-opens="workflow-approval"]');
  await shown(action);
  const previewPath = path + '/versions/' + draft.version_id + '/authority-preview';
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === previewPath),
    action.click(),
  ]);
  assert.equal(response.status(), 200);
  const preview = await response.json();
  assert.equal(preview.manifest.workflow_version_id, draft.version_id);
  assert.equal(preview.manifest.workflow_id, draft.workflow_id);
  const requested = new URL(response.url()).searchParams.get('environment');
  assert.ok(previews.dev.eligible && previews.prod.eligible);
  await shown(dialog.getByTestId('authority-version-label'));
  const offersEnvironmentChoice = await dialog.getByTestId('authority-environment').isVisible();
  await screenshot(page, label + '-production-review');
  await open(page, '/');
  const saved = await api(path, key);
  return { workflowId: draft.workflow_id, draftVersionId: draft.version_id, personalEnvironment: env,
    requested, selectedEnvironment: preview.manifest.execution_environment, digest: preview.digest, offersEnvironmentChoice,
    previews, activeVersionAfterLeaving: saved.current_version_id, draftAfterLeaving: saved.draft_version_id };
}

let member, memberKey, adminPage, memberPage;
try {
  const boot = await api('/v1/bootstrap/complete', null, { token, admin_email: 'settings-admin@example.test',
    ...(process.env.QA_OPENAI_URL && { llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline' }),
    tenant_name: 'Synthetic harbor workspace' }, 200);
  assert.ok(boot.api_key, 'workspace bootstrap issues the key for member provisioning');
  admin = (await api('/v1/identity/api-keys', boot.api_key, {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic admin login',
    expires_at: new Date(Date.now() + 45 * 60000).toISOString(),
  })).plaintext_key;
  member = await api('/v1/identity/users', admin, {
    email: 'settings-member@example.test', display_name: 'Synthetic harbor member', role: 'member', invite: {},
  });
  const identity = await api('/v1/identity/invites/redeem', null, { token: member.invite.plaintext_token }, 200);
  assert.equal(identity.user_id, member.id);
  memberKey = identity.api_key;
  browser = await chromium.launch({ executablePath: CHROMIUM_BIN ?? '/usr/bin/chromium' });
  report.chromium = browser.version();
  await goal('recommended-and-fresh-sign-in', 'Not now saves all recommended answers and leaves no setup prompt after fresh sign-in.', async row => {
    adminPage = await signIn(admin);
    await openPersonalSetup(adminPage);
    const skip = adminPage.getByTestId('setup-skip');
    await shown(skip);
    row.before = await api(setupPath, admin);
    await screenshot(adminPage, 'admin-first-prompt');
    row.write = await writeSetup(adminPage, () => skip.click());
    assert.equal(row.write.http, 200);
    row.after = await api(setupPath, admin);
    assert.ok(row.before.unset.length > 0);
    assert.deepEqual(row.after.unset, []);
    assert.deepEqual(row.before.spend, { limit_usd: 50, can_change: true });
    assert.deepEqual(row.after.spend, row.before.spend);
    for (const [field, value] of Object.entries(row.before.recommended)) assert.deepEqual(row.after[field], value, field);
    await adminPage.context().close();
    adminPage = await signIn(admin);
    row.reopen = await noPrompt(adminPage);
    assert.equal(await adminPage.getByTestId('chat-starter-first-job').count(), 0);
    await screenshot(adminPage, 'admin-fresh-chat');
  });
  await goal('first-job-chat-entries', 'The signed-in Chat home and a new chat prepare the same personal job without creating workflows or connections.', async row => {
    row.inventoryBefore = await inventory();
    memberPage = await signIn(memberKey);
    await openPersonalSetup(memberPage);
    const select = id => memberPage.getByTestId('setup-' + id).click();
    await select('job-other');
    await memberPage.getByTestId('setup-job-other-input').fill(job);
    await select('job-apply');
    row.writes = await finishPersonalSetup(memberPage, {
      openSettings: () => open(memberPage, '/settings?area=setup'),
      writeSetup, services: ['slack', 'jira'], environment: 'prod',
    });
    await screenshot(memberPage, 'member-custom-settings');
    row.memberSetup = await api(setupPath, memberKey);
    assert.equal(row.memberSetup.first_job, job);
    assert.deepEqual(row.memberSetup.services, ['slack', 'jira']);
    await memberPage.context().close();
    memberPage = await signIn(memberKey);
    await memberPage.waitForURL(url => url.pathname === '/cockpit/chat');
    const starter = memberPage.getByTestId('chat-starter-first-job');
    const composer = memberPage.getByTestId('chat-composer-input');
    await shown(starter);
    assert.equal(await memberPage.getByTestId('setup-conversation').isVisible(), false);
    row.homeStarter = await starter.innerText();
    assert.equal(row.homeStarter, job);
    await starter.click();
    row.homePrompt = await composer.inputValue();
    for (const fragment of [job, 'Slack', 'Jira']) assert.ok(row.homePrompt.includes(fragment), fragment);
    await screenshot(memberPage, 'member-home-first-job');
    await open(memberPage, '/chat/new');
    await shown(starter);
    assert.equal(await starter.innerText(), row.homeStarter);
    await composer.fill('');
    await starter.click();
    row.newChatPrompt = await composer.inputValue();
    assert.equal(row.newChatPrompt, row.homePrompt);
    await screenshot(memberPage, 'member-new-chat-first-job');
    row.inventoryAfter = await inventory();
    assert.deepEqual(row.inventoryAfter, row.inventoryBefore);
  });
  await goal('task-environment-isolation', 'New tasks start in each person’s distinct saved environment.', async row => {
    row.preferences = { admin: await api(setupPath, admin), member: await api(setupPath, memberKey) };
    assert.equal(row.preferences.admin.default_environment, 'dev');
    assert.equal(row.preferences.member.default_environment, 'prod');
    row.environmentControls = [];
    for (const environment of ['dev', 'prod']) {
      const connector = await api('/v1/connectors', memberKey, {
        name: 'Unbound environment fixture ' + environment, slug: 'qa-settings-' + environment,
        driver: 'http', auth_type: 'none', base_url: 'https://fixture.example.test', environment,
      });
      row.environmentControls.push({ id: connector.id, environment: connector.environment });
    }
    row.consumers = {};
    for (const [role, page, key, env] of [['admin', adminPage, admin, 'dev'], ['member', memberPage, memberKey, 'prod']]) {
      row.consumers[role] = await task(page, key, env, role);
    }
  });
  await goal('workflow-review-opens-in-production', 'An ordinary first approval opens in Production for both personal defaults. Leaving the review preserves the inactive draft.', async row => {
    row.reviews = [];
    for (const [label, key, env] of [['admin', admin, 'dev'], ['member', memberKey, 'prod'], ['member-repeat', memberKey, 'prod']]) {
      if ((await api(setupPath, key)).default_environment !== env) {
        const response = await fetch(base + setupPath, { method: 'PUT',
          headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
          body: JSON.stringify({ default_environment: env }), signal: AbortSignal.timeout(15000) });
        assert.equal(response.status, 200);
      }
      assert.equal((await api(setupPath, key)).default_environment, env);
      const page = await signIn(key);
      try {
        const review = { label, ...await workflow(page, key, env, label) };
        row.reviews.push(review);
        if (review.requested !== 'prod' || review.selectedEnvironment !== 'prod' ||
          review.digest !== review.previews.prod.digest || review.offersEnvironmentChoice ||
          review.activeVersionAfterLeaving !== null || review.draftAfterLeaving !== review.draftVersionId) {
          row.status = 'failed';
          process.exitCode = 1;
        }
      } finally {
        await page.context().close();
      }
      save();
    }
  });
} finally {
  save();
  await browser?.close();
}
