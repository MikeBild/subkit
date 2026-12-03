import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Task Ownership';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, owner, member;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
async function shot(page, name) {
  await page.screenshot({ path: output + '/' + name + '.png', mask: [page.locator('input[name=api_key]')] });
}
async function mutation(page, method, path, click) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === path, { timeout: 16000 }),
    click(),
  ]);
  return { http: response.status(), json: await response.json().catch(() => null) };
}
try {
  assert.equal((await api('/health', 200)).version, PIN.version);
  const boot = await api('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'task-admin@example.test', tenant_name: oldName,
    llm_provider: 'mock', llm_api_key: 'mock',
  } });
  secrets.push(boot.api_key);
  const admin = await keyFor(boot.user_id, boot.api_key);
  const email = 'scheduled-owner@example.test';
  async function invite() {
    const user = await api('/v1/identity/users', 201, { key: admin, method: 'POST',
      body: { email, display_name: 'Scheduled Owner', role: 'member', invite: {} } });
    secrets.push(user.invite.plaintext_token);
    await api('/v1/identity/invites/redeem', 200, { method: 'POST', body: { token: user.invite.plaintext_token } });
    return user;
  }
  const user = await invite();
  const memberKey = await keyFor(user.id, admin);
  const goal = 'Review the synthetic stock tally.';
  const task = await api('/v1/tasks', 201, { key: memberKey, method: 'POST', body: {
    name: 'Synthetic Stock Review', goal, done_when: 'Report the tally',
    plan: { title: 'Stock review', goal, cancelled: false, completion_step_id: null,
      steps: [{ id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
        progress: 'open', next_action: null,
        criterion: { kind: 'assessment', description: 'Tally reviewed', result: null } }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
    environment: 'dev', schedule_cron: '0 8 * * *', schedule_timezone: 'Europe/Berlin',
  } });
  const path = '/v1/tasks/' + task.id;
  const route = base + '/cockpit/tasks/' + task.id;
  async function read() {
    const view = await api(path, 200, { key: admin });
    const grants = await api(path + '/grants', 200, { key: admin });
    const runs = await api(path + '/runs', 200, { key: admin });
    return { view, grants: grants.items, runs: runs.items };
  }
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  results.chromium = browser.version();
  stage = 'grant scheduled permission as member';
  member = await signIn(memberKey, user.id);
  await member.goto(route);
  async function allow(page) {
    await page.getByTestId('task-strip-allow').click();
    await page.getByTestId('task-grant-confirm').waitFor();
    const response = await mutation(page, 'POST', path + '/grants', () => page.getByTestId('task-grant-confirm').click());
    assert.equal(response.http, 201);
    return response.json;
  }
  results.originalGrant = await allow(member);
  results.before = await read();
  assert.equal(results.before.view.grant_live, true);
  assert.equal(results.before.view.owner_id, user.id);
  assert.ok(results.before.grants.some(grant => grant.id === results.originalGrant.grant.id && grant.revoked_at === null));
  await shot(member, 'member-standing-permission');
  stage = 'start an open control run as member';
  const start = await mutation(member, 'POST', path + '/runs', () => member.getByTestId('task-start').click());
  assert.ok([200, 201, 202].includes(start.http));
  results.start = start;
  results.beforeRemoval = await read();
  assert.ok(results.beforeRemoval.runs?.some(row => ['queued','running','waiting','result_ready'].includes(row.state)));
  stage = 'deactivate member through People UI';
  owner = await signIn(admin, boot.user_id);
  await owner.getByTestId('nav-settings').click();
  await owner.getByTestId('settings-area-nav-people').click();
  await owner.getByText('Scheduled Owner', { exact: true }).first().click();
  const deactivate = owner.getByTestId('people-deactivate');
  if (!(await deactivate.isVisible())) await owner.getByTestId('people-sheet-menu').click();
  await deactivate.click();
  const confirmation = owner.getByTestId('people-deactivate-confirm');
  await confirmation.waitFor();
  await shot(owner, 'admin-deactivate-confirmation');
  const removal = await mutation(owner, 'DELETE', '/v1/identity/users/' + user.id,
    () => confirmation.getByRole('button', { name: 'Deactivate', exact: true }).click());
  assert.equal(removal.http, 204);
  results.removal = removal;
  results.removed = await read();
  assert.ok(results.removed.view.paused_at);
  assert.equal(results.removed.view.paused_reason, 'owner_unavailable');
  assert.ok(results.removed.grants.find(grant => grant.id === results.originalGrant.grant.id)?.revoked_at);
  assert.equal(results.removed.view.grant_live, false);
  const old = await fetch(base + path, { headers: { authorization: 'Bearer ' + memberKey } });
  results.removed.oldCredentialHttp = old.status;
  assert.ok([401,403].includes(old.status));
  assert.ok(results.removed.runs.every(row => !['queued','running','waiting','result_ready'].includes(row.state)));
  await owner.goto(route);
  await owner.getByTestId('task-strip-resume').waitFor();
  await shot(owner, 'paused-after-deactivation');
  stage = 'reinvite same person and observe task remains paused';
  const returned = await invite();
  assert.equal(returned.id, user.id);
  results.reinvited = { id: returned.id, state: await read() };
  assert.ok(results.reinvited.state.view.paused_at);
  assert.equal(results.reinvited.state.view.grant_live, false);
  const newKey = await keyFor(returned.id, admin);
  const fresh = await signIn(newKey, returned.id);
  await fresh.goto(route);
  await fresh.getByTestId('task-strip-resume').waitFor();
  await shot(fresh, 'reinvited-still-paused');
  stage = 'explicit resume followed by fresh standing permission';
  const resume = await mutation(fresh, 'POST', path + '/resume', () => fresh.getByTestId('task-strip-resume').click());
  assert.equal(resume.http, 200);
  results.resumed = await read();
  assert.equal(results.resumed.view.paused_at, null);
  assert.equal(results.resumed.view.grant_live, false);
  await shot(fresh, 'resumed-without-permission');
  results.freshGrant = await allow(fresh);
  results.final = await read();
  assert.equal(results.final.view.grant_live, true);
  assert.notEqual(results.originalGrant.grant.id, results.freshGrant.grant.id);
  assert.ok(results.final.grants.find(grant => grant.id === results.originalGrant.grant.id)?.revoked_at);
  assert.ok(results.final.grants.some(grant => grant.id === results.freshGrant.grant.id && grant.revoked_at === null));
  assert.equal(results.final.runs.length, results.beforeRemoval.runs.length);
  await shot(fresh, 'fresh-standing-permission');
  results.status = 'passed';
} catch (error) {
  let cleaned = String(error.message);
  for (const value of secrets) if (value) cleaned = cleaned.replaceAll(value, '[redacted]');
  Object.assign(results, { status: 'needs_triage', stage, error: cleaned.slice(0, 1600) });
  if (owner ?? member) await shot(owner ?? member, 'triage').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(output + '/observations.json', JSON.stringify(results, null, 2) + '\n');
}
