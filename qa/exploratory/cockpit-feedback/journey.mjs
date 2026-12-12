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
const evidence = runtime + '/evidence';
const run = randomUUID().slice(0, 8);
const report = {
  release: process.env.QA_RELEASE_TAG ?? PIN.tag,
  suite: 'cockpit-feedback',
  run,
  startedAt: new Date().toISOString(),
  goals: [],
};
let admin;
let browser;
const pages = [];

function safeError(error) {
  return String(error?.message ?? error).split('\n').slice(0, 4).join('\n');
}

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
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  const page = await context.newPage();
  pages.push(page);
  const chooser = await page.goto(base + '/v1/identity/login/start?redirect_to=/cockpit');
  assert.equal(chooser?.status(), 200);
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

async function setDiagnostics(page, enabled) {
  const control = page.getByTestId('feedback-diagnostics');
  await control.waitFor({ timeout: 10_000 });
  const isEnabled = async () => {
    const state = await control.getAttribute('data-state');
    const aria = await control.getAttribute('aria-checked');
    return state === 'checked' || aria === 'true';
  };
  if ((await isEnabled()) !== enabled) await control.click();
  assert.equal(await isEnabled(), enabled, 'diagnostic control reflects requested choice');
}

async function submitFeedback(page, { marker, diagnostics }, note) {
  const omittedQuery = marker + '-QUERY-ONLY';
  const message = 'Synthetic remote QA feedback. Reproduction breadcrumb: ' + marker + '\nGrün sample – preserve the second line.';
  await page.goto(base + '/cockpit/settings?area=help&qa_feedback=' + omittedQuery);
  assert.equal(new URL(page.url()).searchParams.get('qa_feedback'), omittedQuery);
  await page.getByTestId('settings-help-report-open').click();
  await page.getByTestId('feedback').waitFor({ timeout: 10_000 });
  await page.getByTestId('feedback-kind-bug').click();
  await page.getByTestId('feedback-message').fill(message);
  await setDiagnostics(page, !diagnostics);
  await setDiagnostics(page, diagnostics);
  if (diagnostics) {
    await page.getByTestId('feedback-diagnostics-view').click();
    const preview = page.getByTestId('feedback-diagnostics-preview');
    await preview.waitFor({ timeout: 10_000 });
    assert.ok(!(await preview.innerText()).includes(omittedQuery), 'diagnostic preview omits the query marker');
  }
  await page.screenshot({
    path: evidence + '/feedback-choice-' + (diagnostics ? 'on' : 'off') + '.png',
    animations: 'disabled',
  });

  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === '/v1/feedback',
      { timeout: 15_000 },
    ),
    page.getByTestId('feedback-submit').click(),
  ]);
  const payload = response.request().postDataJSON();
  const submitted = await response.json().catch(() => null);
  note({ submission: { http: response.status(), feedbackId: submitted?.id,
    intakeItemId: submitted?.intake_item_id, replayed: submitted?.replayed, code: submitted?.code } });
  assert.equal(response.status(), 201, 'released Cockpit feedback submission succeeds');
  assert.match(String(submitted?.id ?? ''), /^[0-9a-f-]{16,}$/i, 'feedback response supplies id');
  assert.match(
    String(submitted?.intake_item_id ?? ''),
    /^[0-9a-f-]{16,}$/i,
    'feedback response supplies Inbox item id',
  );
  assert.equal(submitted?.replayed, false, 'new user report is not a replay');
  await page.getByText(/^(Thanks, your report has arrived|Danke, dein Bericht ist angekommen)$/)
    .waitFor({ timeout: 10_000 });

  const attachmentNames = Array.isArray(payload?.attachments)
    ? payload.attachments.map((file) => file?.filename).filter(Boolean)
    : [];
  const sentDiagnostics = Boolean(payload?.diagnostics && typeof payload.diagnostics === 'object');
  assert.equal(payload.message, message, 'browser sends the exact synthetic multiline message');
  assert.ok(!JSON.stringify(payload.diagnostics ?? {}).includes(omittedQuery), 'sent diagnostics omit the query marker');
  const sentDiagnosticAttachment = attachmentNames.includes('subkit-cockpit-diagnostics.json');
  assert.equal(sentDiagnostics, diagnostics, 'outbound browser request honours diagnostic choice');
  assert.equal(
    sentDiagnosticAttachment,
    diagnostics,
    'outbound browser request includes diagnostic attachment only when chosen',
  );
  return {
    feedbackId: submitted.id,
    intakeItemId: submitted.intake_item_id,
    diagnostics,
    message,
    omittedQuery,
    outbound: {
      hasDiagnosticsObject: sentDiagnostics,
      hasDiagnosticAttachment: sentDiagnosticAttachment,
      attachmentNames,
      route: payload.diagnostics?.route,
    },
  };
}

