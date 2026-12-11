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
  await page.getByTestId('tasks-new').click();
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
  const environmentControls = dialog.getByTestId('authority-environment');
  const initialPreviews = [];
  const track = response => {
    const url = new URL(response.url());
    if (url.pathname.startsWith(path + '/versions/') && url.pathname.endsWith('/authority-preview')) {
      initialPreviews.push({ environment: url.searchParams.get('environment'), http: response.status() });
    }
  };
  page.on('response', track);
  await page.getByTestId('workflow-automation').getByRole('button', { name: /approve/i }).first().click();
  await shown(environmentControls);
  const radios = environmentControls.getByRole('radio', { checked: true });
  const selection = (await radios.getAttribute('data-testid')).split('-').at(-1);
  page.off('response', track);
  await screenshot(page, label + '-workflow-initial');
  const control = dialog.getByTestId('authority-environment-' + (selection === 'dev' ? 'prod' : 'dev'));
  const [override] = await Promise.all([
    page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname.startsWith(path + '/versions/') && url.pathname.endsWith('/authority-preview') &&
        url.searchParams.get('environment') !== selection;
    }),
    control.click(),
  ]);
  assert.equal(override.status(), 200);
  const overrideSelected = (await radios.getAttribute('data-testid')).split('-').at(-1);
  assert.notEqual(overrideSelected, selection);
  await screenshot(page, label + '-workflow-override');
  await open(page, '/');
  const saved = await api(path, key);
  assert.equal(saved.current_version_id, null);
  return { workflowId: draft.workflow_id, draftVersionId: draft.version_id, expectedEnvironment: env,
    selectedEnvironment: selection, previews, initialPreviews, overrideSelected, overrideHttp: override.status(),
    activeVersionAfterLeaving: saved.current_version_id };
}

let member, memberKey, adminPage, memberPage;
try {
  const boot = await api('/v1/bootstrap/complete', null, { token, admin_email: 'settings-admin@example.test',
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
  await goal('first-job-services', 'A member’s custom job and services personalize real Chat and First Steps without creating workflows or connections.', async row => {
    row.inventoryBefore = await inventory();
    memberPage = await signIn(memberKey);
    await openPersonalSetup(memberPage);
    const select = id => memberPage.getByTestId('setup-' + id).click();
    await select('job-other');
    await memberPage.getByTestId('setup-job-other-input').fill(job);
    await select('job-apply');
    await select('service-slack');
    await select('service-jira');
    await select('services-apply');
    await select('approver-self');
    await select('env-prod');
    await screenshot(memberPage, 'member-custom-environment');
    await select('notify-immediately');
    await screenshot(memberPage, 'member-custom-summary');
    row.write = await writeSetup(memberPage, () => select('accept'));
    assert.equal(row.write.http, 200);
    row.memberSetup = await api(setupPath, memberKey);
    assert.equal(row.memberSetup.first_job, job);
    assert.deepEqual(row.memberSetup.services, ['slack', 'jira']);
    await memberPage.context().close();
    memberPage = await signIn(memberKey);
    await noPrompt(memberPage);
    const starter = memberPage.getByTestId('chat-starter-first-job');
    row.chatStarter = await starter.innerText();
    assert.ok(row.chatStarter.includes(job));
    await starter.click();
    row.chatPrompt = await memberPage.getByTestId('chat-composer-input').inputValue();
    for (const fragment of [job, 'Slack', 'Jira']) assert.ok(row.chatPrompt.includes(fragment), fragment);
    await screenshot(memberPage, 'member-chat-first-job');
    await open(memberPage, '/');
    const checklist = memberPage.getByTestId('start-checklist');
    await shown(checklist.getByText('Set up “' + job + '”', { exact: true }));
    row.firstSteps = await checklist.innerText();
    const capabilities = await memberPage.evaluate(async () => {
      const response = await fetch('/v1/cockpit/bootstrap');
      return (await response.json()).permissions;
    });
    row.canConnect = capabilities.includes('connector:write');
    assert.equal(row.canConnect, true);
    assert.match(row.firstSteps, /Slack · Jira/);
    await screenshot(memberPage, 'member-first-steps');
    await checklist.getByText('Set up “' + job + '”', { exact: true }).click();
    await memberPage.waitForURL(/\/cockpit\/chat\/new/);
    assert.equal(await memberPage.getByTestId('chat-composer-input').inputValue(), row.chatPrompt);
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
  await goal('workflow-review-environment', 'New workflow reviews start in each person’s saved environment when both are eligible.', async row => {
    row.reviews = [];
    for (const [label, existingPage, key, env] of [['admin', adminPage, admin, 'dev'],
      ['member', memberPage, memberKey, 'prod'], ['member-repeat', null, memberKey, 'prod']]) {
      const page = existingPage ?? await signIn(key);
      try {
        assert.equal((await api(setupPath, key)).default_environment, env);
        row.reviews.push({ label, ...await workflow(page, key, env, label) });
      } finally {
        await page.context().close();
      }
      save();
    }
    const [baseline, memberFirst, memberRepeat] = row.reviews;
    assert.equal(baseline.selectedEnvironment, 'dev');
    if ([memberFirst, memberRepeat].every(review => review.selectedEnvironment === 'dev' &&
      review.overrideSelected === 'prod' && review.previews.prod.eligible && review.previews.dev.eligible)) {
      row.status = 'failed';
      row.actual = 'Both new member workflow reviews start in Test despite personal Production default and a successful manual Production override.';
      process.exitCode = 1;
      return;
    }
    assert.ok([memberFirst, memberRepeat].every(review => review.selectedEnvironment === 'prod'));
  });
} finally {
  save();
  await browser?.close();
}
