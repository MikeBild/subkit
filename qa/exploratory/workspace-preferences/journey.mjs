import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
if (!base || !runtime || !bootstrapToken) {
  throw new Error('QA_BASE, QA_RUNTIME and SUBKIT_BOOTSTRAP_KEY are required');
}

assert.equal(new URL(base).hostname, '127.0.0.1', 'managed fixture must use IPv4 loopback');
async function request(path, { expected, method = 'GET', key = admin, body } = {}) {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(20_000),
    headers: {
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => null);
  if (expected) {
    assert.ok(
      [expected].flat().includes(response.status),
      method + ' ' + path + ' returned HTTP ' + response.status + ' ' + (json?.code ?? ''),
    );
  }
  return { status: response.status, json };
}

async function createUser(email, displayName) {
  const user = (
    await request('/v1/identity/users', {
      method: 'POST',
      expected: 201,
      body: { email, display_name: displayName, role: 'member', invite: {} },
    })
  ).json;
  await request('/v1/identity/invites/redeem', {
    method: 'POST',
    expected: 200,
    key: null,
    body: { token: user.invite.plaintext_token },
  });
  return user;
}

async function issueKey(userId, name) {
  return (
    await request('/v1/identity/api-keys', {
      method: 'POST',
      expected: 201,
      body: {
        owner_kind: 'user',
        owner_id: userId,
        name,
        expires_at: new Date(Date.now() + 45 * 60_000).toISOString(),
      },
    })
  ).json.plaintext_key;
}

async function openCockpit(key) {
  const context = await browser.newContext({ locale: "en-US", timezoneId: "UTC", viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/v1/identity/login/start',
    ),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(), 302, 'browser session starts from the released Cockpit login');
  await field.waitFor({ state: 'hidden' });
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(
    await page.evaluate(async () => (await fetch('/v1/cockpit/bootstrap')).status),
    200,
    'Cockpit browser session is authenticated',
  );
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4_500 }).then(() => true).catch(() => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  return page;
}


const evidence = runtime + '/evidence';
const report = { release: process.env.QA_RELEASE_TAG ?? PIN.tag, cases: [] };
let admin, browser, operator, author, operatorPage;
const setup = '/v1/identity/me/setup';
const test = (page, id) => page.getByTestId(id);
const settings = (page, area) => page.goto(base + '/cockpit/settings?area=' + area);
const shot = (page, name) => page.screenshot({ path: evidence + '/' + name + '.png', animations: 'disabled' });
const read = (path, key) => request(path, { key, expected: 200 }).then(response => response.json);
async function facts(page) {
  return page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    const data = await response.json();
    return { status: response.status, timezone: data.tenant.timezone, language: data.tenant.language,
      browserTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  });
}
async function zone(page, id, name) {
  await test(page, id).click();
  await test(page, id + '-search').fill(name.split('/').at(-1).replaceAll('_', ' '));
  await page.locator('[data-testid="' + id + '-option"][data-zone="' + name + '"]').click();
}
async function workspaceZone(name, label) {
  await settings(operatorPage, 'workspace');
  await zone(operatorPage, 'settings-workspace-timezone', name);
  await shot(operatorPage, label);
  const [response] = await Promise.all([
    operatorPage.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/v1/identity/workspace'),
    test(operatorPage, 'settings-save').click(),
  ]);
  assert.equal(response.status(), 200);
  return { http: response.status(), requested: response.request().postDataJSON().timezone,
    saved: (await response.json()).timezone };
}
const workspace = 'America/Los_Angeles';
const personal = 'Asia/Tokyo';
const clock = zoneName => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zoneName, hourCycle: 'h23',
    hour: '2-digit', minute: '2-digit' }).formatToParts();
  const item = type => Number(parts.find(part => part.type === type).value);
  return item('hour') * 60 + item('minute');
};
const hm = minutes => [Math.floor((minutes + 1440) % 1440 / 60), (minutes + 1440) % 60]
  .map(value => String(value).padStart(2, '0')).join(':');