async function readFeedbackAsIndependentMember(readerKey, sent, authorId, marker, evidenceName, note) {
  const itemId = sent.intakeItemId;
  const item = (await request('/v1/intake/items/' + itemId, { expected: 200, key: readerKey })).json;
  const observation = { id: item.id, category: item.category, state: item.state, title: item.title,
    body: item.body, collectedByAuthor: item.collected_by?.id === authorId };
  note({ readerApi: observation });
  assert.equal(item.id, itemId);
  assert.ok(observation.collectedByAuthor, 'item is attributed to the signed-in author');
  assert.equal(item.category, 'feedback', 'Inbox item category is feedback');
  assert.equal(item.state, 'collected', 'feedback item has persisted collection state');
  assert.equal(item.title, 'Bug report: ' + sent.message.split('\n')[0]);
  assert.ok(item.body.startsWith(sent.message + '\n\n'), 'persistent Inbox body starts with the exact multiline message');
  assert.ok(item.body.includes('- Report id: ' + sent.feedbackId), 'stored body identifies the returned feedback report');
  assert.equal(item.body.includes('## Diagnostics'), sent.diagnostics);
  assert.equal(item.body.includes('subkit-cockpit-diagnostics.json'), sent.diagnostics);
  assert.ok(!item.body.includes(sent.omittedQuery), 'stored body omits the diagnostic query marker');

  const readerPage = await openCockpit(readerKey);
  await readerPage.goto(base + '/cockpit/intake?category=feedback');
  await readerPage.getByText(item.title, { exact: true }).first().click({ timeout: 15_000 });
  await readerPage.waitForURL(url => url.pathname.endsWith('/' + itemId));
  await readerPage.getByText(marker, { exact: false }).first().waitFor({ timeout: 15_000 });
  await readerPage.getByText(sent.message.split('\n')[1], { exact: false }).first()
    .waitFor({ timeout: 15_000 });
  await readerPage.screenshot({
    path: evidence + '/feedback-independent-reader-' + evidenceName + '.png',
    animations: 'disabled',
  });
  return {
    readerAuthorization: 'member browser session plus GET /v1/intake/items/:id returned 200',
    item: observation,
  };
}

async function goal(id, expectation, work) {
  const entry = { id, expectation, status: 'pending', observations: [] };
  report.goals.push(entry);
  try {
    await work((fact) => entry.observations.push(fact));
    entry.status = 'passed';
  } catch (error) {
    entry.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
    entry.error = safeError(error);
    process.exitCode = 1;
  }
}

try {
  mkdirSync(evidence, { recursive: true, mode: 0o700 });
  const boot = (
    await request('/v1/bootstrap/complete', {
      method: 'POST',
      expected: 200,
      body: {
        token: bootstrapToken,
        admin_email: 'feedback-admin@example.test',
        tenant_name: 'Synthetic Feedback QA',
      },
    })
  ).json;
  admin = boot.api_key;
  assert.ok(admin, 'workspace bootstrap issues the admin key');

  const author = await createUser('feedback-author@example.test', 'Feedback author');
  const reader = await createUser('feedback-reader@example.test', 'Independent Inbox reader');
  const authorKey = await issueKey(author.id, 'Synthetic feedback author');
  assert.notEqual(author.id, reader.id);
  const readerKey = await issueKey(reader.id, 'Synthetic Inbox reader');

  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium',
    args: ['--no-sandbox', '--no-proxy-server'],
  });
  report.chromium = browser.version();
  const authorPage = await openCockpit(authorKey);

  await goal(
    'member-reports-feedback-and-independent-member-reads-it',
    'A member reports a Bug via the visible Cockpit dialog with diagnostics deliberately off; the confirmation and IDs are returned, then an independent member finds the same persisted Inbox feedback item in a fresh Cockpit session.',
    async (note) => {
      const marker = 'FEEDBACK-QA-NO-DIAGNOSTICS-' + run;
      const sent = await submitFeedback(authorPage, { marker, diagnostics: false }, note);
      await authorPage.screenshot({
        path: evidence + '/feedback-author-confirmed.png',
        animations: 'disabled',
      });
      const received = await readFeedbackAsIndependentMember(readerKey, sent, author.id, marker, 'no-diagnostics', note);
      note({ marker, ...sent, ...received });
    },
  );

  await goal(
    'member-can-opt-into-diagnostics',
    'A member explicitly turns diagnostics on in the visible Cockpit dialog. The released browser request carries both the diagnostics object and documented diagnostic attachment, while the feedback itself remains visible to the independent Inbox reader.',
    async (note) => {
      const marker = 'FEEDBACK-QA-DIAGNOSTICS-' + run;
      const sent = await submitFeedback(authorPage, { marker, diagnostics: true }, note);
      const received = await readFeedbackAsIndependentMember(readerKey, sent, author.id, marker, 'diagnostics', note);
      note({ marker, ...sent, ...received });
    },
  );
} catch (error) {
  report.infrastructureError = safeError(error);
  process.exitCode = 1;
} finally {
  for (const page of pages) await page.context().close().catch(() => {});
  await browser?.close();
  report.endedAt = new Date().toISOString();
  writeFileSync(evidence + '/feedback-journey.json', JSON.stringify(report, null, 2) + '\n');
}
