import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';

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

async function openCockpit(key, locale = 'en-US') {
  const context = await browser.newContext({ locale, viewport: { width: 1280, height: 960 } });
  const page = await context.newPage();
  pages.push(page);
  const chooser = await page.goto(base + '/v1/identity/login/start?redirect_to=/cockpit');
  assert.equal(chooser?.status(), 200, 'the browser sign-in chooser loads');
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

const evidence = runtime + '/evidence';
const run = randomUUID().slice(0, 8);
const report = { release: process.env.QA_RELEASE_TAG??PIN.tag, startedAt: new Date().toISOString(), run, goals: [] };
let admin, browser, readerKey, author;
const pages = [];
const save = () => writeFileSync(evidence + '/feedback-offline.json', JSON.stringify(report, null, 2) + '\n');
const pathOf = message => new URL(message.url()).pathname;
const isFeedback = request => request.method() === 'POST' && pathOf(request) === '/v1/feedback';
const capture = (page, name) => page.screenshot({ path: evidence + '/' + name + '.png', animations: 'disabled' });
const submit = page => page.getByTestId('feedback-submit');
const plainFile = (name, body, mimeType = 'text/plain') => ({ name, mimeType, buffer: Buffer.from(body) });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const summary = request => {
  const body = request.postDataJSON();
  return { requestId: body.client_request_id, kind: body.kind, message: body.message, authoredAt: body.created_on_device_at,
    diagnostics: Boolean(body.diagnostics), screenshot: Boolean(body.screenshot_png_base64),
    files: (body.attachments ?? []).map(file => file.filename) };
};
async function compose(page, kind, message, file) {
  await page.getByTestId('settings-help-report-open').click();
  const title = await page.getByTestId('feedback').getByRole('heading').first().innerText();
  await page.getByTestId('feedback-kind-' + kind).click();
  await page.getByTestId('feedback-message').fill(message);
  await setDiagnostics(page, false);
  if (file) await attach(page, file);
  return { title, browserLanguage: await page.evaluate(() => navigator.language), submit: await submit(page).innerText() };
}
async function attach(page, file) {
  await page.getByTestId('feedback-file-input').setInputFiles(file);
  await page.getByTestId('feedback-file-0').getByText(file.name, { exact: true }).waitFor();
}
async function send(page) {
  const [response] = await Promise.all([page.waitForResponse(r => isFeedback(r.request())), submit(page).click()]);
  return { payload: summary(response.request()), http: response.status(), body: await response.json() };
}
async function inbox(title) {
  const list = (await request('/v1/intake/items?category=feedback', { expected: 200, key: readerKey })).json;
  return list.items.filter(item => item.title === title).map(item => item.id);
}
const titleFor = (prefix, message) => prefix + ': ' + message.split('\n')[0];
async function read(reader, row, sent, title, message, name, contents, stage, authoredAt) {
  const id = sent.intake_item_id;
  const item = (await request('/v1/intake/items/' + id, { expected: 200, key: readerKey })).json;
  const fileIds = [...item.body.matchAll(/, file ([0-9a-f-]{36})/g)].map(match => match[1]);
  row.receiver = { id, title: item.title, category: item.category, state: item.state, body: item.body,
    authorMatches: item.collected_by?.id === author.id, capturedAt: item.original_snapshot?.captured_at,
    matchingItems: await inbox(title), fileIds };
  assert.equal(item.title, title);
  assert.equal(item.category, 'feedback');
  assert.equal(item.state, 'collected');
  assert.ok(row.receiver.authorMatches);
  assert.ok(item.body.startsWith(message + '\n\n'));
  assert.ok(item.body.includes('- Report id: ' + sent.id));
  assert.ok(!/## Diagnostics|subkit-cockpit-diagnostics|window-screenshot/.test(item.body));
  assert.deepEqual(row.receiver.matchingItems, [id]);
  assert.equal(fileIds.length, 1);
  const download = await fetch(base + '/v1/files/fid_' + fileIds[0] + '/content', {
    headers: { authorization: 'Bearer ' + readerKey }, signal: AbortSignal.timeout(12000),
  });
  row.receiver.attachment = { name, http: download.status, content: await download.text() };
  assert.equal(download.status, 200);
  assert.ok(item.body.includes(name));
  assert.equal(row.receiver.attachment.content, contents);
  await reader.goto(base + '/cockpit/intake?category=feedback');
  await reader.getByText(item.title, { exact: true }).first().click();
  await reader.waitForURL(url => url.pathname.endsWith('/' + id));
  await reader.getByText(message.split('\n')[1], { exact: false }).first().waitFor();
  await capture(reader, stage + '-reader');
  if (authoredAt) assert.equal(new Date(row.receiver.capturedAt).toISOString(), authoredAt);
}

async function goal(id, expected, action) {
  const row = { id, expected, status: 'inconclusive' };
  report.goals.push(row);
  try {
    await action(row);
    if (row.status === 'inconclusive') row.status = 'passed';
  } catch (error) {
    row.error = String(error.message).split('\n').slice(0, 5).join('\n');
  }
  if (row.status !== 'passed') process.exitCode = 1;
  save();
}

try {
  mkdirSync(evidence, { recursive: true });
  report.setupStage = 'workspace-bootstrap';
  const boot = await request('/v1/bootstrap/complete', { key: null, method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'offline-owner@example.test', tenant_name: 'Synthetic QA Feedback' } });
  admin = boot.json.api_key;
  assert.ok(admin, 'workspace bootstrap issues the key for creating the two independent members');
  await allowWorkspaceEgressWithKey(base, admin);
  report.setupStage = 'member-provisioning';
  author = await createUser('offline-author@example.test', 'Synthetic feedback author');
  const reader = await createUser('offline-reader@example.test', 'Synthetic feedback reader');
  const authorKey = await issueKey(author.id, 'Synthetic author');
  readerKey = await issueKey(reader.id, 'Synthetic reader');
  report.setupStage = 'browser-launch';
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium' });
  report.chromium = browser.version();
  report.setupStage = 'author-sign-in';
  const writer = await openCockpit(authorKey, 'de-DE');
  report.setupStage = 'feedback-entry';
  await writer.goto(base + '/cockpit/settings?area=help');
  await writer.getByTestId('settings-help-report-open').waitFor();
  report.setupStage = 'reader-sign-in';
  const readerLogin = await openCockpit(readerKey);
  const readerCookies = await readerLogin.context().cookies(base);
  await readerLogin.context().close();
  delete report.setupStage;
  const freshReader = async action => {
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
    try {
      await context.addCookies(readerCookies);
      const identity = await context.request.get(base + '/v1/identity/whoami');
      assert.equal(identity.status(), 200);
      assert.equal((await identity.json()).id, reader.id);
      await action(await context.newPage());
    } finally { await context.close(); }
  };

  await goal('feedback-offline-queue-authored-time-attachment-exactly-once',
    'A report composed offline preserves the authored time and attachment and creates one Inbox item after a lost acknowledgement and browser retry.', async row => {
    const context = writer.context();
    const message = 'Offline Hafen ' + run + '\nGrün, zweite Zeile.';
    const title = titleFor('Idea', message);
    const content = 'Hafenprüfung – offline\nZeile zwei.\n';
    const file = plainFile('offline-evidence.txt', content);
    const trace = [];
    row.trace = trace;
    const failed = request => {
      if (isFeedback(request)) trace.push({ phase: 'browser-network-failure', error: request.failure()?.errorText,
        at: new Date().toISOString(), payload: summary(request) });
    };
    writer.on('requestfailed', failed);
    const endpoint = base + '/v1/feedback';
    const intercept = async route => {
      if (!isFeedback(route.request())) return route.continue();
      const response = await route.fetch();
      const entry = { phase: 'server-response', at: new Date().toISOString(), http: response.status(),
        payload: summary(route.request()), body: await response.json() };
      trace.push(entry);
      if (trace.filter(event => event.phase === 'server-response').length === 1) await route.abort('connectionreset');
      else await route.fulfill({ response });
    };
    try {
      await context.setOffline(true);
      assert.equal(await writer.evaluate(() => navigator.onLine), false);
      row.ui = await compose(writer, 'idea', message, file);
      await capture(writer, 'offline-composed');
      await submit(writer).click();
      const queued = writer.getByText(/Saved\. It is sent as soon|Gespeichert\. Die Meldung geht raus/);
      row.queueNotice = await queued.innerText({ timeout: 12000 });
      await capture(writer, 'offline-queued');
      row.inboxWhileOffline = await inbox(title);
      assert.deepEqual(row.inboxWhileOffline, []);
      await context.route(endpoint, intercept);
      await context.setOffline(false);
      for (let i = 0; i < 40 && !trace.some(e => e.phase === 'server-response'); i++) await wait(200);
      const initial = trace.find(e => e.phase === 'server-response');
      assert.equal(initial?.http, 201);
      assert.equal(initial.body.replayed, false);
      row.inboxAfterFirstCommit = await inbox(title);
      assert.deepEqual(row.inboxAfterFirstCommit, [initial.body.intake_item_id]);
      await writer.getByTestId('settings-help-report-open').click();
      row.waitingNotice = await writer.getByTestId('feedback-waiting').innerText();
      await capture(writer, 'offline-awaiting-retry');
      await writer.keyboard.press('Escape');
      // The released queue listens to connectivity changes and uses a timed retry backoff.
      // Reconnect again after that backoff, using the same browser and queued report.
      for (let i = 0; i < 6 && trace.filter(e => e.phase === 'server-response').length < 2; i++) {
        await wait(9000);
        await context.setOffline(true);
        await context.setOffline(false);
        await wait(350);
      }
      const attempts = trace.filter(e => e.phase === 'server-response');
      assert.equal(attempts.length, 2);
      const [first, retry] = attempts;
      assert.equal(retry.http, 201);
      assert.equal(retry.body.replayed, true);
      assert.deepEqual(retry.payload, first.payload);
      assert.equal(retry.body.id, first.body.id);
      assert.equal(retry.body.intake_item_id, first.body.intake_item_id);
      const offline = trace.find(e => e.error?.includes('INTERNET_DISCONNECTED'));
      assert.ok(offline, 'offline browser attempted the original submit');
      row.authoredToQueuedMs = Date.parse(first.payload.authoredAt) - Date.parse(offline.payload.authoredAt);
      assert.ok(row.authoredToQueuedMs >= 0 && row.authoredToQueuedMs < 2000);
      await freshReader(reader => read(reader, row, retry.body, title, message, file.name, content,
        'offline', first.payload.authoredAt));
    } finally {
      await context.setOffline(false);
      await context.unroute(endpoint, intercept);
      writer.off('requestfailed', failed);
    }
  });

  await goal('feedback-explicit-attachment-only-excludes-diagnostics',
    'Diagnostics off preserves exact allowed message and the explicitly chosen attachment after independent recipient readback.', async row => {
    const message = 'Piñata permission ' + run + '\nContact note@example.test remains in this message.';
    const file = plainFile('permission.txt', 'Contact note@example.test in the attachment.\nGrün.');
    const cleaned = 'Contact [email] in the attachment.\nGrün.';
    row.ui = await compose(writer, 'other', message, file);
    await capture(writer, 'permission-composed');
    row.sent = await send(writer);
    assert.equal(row.sent.http, 201);
    assert.deepEqual(row.sent.payload.files, [file.name]);
    assert.equal(row.sent.payload.diagnostics, false);
    assert.equal(row.sent.payload.screenshot, false);
    await freshReader(reader => read(reader, row, row.sent.body, titleFor('Feedback', message), message,
      file.name, cleaned, 'permission'));
  });

  await goal('feedback-rejected-file-retains-draft-reselection',
    'An actual rejected file leaves exact kind, text and diagnostic preference, and files must be selected again to recover.', async row => {
    const message = 'Retry after file rejection ' + run + '\nGröße bleibt erhalten.';
    const title = titleFor('Bug report', message);
    const refused = plainFile('invalid-image.png', 'This synthetic file has no PNG signature.', 'image/png');
    row.ui = await compose(writer, 'bug', message, refused);
    row.failedSend = await send(writer);
    assert.equal(row.failedSend.http, 422);
    assert.equal(row.failedSend.body.details?.reason, 'attachment_type');
    const failed = writer.getByTestId('feedback-failed');
    row.failureNotice = await failed.innerText();
    row.inboxAfterRejection = await inbox(title);
    assert.deepEqual(row.inboxAfterRejection, []);
    row.filesImmediatelyAfterFailure = await writer.getByTestId('feedback-file-0').allTextContents();
    await capture(writer, 'rejected-file');
    if (row.filesImmediatelyAfterFailure.length) {
      row.retryWithoutReselection = await send(writer);
      assert.equal(row.retryWithoutReselection.http, 422);
      assert.equal(row.retryWithoutReselection.payload.requestId, row.failedSend.payload.requestId);
      assert.deepEqual(row.retryWithoutReselection.payload.files, [refused.name]);
    }
    await writer.reload();
    await writer.getByTestId('settings-help-report-open').click();
    const diagnostics = writer.getByTestId('feedback-diagnostics');
    row.reopened = { text: await writer.getByTestId('feedback-message').inputValue(),
      kind: await writer.getByTestId('feedback-kind-bug').getAttribute('aria-pressed'),
      consent: await diagnostics.getAttribute('data-state'),
      files: await writer.getByTestId('feedback-file-0').count() };
    try {
      assert.deepEqual(row.reopened, { text: message, kind: 'true', consent: 'unchecked', files: 0 });
    } catch (error) {
      row.status = 'failed';
      throw error;
    }
    await capture(writer, 'rejected-draft-reopened');
    const content = 'Manually reselected after rejection.\nGrün.';
    const fixed = plainFile('replacement.txt', content);
    await attach(writer, fixed);
    row.recovery = await send(writer);
    assert.equal(row.recovery.http, 201);
    assert.deepEqual(row.recovery.payload.files, [fixed.name]);
    assert.equal(row.recovery.payload.diagnostics, false);
    await freshReader(reader => read(reader, row, row.recovery.body, title, message, fixed.name, content, 'recovered'));
    if (row.filesImmediatelyAfterFailure.length) {
      row.status = 'failed';
      row.actual = 'The refused file stays selected in the same open dialog after the real server rejection. Reload restores text, kind and consent without the file. Selecting a replacement delivers the report.';
    }
  });
} finally {
  save();
  await browser?.close();
}
