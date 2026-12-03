import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_RUNTIME: runtime, QA_PORTABILITY_OUTPUT: output, QA_CHROMIUM: executablePath } = process.env;
const marker = 'Synthetic sign-in display problem ' + randomUUID().slice(0, 8);
const message = marker + '\nGrün — the sign-in panel shows a blank area.';
const contact = 'anonymous-reporter@example.test';
const filename = 'synthetic-login-panel.png';
const proof = {
  id: 'signed-out-feedback-reaches-operator-with-original-screenshot',
  release: PIN.tag,
  expected: 'Signed-out report appears once in the operator Inbox as anonymous with exact contact, text and screenshot bytes; a separate workspace remains unchanged.',
  secondaryScope: 'Independent installation, database, object store and workspace',
  observed: {},
  status: 'inconclusive',
};
const seen = proof.observed;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const save = (name, data) => writeFileSync(join(output, name), data);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--no-proxy-server'] });
let step = 'fixture';

async function bootstrap(role, workspace) {
  const base = readFileSync(join(runtime, role, 'origin'), 'utf8').trim();
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const response = await fetch(base + '/v1/bootstrap/complete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      token: readFileSync(join(runtime, role, 'bootstrap'), 'utf8'),
      admin_email: role + '-feedback-admin@example.test',
      tenant_name: workspace,
      llm_provider: 'mock',
      llm_api_key: 'mock',
    }),
  });
  assert.equal(response.status, 200, role + ' bootstrap');
  const init = await response.json();
  const issued = await fetch(base + '/v1/identity/api-keys', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + init.api_key },
    body: JSON.stringify({ name: 'Synthetic feedback operator', owner_kind: 'user', owner_id: init.user_id }),
  });
  assert.equal(issued.status, 201, role + ' human browser key');
  return { base, key: (await issued.json()).plaintext_key };
}

async function newPage() {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  return page;
}

async function operator({ base, key }) {
  const page = await newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(), 302, 'operator human login');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  return page;
}

async function read(page, path) {
  return page.evaluate(async (path) => {
    const response = await fetch(path);
    const type = response.headers.get('content-type');
    return { status: response.status, type, data: type?.includes('json') ? await response.json() :
      Array.from(new Uint8Array(await response.arrayBuffer())) };
  }, path);
}

async function inbox(page) {
  const list = await read(page, '/v1/intake/items?category=feedback');
  assert.equal(list.status, 200, 'authenticated Inbox read');
  return list.data.items;
}

try {
  const source = await bootstrap('source', 'Synthetic Operator Workspace');
  const target = await bootstrap('target', 'Synthetic Comparison Workspace');
  const recipient = await operator(source);
  const comparison = await operator(target);
  const before = await inbox(recipient);
  const comparisonBefore = await inbox(comparison);
  seen.before = { operator: before.length, comparison: comparisonBefore.length };

  const fixture = await newPage();
  await fixture.setViewportSize({ width: 580, height: 200 });
  await fixture.setContent('<main style="font:24px sans-serif;padding:20px;background:#e5f3fa"><strong>Synthetic sign-in panel</strong><p>Harmless screenshot for QA — no user data.</p></main>');
  const image = await fixture.screenshot({ path: join(output, filename) });
  await fixture.context().close();
  seen.original = { filename, bytes: image.length, sha256: digest(image) };

  step = 'signed-out form';
  const anonymous = await newPage();
  await anonymous.goto(source.base);
  const link = anonymous.getByTestId('auth-report-problem');
  await link.waitFor();
  await anonymous.screenshot({ path: join(output, 'signed-out-login.png') });
  await link.click();
  const form = anonymous.getByTestId('feedback-form');
  await form.locator('textarea[name=message]').fill(message);
  await form.locator('input[name=email]').fill(contact);
  await form.locator('input[name=screenshot]').setInputFiles(join(output, filename));
  await anonymous.screenshot({ path: join(output, 'anonymous-form.png') });
  const [submission] = await Promise.all([
    anonymous.waitForResponse((response) => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/v1/feedback/anonymous/form'),
    form.locator('button[type=submit]').click(),
  ]);
  const headers = await submission.request().allHeaders();
  seen.submission = { status: submission.status(), path: new URL(submission.url()).pathname,
    cookiePresent: Boolean(headers.cookie), authorizationPresent: Boolean(headers.authorization) };
  assert.equal(submission.status(), 201, 'browser submission');
  assert.equal(seen.submission.cookiePresent, false);
  assert.equal(seen.submission.authorizationPresent, false);
  const sent = anonymous.getByTestId('feedback-form-sent');
  seen.confirmation = await sent.innerText();
  await anonymous.screenshot({ path: join(output, 'anonymous-confirmation.png') });

  step = 'operator Inbox';
  const after = await inbox(recipient);
  const titles = after.filter(({ title }) => title === 'Bug report: ' + marker);
  seen.operatorMatches = titles.length;
  assert.equal(titles.length, 1);
  const item = await read(recipient, '/v1/intake/items/' + titles[0].id);
  assert.equal(item.status, 200);
  const { id, body, title, category, collected_by } = item.data;
  seen.item = { id, body, title, category, collected_by };
  assert.equal(category, 'feedback');
  assert.deepEqual(collected_by, { kind: 'anonymous', id: null });
  // Native multipart form submission serializes textarea line endings as CRLF.
  assert.equal(body.replaceAll('\r\n', '\n').split('\n\n')[0], message);
  assert.ok(body.includes('- Email: ' + contact));
  await recipient.goto(source.base + '/cockpit/intake?category=feedback');
  await recipient.getByText(title, { exact: true }).first().click();
  await recipient.waitForURL((url) => url.pathname.endsWith('/' + id));
  await recipient.getByText(message.split('\n')[1], { exact: false }).first().waitFor();
  await recipient.getByText(contact, { exact: false }).first().waitFor();
  await recipient.getByText('Without sign-in', { exact: false }).first().waitFor();
  await recipient.screenshot({ path: join(output, 'operator-inbox.png') });

  step = 'screenshot retrieval';
  const fileLine = body.split('\n').find((line) => line.startsWith('- ' + filename + ' '));
  assert.ok(fileLine, 'attachment listed in operator item');
  const fileId = /, file ([0-9a-f-]+)$/.exec(fileLine)?.[1];
  assert.ok(fileId, 'documented file ID in the operator item');
  // Feedback text names the stored UUID. The released Files endpoint uses fid_<uuid>.
  const wireId = 'fid_' + fileId;
  const file = await read(recipient, '/v1/files/' + wireId + '/content');
  seen.delivered = { fileId, wireId, status: file.status, type: file.type };
  assert.equal(file.status, 200);
  assert.match(file.type, /^image\/png\b/);
  const bytes = Buffer.from(file.data);
  Object.assign(seen.delivered, { bytes: bytes.length, sha256: digest(bytes) });
  assert.ok(bytes.equals(image), 'operator downloaded byte-identical PNG');

  step = 'comparison Inbox';
  const comparisonAfter = await inbox(comparison);
  seen.comparison = { before: comparisonBefore.length, after: comparisonAfter.length };
  assert.deepEqual(comparisonAfter.map(({ id }) => id), comparisonBefore.map(({ id }) => id));
  proof.status = 'passed';
} catch (error) {
  proof.stoppedAt = step;
  proof.error = String(error.message).split('\n').slice(0, 6).join('\n');
  process.exitCode = 1;
} finally {
  save('business-receipt.json', JSON.stringify(proof, null, 2) + '\n');
  await browser.close();
}
