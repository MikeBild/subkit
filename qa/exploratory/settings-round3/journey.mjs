import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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
const workspace = '/v1/identity/workspace';
const setup = '/v1/identity/me/setup';
const runId = randomUUID();
const startedAt = Date.now();
const requests = [];
const cases = [];
let admin;
let browser;
async function api(route, method, key, body) {
  const receipt = await request(route, { method, key, body });
  assert.ok(receipt.traceId, 'Settings response includes an engine trace ID');
  requests.push({ method, path: route, status: receipt.status, execution: runId, traceId: receipt.traceId });
  return receipt;
}
const screenshot = (page, name) => page.screenshot({
  path: evidence + '/' + name + '.png', animations: 'disabled',
});
async function bootstrapFacts(page) {
  const result = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap', {cache:'no-store'});
    const body = await response.json();
    return {status:response.status, traceId:response.headers.get('x-trace-id'),
      tenant: { name:body.tenant.display_name, timezone:body.tenant.timezone, language:body.tenant.language },
      person: body.principal.display_name };
  });
  assert.ok(result.traceId);
  requests.push({ method:'GET',path:'/v1/cockpit/bootstrap',status:result.status,execution:runId,traceId:result.traceId });
  return { tenant: result.tenant, person: result.person };
}
async function goal(id, contract, expected, check) {
  const row = { id, expected, contract, actual: {}, status: 'blocked' };
  cases.push(row);
  try {
    row.status = await check(row.actual) ? 'passed' : 'failed';
  } catch (error) {
    row.error = String(error.message).split('\n')[0].slice(0, 230);
  }
}