function workingHours(zoneName) {
  const now = clock(zoneName);
  return { mode: 'working_hours', from: hm(now - 60), to: hm(now + 60), days: [1, 2, 3, 4, 5, 6, 7] };
}
async function setHours(key) {
  await request(setup, { method: 'PUT', key, expected: 200, body: { notifications: workingHours(workspace) } });
}
async function notifications(page, label) {
  await settings(page, 'notifications');
  await test(page, 'settings-notification-more-toggle').click();
  const picked = test(page, 'settings-notification-timezone');
  await picked.waitFor();
  await shot(page, label);
  return { label: await picked.innerText(), quiet: await test(page, 'settings-notification-quiet-active').isVisible(),
    from: await test(page, 'settings-notification-from').inputValue(),
    until: await test(page, 'settings-notification-until').inputValue(), ...(await facts(page)) };
}
async function goal(id, expected, action) {
  const row = { id, expected, status: 'inconclusive' };
  report.cases.push(row);
  try {
    await action(row);
    if (row.status === 'inconclusive') row.status = 'passed';
  } catch (error) {
    row.error = String(error.message).split('\n').slice(0, 8).join('\n');
  }
  if (row.status !== 'passed') process.exitCode = 1;
  writeFileSync(evidence + '/workspace-preferences.json', JSON.stringify(report, null, 2) + '\n');
}

