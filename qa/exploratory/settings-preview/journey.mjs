import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeEngineRequestProof } from '../engine-request-proof.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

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
  return { status: response.status, json, traceId: response.headers.get('x-trace-id') };
}

async function createUser(email, displayName) {
  const user = (
    await request('/v1/identity/users', {
      method: 'POST',
      expected: 201,
      body: { email, display_name: displayName, role: 'admin', invite: {} },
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
const path = '/v1/tenant/branding';
const editor = '/cockpit/settings?area=workspace';
const reference = 'apps/engine/src/http/reference/cockpit-branding.en.md:20';
const runId = randomUUID();
const startedAt = Date.now();
const requests = [];
const cases = [];
let admin;
let browser;
async function branding(method, key, body) {
  const receipt = await request(path, { method, key, body });
  assert.ok(receipt.traceId, 'Branding response includes an engine trace ID');
  requests.push({ method, path, status: receipt.status, execution: runId, traceId: receipt.traceId });
  return receipt;
}

const screenshot = (page, name) => page.screenshot({
  path: evidence + '/' + name + '.png', animations: 'disabled',
});
const read = async key => {
  const receipt = await branding('GET', key);
  assert.equal(receipt.status, 200);
  return receipt.json;
};
async function goal(id, expected, check) {
  const row = { id, expected, contract: reference, actual: {}, status: 'blocked' };
  cases.push(row);
  try {
    row.status = await check(row.actual) ? 'passed' : 'failed';
  } catch (error) {
    row.error = error.name;
  }
}

try {
  const boot = (await request('/v1/bootstrap/complete', {
    key: null, method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'preview-admin@example.test',
      tenant_name: 'Synthetic Branding Team', llm_provider: 'mock', llm_api_key: 'mock' },
  })).json;
  admin = boot.api_key;
  const writer = await issueKey(boot.user_id, 'Synthetic branding editor');
  const observer = await createUser('branding-observer@example.test', 'Synthetic observer');
  assert.notEqual(observer.id, boot.user_id);
  const reader = await issueKey(observer.id, 'Independent branding readback');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await openCockpit(writer);
  const baseline = await read(reader);

  await goal('branding-discard-unpublished-unicode-preview',
    'The Unicode subtitle is rendered in the local preview and abandoning it leaves the saved revision and subtitle unchanged.', async actual => {
      const draft = 'Grüße aus Zürich · 東京';
      await page.goto(base + editor);
      const field = page.getByTestId('branding-subtitle');
      await field.fill(draft);
      const preview = page.getByTestId('branding-preview');
      actual.previewText = await preview.innerText();
      await preview.screenshot({ path: evidence + '/unicode-draft.png', animations: 'disabled' });
      actual.baseline = { revision: baseline.revision, subtitle: baseline.subtitle };
      const during = await read(reader);
      actual.during = { revision: during.revision, subtitle: during.subtitle };
      await page.reload();
      await field.waitFor();
      actual.reopened = await field.inputValue();
      await screenshot(page, 'discarded-draft');
      const after = await read(reader);
      actual.after = { revision: after.revision, subtitle: after.subtitle };
      return actual.previewText.includes(draft) && actual.reopened === (baseline.subtitle ?? '') &&
        JSON.stringify(actual.during) === JSON.stringify(actual.baseline) &&
        JSON.stringify(actual.after) === JSON.stringify(actual.baseline);
    });

  await goal('branding-preserve-accessible-attribution-after-customization',
    'A fresh signed-in Cockpit session exposes the powered by SubKit credit in its accessibility tree while custom branding is active.', async actual => {
      const subtitle = 'Synthetic customized workspace';
      const saved = await branding('PUT', writer, {
        revision: (await read(reader)).revision, display_name: null, subtitle, palette: 'teal',
        logos: { light: { operation: 'keep' }, dark: { operation: 'keep' } },
      });
      actual.writeStatus = saved.status;
      const persisted = await read(reader);
      actual.persisted = { configured: persisted.configured, subtitle: persisted.subtitle, revision: persisted.revision };
      const fresh = await openCockpit(reader);
      const credit = fresh.getByTestId('branding-attribution');
      actual.accessibility = await credit.count() ? await credit.ariaSnapshot() : '';
      await screenshot(fresh, 'fresh-custom-branding');
      return saved.status === 200 && persisted.configured === true && persisted.subtitle === subtitle &&
        /powered by\s+SubKit/i.test(actual.accessibility.replace(/\s*- (text|generic):?\s*/g, ' '));
    });
} catch (error) {
  process.exitCode = 1;
  console.error('Settings fixture stopped:', error.name, String(error.message).split('\n')[0].replace(/wf_live_[A-Za-z0-9_-]+/g, '[redacted]'));
} finally {
  if (browser) await browser.close();
  let logProof = false;
  try {
    const privateLog = runtime + '/engine.private.log';
    writeFileSync(privateLog, execFileSync('docker', ['logs', process.env.QA_ENGINE_CONTAINER], { maxBuffer: 16 * 1024 * 1024 }));
    const groups = new Map();
    for (const event of requests) {
      const key = JSON.stringify(event);
      groups.set(key, { ...event, count: (groups.get(key)?.count ?? 0) + 1 });
    }
    assert.ok(groups.size > 0);
    writeEngineRequestProof(evidence, startedAt, [...groups.values()], privateLog);
    logProof = true;
  } catch (error) {
    console.error('Engine request proof unavailable:', error.message);
    process.exitCode = 1;
  }
  writeFileSync(evidence + '/result.json', JSON.stringify({
    runId, startedAt: new Date(startedAt).toISOString(), finishedAt: new Date().toISOString(),
    logProof, cases: cases.map(row => logProof ? row : { ...row, status: 'blocked' }),
  }, null, 2) + '\n');
  if (cases.length !== 2 || cases.some(row => row.status !== 'passed')) process.exitCode = 1;
}