try {
  const boot = (await request('/v1/bootstrap/complete', {
    key: null, method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'profile-admin@example.test',
      tenant_name: 'Synthetic Settings Team', llm_provider: 'mock', llm_api_key: 'mock' },
  })).json;
  admin = boot.api_key;
  const writer = await issueKey(boot.user_id, 'Synthetic editor');
  const observer = await createUser('profile-observer@example.test', 'Synthetic observer');
  assert.notEqual(observer.id, boot.user_id);
  const reader = await issueKey(observer.id, 'Independent settings reader');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const peer = await openCockpit(reader);

  await goal('workspace-admin-keeps-both-disjoint-language-and-zone-edits',
    'apps/engine/src/api/workspace-schemas.ts:29-36',
    'Disjoint partial updates from two administrators both return HTTP 200. An independent uncached read sees both the new time zone and the new language while the workspace name stays unchanged.', async actual => {
      actual.before = (await bootstrapFacts(peer)).tenant;
      const [zone, language] = await Promise.all([
        api(workspace, 'PATCH', writer, { timezone:'Europe/Berlin' }),
        api(workspace, 'PATCH', reader, { language:'de' }),
      ]);
      actual.statuses = [zone.status,language.status];
      actual.after = (await bootstrapFacts(peer)).tenant;
      await peer.goto(base + '/cockpit/settings?area=workspace');
      await peer.getByTestId('settings-workspace-timezone').waitFor();
      await screenshot(peer, 'concurrent-settings');
      return actual.statuses.every(status => status === 200) && actual.before.timezone !== 'Europe/Berlin' &&
        actual.before.language !== 'de' && actual.after.timezone === 'Europe/Berlin' &&
        actual.after.language === 'de' && actual.after.name === actual.before.name;
    });

  await goal('workspace-admin-rejects-invalid-zone-without-changing-language',
    'apps/engine/src/api/operations/identity-workspace.ts:135-146',
    'A valid combined update succeeds. An invalid IANA zone in a combined update gives HTTP 422 invalid_timezone and neither its language nor zone takes effect.', async actual => {
      const accepted = await api(workspace, 'PATCH', writer, { timezone:'Asia/Kathmandu',language:'en' });
      actual.before = (await bootstrapFacts(peer)).tenant;
      const rejected = await api(workspace, 'PATCH', writer, { timezone:'Asia/Kathmand',language:'de' });
      actual.after = (await bootstrapFacts(peer)).tenant;
      Object.assign(actual,{ accepted:accepted.status,rejected:rejected.status,code:rejected.json?.code });
      return actual.accepted === 200 && actual.before.timezone === 'Asia/Kathmandu' && actual.before.language === 'en' &&
        actual.rejected === 422 && actual.code === 'invalid_timezone' &&
        JSON.stringify(actual.before) === JSON.stringify(actual.after);
    });

  await goal('personal-settings-clear-zone-and-resume-workspace-inheritance',
    'apps/engine/src/api/operations/identity-setup.ts:137-140',
    'Clearing a previously selected personal zone restores the workspace time zone in fresh Cockpit and preserves the work-hours schedule. The Notifications quiet interval is the complement of the configured work interval.', async actual => {
      const workspaceUpdate = await api(workspace, 'PATCH', writer, {timezone:'America/Los_Angeles'});
      const hours = {mode:'working_hours',from:'08:19',to:'16:47',days:[1,3,5]};
      const prior = await api(setup,'PUT',reader,{timezone:'Asia/Tokyo',notifications:hours});
      const before = await openCockpit(reader);
      await before.goto(base + '/cockpit/settings?area=notifications');
      await before.getByTestId('settings-notification-more-toggle').click();
      actual.previousLabel = await before.getByTestId('settings-notification-timezone').innerText();
      await before.context().close();
      const cleared = await api(setup,'PUT',reader,{timezone:null});
      const newCredential = await issueKey(observer.id,'Fresh personal readback');
      const persisted = await api(setup,'GET',newCredential);
      const fresh = await openCockpit(newCredential);
      await fresh.goto(base + '/cockpit/settings?area=notifications');
      await fresh.getByTestId('settings-notification-more-toggle').click();
      actual.reopenedLabel = await fresh.getByTestId('settings-notification-timezone').innerText();
      actual.quietStart = await fresh.getByTestId('settings-notification-from').inputValue();
      actual.quietEnd = await fresh.getByTestId('settings-notification-until').inputValue();
      actual.zone = persisted.json?.timezone;
      actual.hours = persisted.json?.notifications;
      actual.statuses = [workspaceUpdate.status,prior.status,cleared.status,persisted.status];
      await screenshot(fresh,'inherited-zone');
      return actual.statuses.every(status => status === 200) && /Tokyo/.test(actual.previousLabel) &&
        /Los Angeles/.test(actual.reopenedLabel) && actual.zone === null && actual.quietStart === hours.to &&
        actual.quietEnd === hours.from && actual.hours?.from === hours.from && actual.hours?.to === hours.to &&
        JSON.stringify(actual.hours?.days) === JSON.stringify(hours.days);
    });

  await goal('personal-profile-retains-unicode-display-name-after-fresh-login',
    'apps/engine/src/api/operations/identity-workspace.ts:22-36',
    'Saving a Unicode personal display name in Cockpit returns HTTP 200. A fresh session retains the exact name and an independent person retains their own name and workspace name.', async actual => {
      const name = 'Márta Weiß · 深雪';
      const page = await openCockpit(writer);
      actual.peerBefore = await bootstrapFacts(peer);
      await page.goto(base + '/cockpit/settings?area=profile');
      const field = page.getByTestId('settings-profile-name');
      actual.previous = await field.inputValue();
      await field.fill(name);
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/v1/identity/me'),
        page.getByTestId('settings-save').click(),
      ]);
      const traceId = (await response.allHeaders())['x-trace-id'];
      assert.ok(traceId, 'Profile operation has a trace ID');
      requests.push({ method:'PATCH', path:'/v1/identity/me',status:response.status(),execution:runId,traceId });
      const body = await response.json();
      actual.save = { status:response.status(), name:body.display_name, code:body.code };
      const fresh = await openCockpit(writer);
      actual.fresh = await bootstrapFacts(fresh);
      await fresh.goto(base + '/cockpit/settings?area=profile');
      const reopened = fresh.getByTestId('settings-profile-name');
      actual.field = await reopened.inputValue();
      await reopened.screenshot({ path:evidence+'/personal-name.png', animations:'disabled' });
      actual.peerAfter = await bootstrapFacts(peer);
      return actual.previous !== name && actual.save.status === 200 && actual.save.name === name &&
        actual.fresh.person === name && actual.field === name &&
        JSON.stringify(actual.peerBefore) === JSON.stringify(actual.peerAfter);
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
  if (cases.length !== 4 || cases.some(row => row.status !== 'passed')) process.exitCode = 1;
}