try {
  mkdirSync(evidence, { recursive: true });
  const boot = (await request('/v1/bootstrap/complete', { key: null, method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'preferences-admin@example.test',
      tenant_name: 'Synthetic Dispatch Team', llm_provider: 'mock', llm_api_key: 'mock' } })).json;
  admin = boot.api_key;
  operator = await issueKey(boot.user_id, 'Synthetic workspace administrator');
  const existing = await createUser('existing-member@example.test', 'Existing teammate');
  author = await issueKey(existing.id, 'Existing synthetic member');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium' });
  report.chromium = browser.version();
  operatorPage = await openCockpit(operator);
  let freshMember, freshKey, originalPage;

  await goal('workspace-zone-preserves-existing-personal-override',
    'Existing member keeps their explicitly selected Tokyo timezone after the administrator changes the workspace default, and the same work-window becomes quiet in Tokyo.', async row => {
    originalPage = await openCockpit(author);
    await setHours(author);
    row.baseline = await notifications(originalPage, 'existing-before-override');
    const [saved] = await Promise.all([
      originalPage.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === setup),
      zone(originalPage, 'settings-notification-timezone', personal),
    ]);
    assert.equal(saved.status(), 200);
    row.override = await read(setup, author);
    assert.equal(row.override.timezone, personal);
    await originalPage.context().close();
    row.workspaceChange = await workspaceZone(workspace, 'administrator-workspace-zone');
    assert.equal(row.workspaceChange.saved, workspace);
    originalPage = await openCockpit(author);
    row.reopened = await notifications(originalPage, 'existing-member-override');
    row.independent = await read(setup, author);
    assert.equal(row.reopened.timezone, workspace);
    assert.equal(row.independent.timezone, personal);
    assert.match(row.reopened.label, /Tokyo/);
    assert.equal(row.reopened.quiet, true);
  });

  await goal('new-member-inherits-workspace-zone-for-working-hours',
    'A new member who never chooses a personal zone inherits the changed workspace zone, so working hours are active in Los Angeles despite the browser running UTC.', async row => {
    const newcomer = await createUser('new-member@example.test', 'New teammate');
    const key = freshKey = await issueKey(newcomer.id, 'New synthetic member');
    freshMember = await openCockpit(key);
    await setHours(key);
    await freshMember.context().close();
    freshMember = await openCockpit(key);
    row.independent = await read(setup, key);
    row.reopened = await notifications(freshMember, 'new-member-workspace-default');
    assert.equal(row.reopened.timezone, workspace);
    assert.equal(row.reopened.browserTimeZone, 'UTC');
    assert.equal(row.independent.timezone, null);
    assert.match(row.reopened.label, /Los Angeles/);
    assert.equal(row.reopened.quiet, false);
  });

  await goal('new-workflow-schedule-consumes-workspace-timezone',
    'A new schedule preview and its persisted time zone follow the team timezone described in Settings › Workspace and the release guide.', async row => {
    assert.equal((await facts(operatorPage)).timezone, workspace);
    row.attempts = [];
    for (const [index, [page, key]] of [[operatorPage, operator], [freshMember, freshKey]].entries()) {
      assert.ok(page);
      const draft = (await request('/v1/workflows/drafts', { method: 'POST', key, expected: 201,
        body: { definition: { name: 'Synthetic dispatch ' + index, slug: 'qa-dispatch-' + index,
          input_schema: { type: 'object', required: ['marker'], properties: { marker: { type: 'string', title: 'Fixture marker' } } },
          steps: [{ id: 'one', kind: 'transform', language: 'javascript', expression: 'return { check: 1 };' }] } } })).json;
      const path = '/v1/workflows/' + draft.workflow_id;
      const preview = await read(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', key);
      const activation = await page.evaluate(async ({ path, version, digest }) => {
        const boot = await (await fetch('/v1/cockpit/bootstrap')).json();
        const response = await fetch(path + '/activate-draft', { method: 'POST',
          headers: { 'content-type': 'application/json', 'x-subkit-csrf': boot.csrf_token },
          body: JSON.stringify({workflow_version_id: version, expected_current_version_id: null,
            expected_manifest_digest: digest, execution_environment: 'dev'}) });
        return { http: response.status, code: (await response.json()).code };
      }, { path, version: draft.version_id, digest: preview.digest });
      assert.equal(activation.http, 200, JSON.stringify(activation));
      await page.goto(base + '/cockpit/workflows/' + draft.workflow_id);
      const scheduleTab = test(page, 'workflow-invocation-tab-schedule');
      if (!await scheduleTab.isVisible()) {
        const section = test(page, 'workflow-section-use-toggle');
        if (await section.isVisible()) await section.click();
        const technical = test(page, 'workflow-use-technical-toggle');
        if (!await scheduleTab.isVisible() && await technical.isVisible()) await technical.click();
      }
      await scheduleTab.click();
      await test(page, 'schedule-create').click();
      const dialog = test(page, 'schedule-dialog');
      const previewText = await dialog.innerText();
      const scheduleTime = dialog.locator('#schedule-time');
      // Set a time over an hour ahead in the browser zone, safely beyond fixture teardown.
      const next = hm(clock('UTC') + 90);
      await scheduleTime.fill(next);
      await test(dialog, 'schedule-inputs').getByRole('textbox').fill('synthetic dispatch');
      await shot(page, 'schedule-preview-' + index);
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/schedules'),
        dialog.locator('button[type=submit]').click(),
      ]);
      const posted = response.request().postDataJSON();
      if (response.status() !== 201) {
        row.rejected = { http: response.status(), posted, body: await response.json() };
        assert.equal(response.status(), 201, JSON.stringify(row.rejected));
      }
      const list = await read('/v1/schedules?workflow_id=' + draft.workflow_id, key);
      const stored = list.schedules[0];
      row.attempts.push({ workflowId: draft.workflow_id, scheduleId: stored.id, previewText, facts: await facts(page),
        posted, stored: { timezone: stored.timezone, cron: stored.cron } });
      await request('/v1/schedules/' + stored.id, { method: 'DELETE', key, expected: [200, 204] });
    }
    if (row.attempts.every(attempt => attempt.previewText.includes('UTC') && attempt.stored.timezone === 'UTC')) {
      row.status = 'failed';
      row.actual = 'Both new previews and persisted schedules use UTC from browser settings despite the workspace default America/Los_Angeles.';
    } else {
      assert.ok(row.attempts.every(attempt => attempt.stored.timezone === workspace));
    }
  });
} finally {
  writeFileSync(evidence + '/workspace-preferences.json', JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
}
