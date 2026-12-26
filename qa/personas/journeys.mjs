import nativeAssert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
import { adminKey, base, cli, http, mcpExecution } from './client.mjs';

import { evidence, startCase, beginStep, recordComparison, recordEvidence, finishCase } from './results.mjs';

const assert = new Proxy(nativeAssert, {
  get(target, property, receiver) {
    const value = Reflect.get(target, property, receiver);
    if (!['equal', 'strictEqual', 'deepEqual', 'deepStrictEqual', 'ok', 'match'].includes(property)) return value;
    return (...args) => {
      const [actual, expected] = property === 'ok' ? [Boolean(args[0]), true] : args;
      try {
        const result = value(...args);
        recordComparison(property, expected, actual, true);
        return result;
      } catch (error) {
        recordComparison(property, expected, actual, false);
        throw error;
      }
    };
  },
});
const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});
let workflow;
let review;
let step;
let proofs;

function at(name) {
  step = name;
  beginStep(name);
}
function prove(data) {
  proofs.push({ step, ...data });
  recordEvidence({ step, ...data });
}
async function screenshot(page, name) {
  await page.screenshot({
    path: evidence + '/' + name + '.png',
    mask: [page.locator('input, textarea, [contenteditable="true"]')],
    timeout: 10000,
  });
  prove({ screenshot: name + '.png' });
}

async function signIn(context, key, beforeLogin) {
  const page = await context.newPage();
  async function submit(showBeforeLogin) {
    async function openChooser() {
      const response = await page.goto(base + '/v1/identity/login/start?redirect_to=/cockpit', {
        waitUntil: 'domcontentloaded',
      });
      recordEvidence(response?.status() ?? null, 'chooserHttpStatus');
      return response;
    }
    let chooser = await openChooser();
    if (chooser?.status() === 429) {
      const seconds = Number(chooser.headers()['retry-after']);
      if (Number.isInteger(seconds) && seconds > 0 && seconds <= 120) {
        recordEvidence(seconds, 'chooserRetryAfterSeconds');
        await delay(seconds * 1000);
        chooser = await openChooser();
      }
    }
    nativeAssert.equal(chooser?.status(), 200, 'the browser sign-in chooser loads');
    const signIn = page.getByTestId('auth-provider-api-key');
    await signIn.waitFor();
    if (showBeforeLogin && beforeLogin) await beforeLogin(page);
    await signIn.click();
    const input = page.locator('input[name="api_key"]');
    await input.fill(key);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/v1/identity/login/start'),
      input.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
    ]);
    return response;
  }
  let login = await submit(true);
  if (login.status() === 429) {
    const retryAfter = Number(login.headers()['retry-after']);
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
    prove({ loginStatus: 429, cooldownSeconds: seconds });
    if (seconds <= 120) {
      await new Promise(resolve => setTimeout(resolve, (seconds + 1) * 1000));
      login = await submit(false);
    }
  }
  assert.equal(login.status(), 302);
  await page.locator('input[name="api_key"]').waitFor({ state: 'hidden' });
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const bootstrap = await http('/v1/cockpit/bootstrap', 200, { session: { page } });
  return { context, page, csrf: bootstrap.csrf_token };
}

async function workspaceUser(name, role, customRoleId) {
  const created = await http('/v1/identity/users', 201, {
    method: 'POST',
    body: { email: name.toLowerCase().replaceAll(' ', '-') + '@subkit-qa.example', display_name: name, role, invite: {} },
  });
  const joined = await http('/v1/identity/invites/redeem', 200, {
    key: null, method: 'POST', body: { token: created.invite.plaintext_token },
  });
  assert.ok(joined.user_id === created.id);
  if (customRoleId) {
    await http('/v1/rbac/users/' + created.id + '/role', 200, {
      method: 'POST', body: { role_id: customRoleId },
    });
  }
  const issued = await http('/v1/identity/api-keys', 201, {
    body: { owner_kind: 'user', owner_id: created.id, name: name + ' QA browser',
      expires_at: new Date(Date.now() + 20 * 60_000).toISOString() },
    method: 'POST',
  });
  return { id: created.id, key: issued.plaintext_key };
}

const pure = {
  name: 'Persona daily summary', slug: 'persona-daily-summary',
  steps: [{ kind: 'transform', id: 'result', language: 'javascript', expression: 'return 1;' }],
};
async function createDraft(definition, key = adminKey) {
  return http('/v1/workflows/drafts', 201, { key, method: 'POST', body: { definition } });
}
async function fixtureCount() {
  const response = await fetch(process.env.QA_FIXTURE_BASE + '/count', { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return (await response.json()).count;
}
async function showWorkflows(page) {
  await page.goto(base + '/cockpit/workflows');
  const skip = page.getByTestId('setup-skip');
  const heading = page.getByRole('heading', { name: 'Workflows', exact: true }).first();
  await skip.or(heading).first().waitFor();
  if (await skip.isVisible()) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
    await page.goto(base + '/cockpit/workflows');
  }
  await heading.waitFor();
}

const journeys = {
  async 'first-cockpit'() {
    for (const [locale, viewport] of [
      ['en', { width: 1440, height: 900 }],
      ['de', { width: 390, height: 844 }],
    ]) {
      at(locale + '-authenticate');
      const context = await browser.newContext({ viewport, locale: locale === 'en' ? 'en-US' : 'de-DE' });
      try {
        const { page } = await signIn(context, adminKey, async page => {
          assert.equal(await page.locator('html').getAttribute('lang'), locale);
          assert.equal(await page.getByTestId('auth-provider-api-key').innerText(),
            locale === 'en' ? 'Sign in with API key' : 'Mit API-Key anmelden');
          await screenshot(page, locale + '-sign-in');
        });
        at(locale + '-navigation');
        await showWorkflows(page);
        const label = locale === 'en' ? 'Inbox' : 'Eingang';
        const inbox = page.getByTestId('nav-intake');
        await inbox.waitFor();
        // The rail item carries the shared inbox count badge since #1703 (5f89c49ac).
        assert.match((await inbox.innerText()).trim(), new RegExp(`^${label}(?:\\s*\\d+)?$`));
        await inbox.click();
        await page.waitForURL(/\/cockpit\/intake\/?$/);
        const title = page.getByTestId('inbox-page').getByRole('heading', { level: 1 });
        await title.waitFor();
        assert.match((await title.innerText()).trim(), new RegExp(`^${label}(?:\\s*\\d+)?$`));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        prove({ locale, viewport, navigation: 'inbox', horizontalOverflow: false });
        await screenshot(page, locale + '-inbox');
      } finally {
        await context.close();
      }
    }
  },
  async 'draft-author'() {
    at('create');
    const author = await workspaceUser('Persona Author', 'member');
    const initial = await createDraft(pure, author.key);
    assert.equal(initial.current_version_id, null);
    assert.equal(initial.version, 1);
    const path = '/v1/workflows/' + initial.workflow_id + '/draft';
    at('edit');
    const definition = { ...pure, steps: [{ ...pure.steps[0], expression: 'return 2;' }] };
    const body = { definition, expected_draft_version_id: initial.version_id };
    const changed = await http(path, 200, { key: author.key, method: 'PUT', body });
    assert.equal(changed.version, 2);
    assert.ok(changed.digest !== initial.digest);
    at('reload');
    workflow = await http(path, 200, { key: author.key });
    assert.equal(workflow.version_id, changed.version_id);
    assert.equal(workflow.definition.steps[0].expression, 'return 2;');
    assert.equal(workflow.current_version_id, null);
    prove({ workflowId: workflow.workflow_id, versionId: workflow.version_id, version: 2, active: false });
  },
  async 'returning-operator'() {
    at('open-fresh-browser-session');
    const saved = workflow ?? await createDraft({ ...pure, name: 'Persona operator draft', slug: 'persona-operator-draft' });
    const context = await browser.newContext({ locale: 'en-US' });
    try {
      const session = await signIn(context, adminKey);
      await showWorkflows(session.page);
      at('recover-draft');
      const loaded = await http('/v1/workflows/' + saved.workflow_id + '/draft', 200, { session });
      assert.equal(loaded.version_id, saved.version_id);
      assert.equal(loaded.digest, saved.digest);
      await session.page.getByText('All', { exact: true }).filter({ visible: true }).first().click();
      await session.page.getByText(saved.definition.name, { exact: true }).filter({ visible: true }).first().waitFor();
      prove({ workflowId: loaded.workflow_id, versionId: loaded.version_id, freshBrowserContext: true });
      await screenshot(session.page, 'returning-operator');
    } finally {
      await context.close();
    }
  },
  async 'human-reviewer'() {
    at('prepare-two-person-review');
    const second = await workspaceUser('Persona Reviewer', 'admin');
    const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
    try {
      const [first, reviewer] = await Promise.all([signIn(contexts[0], adminKey), signIn(contexts[1], second.key)]);
      const policy = await http('/v1/workspace/approval-policy', 200, {
        session: first, method: 'PUT', body: { workflow_approvals: 'pair' },
      });
      assert.equal(policy.workflow_approvals, 'pair');
      at('configure-local-fixture');
      cli(['settings', 'set', 'egress.mode', '"permissive"']);
      // The replica picks up the active settings revision asynchronously.
      let mode;
      for (let attempt = 0; attempt < 15; attempt++) {
        mode = cli(['settings', 'get', 'egress.mode']).value;
        if (mode === 'permissive') break;
        await delay(1000);
      }
      assert.equal(mode, 'permissive');
      const connector = await http('/v1/connectors', 201, { method: 'POST', body: {
        name: 'Persona local notices', slug: 'persona-notices', driver: 'http',
        environment: 'dev', auth_type: 'none', base_url: 'http://fixture:8081',
      } });
      const draft = await createDraft({
        name: 'Persona local notice', slug: 'persona-local-notice',
        steps: [{ id: 'send', kind: 'request', method: 'POST', path: '/notices',
          connector_id: connector.id, body: { text: 'Synthetic persona notice' } }],
      });
      const path = '/v1/workflows/' + draft.workflow_id;
      const preview = await http(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200);
      const proposal = {
        workflow_version_id: draft.version_id, execution_environment: 'dev',
        expected_manifest_digest: preview.digest,
        valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
        max_runs: 1, activation: { expected_current_version_id: null },
      };
      const request = () => http(path + '/pair-approvals', 201, { session: first, method: 'POST', body: proposal });
      const decide = (id, decision) => http(path + '/pair-approvals/' + id + '/' + decision, decision === 'approve' ? 201 : 200, {
        session: reviewer, method: 'POST',
      });
      const run = (expected, idempotency_key, execution_authority_id) =>
        http('/v1/executions', expected, { method: 'POST', body: {
          source: 'saved', workflow_id: draft.workflow_id, input: {}, idempotency_key, execution_authority_id,
        } });
      at('decline');
      const pending = await request();
      assert.equal(pending.state, 'pending');
      const declined = await decide(pending.id, 'decline');
      assert.equal(declined.state, 'declined');
      await run(409, 'persona-declined');
      assert.equal(await fixtureCount(), 0);
      prove({ requestId: pending.id, state: declined.state, effectCount: 0 });
      at('approve-and-run-once');
      const renewed = await request();
      const { pair_approval: approved, authority } = await decide(renewed.id, 'approve');
      assert.equal(approved.state, 'approved');
      assert.equal(authority.id, approved.authority_id);
      assert.ok(approved.authority_id);
      prove({ requestId: renewed.id, state: approved.state, authorityId: authority.id });
      const ran = await run(200, 'persona-approved', approved.authority_id);
      const effectCount = await fixtureCount();
      prove({ executionId: ran.execution_id, status: ran.status, effectCount });
      if (ran.status !== 'succeeded') {
        const result = await http('/v1/executions/' + ran.execution_id + '/steps', 200);
        const rows = Array.isArray(result) ? result : result.items ?? [];
        const codes = rows.flatMap(row => [row.error?.code, row.request_meta?.status])
          .filter(value => Number.isInteger(value) || /^[a-z_]{1,64}$/.test(value ?? ''));
        prove({ executionStepCodes: codes });
      }
      assert.equal(ran.status, 'succeeded');
      assert.equal(effectCount, 1);
      review = { executionId: ran.execution_id, workflowId: draft.workflow_id, authorityId: approved.authority_id };
      at('verify-limit-and-audit');
      const refused = await run(409, 'persona-limit', approved.authority_id);
      // reference-pair-invites-pause.en.md:34-37: the approved run limit binds.
      // Observe the independent receiver before checking the refusal reason.
      const afterRefusalCount = await fixtureCount();
      prove({ repeatHttpStatus: 409, repeatRefusal: refused.code, afterRefusalCount });
      assert.equal(afterRefusalCount, 1);
      const { items } = await http('/v1/audit-log?limit=200', 200);
      const expectedEvents = [
        ['workflow.pair_approval_declined', draft.workflow_id, second.id],
        ['workflow.pair_approval_approved', draft.workflow_id, second.id],
        ['workflow.authority_granted', approved.authority_id],
        ['execution.completed', ran.execution_id],
      ];
      for (const [action, resourceId, actorId] of expectedEvents) {
        const entry = items.find(row => row.action === action && row.resource_id === resourceId
          && (!actorId || row.actor_id === actorId));
        if (!entry) {
          const error = new Error('Missing projected audit entry');
          error.diagnostic = { action, resourceId };
          throw error;
        }
        prove({ auditAction: action, auditId: entry.id, resourceId, ...(actorId ? { actorId } : {}) });
      }
      prove({ ...review, effectCount: 1, repeatRefusal: refused.code });
      assert.equal(refused.code, 'execution_authority_exhausted');
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  },
  async 'cli-mcp-reader'() {
    at('read-cli-and-mcp');
    const run = await resultFixture();
    const terminal = cli(['executions', 'get', run.executionId]);
    const agent = await mcpExecution(run.executionId);
    for (const result of [terminal, agent]) {
      assert.equal(result.id, run.executionId);
      assert.equal(result.workflow_id, run.workflowId);
      assert.equal(result.status, 'succeeded');
    }
    prove({ ...run, status: 'succeeded', surfaces: ['CLI', 'MCP'] });
  },
  async observer() {
    at('sign-in-as-viewer');
    const run = await resultFixture();
    const role = await http('/v1/rbac/roles', 201, {
      method: 'POST', body: { name: 'persona-viewer', description: 'Read synthetic workflow results' },
    });
    for (const permission of ['workflow:read', 'execution:read']) {
      await http('/v1/rbac/roles/' + role.id + '/permissions', 200, {
        method: 'POST', body: { permission },
      });
    }
    const viewer = await workspaceUser('Persona Observer', 'member', role.id);
    const context = await browser.newContext({ locale: 'en-US' });
    try {
      const session = await signIn(context, viewer.key);
      at('read-result');
      await session.page.goto(base + '/cockpit/runs/' + run.executionId);
      const result = await http('/v1/executions/' + run.executionId, 200, { session });
      assert.equal(result.workflow_id, run.workflowId);
      assert.equal(result.status, 'succeeded');
      if (run.authorityId) assert.equal(result.execution_authority_id, run.authorityId);
      const outcome = session.page.getByTestId('run-detail-done').filter({ visible: true }).first();
      await outcome.waitFor();
      // Shape-aware results (6b20a8d44) put completion in the header, not the output.
      const badge = session.page.getByTestId('run-detail-meta')
        .locator('[data-slot="status-badge"]').filter({ visible: true }).first();
      await badge.waitFor();
      assert.equal(await badge.getAttribute('data-state'), 'done');
      assert.equal((await badge.innerText()).trim(), 'Done');
      const heading = session.page.getByTestId('run-page').getByRole('heading', { level: 1 });
      assert.equal((await heading.innerText()).trim(),
        run.authorityId ? 'Persona local notice' : 'Persona result summary');
      assert.match(await outcome.innerText(),
        run.authorityId ? /(?:^|\n)persona-notice-1(?:\n|$)/ : /(?:^|\n)1(?:\n|$)/);
      prove({ ...run, status: result.status, role: 'persona-viewer' });
      await screenshot(session.page, 'observer-result');
    } finally {
      await context.close();
    }
  },
  async 'schedule-planner'() {
    at('create-distant-dev-schedule');
    const planned = await http('/v1/workflows', 201, { method: 'POST', body: {
      ...pure, name: 'Persona calendar summary', slug: 'persona-calendar-summary',
    } });
    const args = ['--workflow', planned.id];
    // Schedule more than a day out in UTC, including across month/year boundaries.
    const next = new Date(Date.now() + 3 * 86400000);
    const cron = `0 8 ${next.getUTCDate()} ${next.getUTCMonth() + 1} *`;
    const created = cli(['schedules', 'create', ...args, '--cron', cron, '--timezone', 'UTC', '--execution-mode', 'dev']);
    assert.equal(created.paused, false);
    for (const [verb, paused] of [['pause', true], ['resume', false]]) {
      at(verb);
      assert.equal(cli(['schedules', verb, created.id]).paused, paused);
      const listed = cli(['schedules', 'list', ...args]);
      assert.equal(listed.length, 1);
      assert.equal(listed[0].id, created.id);
      assert.equal(listed[0].paused, paused);
      assert.equal(listed[0].cron, cron);
      prove({ scheduleId: created.id, paused, cron, timezone: listed[0].timezone });
    }
  },
};

let fallback;
async function resultFixture() {
  if (review) return review;
  if (fallback) return fallback;
  const active = await http('/v1/workflows', 201, { method: 'POST', body: {
    ...pure, name: 'Persona result summary', slug: 'persona-result-summary',
  } });
  const result = await http('/v1/executions', 200, { method: 'POST', body: {
    source: 'saved', workflow_id: active.id, input: {}, idempotency_key: 'persona-result',
  } });
  assert.equal(result.status, 'succeeded');
  fallback = { executionId: result.execution_id, workflowId: active.id };
  return fallback;
}

let failures = 0;
try {
  for (const [id, run] of Object.entries(journeys)) {
    startCase(id);
    proofs = [];
    let status = 'passed';
    let diagnostic;
    try {
      await run();
    } catch (error) {
      failures++;
      status = 'failed';
      const source = error.stack?.match(/\b(?:journeys|client)\.mjs:\d+:\d+/)?.[0];
      diagnostic = { step, kind: error.name, source, ...error.diagnostic };
      for (const field of ['expected', 'actual']) {
        if (['boolean', 'number'].includes(typeof error[field]) || error[field] === null) {
          diagnostic[field] = error[field];
        }
      }
    }
    finishCase(id, status, diagnostic);
    console.log(id + ': ' + status + (diagnostic ? ' ' + JSON.stringify(diagnostic) : ''));
  }
} finally {
  await browser.close();
}
if (failures) process.exitCode = 1;
