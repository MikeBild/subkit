import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Cedar Assembly';
const newName = 'Cedar Assembly Operations';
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
async function openWorkspaceSettings(page) {
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('settings-area-nav-workspace').click();
  return page.getByTestId('settings-workspace-name');
}
async function screenshot(page, name) {
  await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key]')] });
}
async function installFixture(page) {
  const result = await page.evaluate(async () => {
    const { csrf_token } = await (await fetch('/v1/cockpit/bootstrap')).json();
    const res = await fetch('/v1/cockpit/installations', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-subkit-csrf': csrf_token }, body: '{}' });
    const { id, start_url, manifest_url } = await res.json();
    return { status: res.status, id, start: start_url, manifest: manifest_url };
  });
  assert.equal(result.status, 200);
  assert.match(result.id, /^[a-f0-9-]{36}$/);
  return result;
}
async function manifest(page, path) {
  return page.evaluate(async url => {
    const res = await fetch(url, { cache: 'no-store' });
    const data = await res.json();
    return { status: res.status, name: data.name, shortName: data.short_name,
      id: data.id, scope: data.scope, start: data.start_url };
  }, path);
}
try {
  assert.equal((await api('/health', 200)).version, PIN.version);
  const bootstrap = await api('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'owner@example.test', tenant_name: oldName,
    llm_provider: 'mock', llm_api_key: 'mock',
  } });
  secrets.push(bootstrap.api_key);
  const user = await api('/v1/identity/users', 201, { key: bootstrap.api_key, method: 'POST',
    body: { email: 'curator@example.test', display_name: 'Catalog Curator', role: 'member', invite: {} } });
  secrets.push(user.invite.plaintext_token);
  await api('/v1/identity/invites/redeem', 200, { method: 'POST', body: { token: user.invite.plaintext_token } });
  const ownerKey = await keyFor(bootstrap.user_id, bootstrap.api_key);
  const memberKey = await keyFor(user.id, bootstrap.api_key);
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  results.chromium = browser.version();
  stage = 'sign in and establish before state';
  owner = await signIn(ownerKey, bootstrap.user_id);
  member = await signIn(memberKey, user.id);
  const m = await installFixture(member);
  results.before = { workspace: await readWorkspace(member), manifest: await manifest(member, m.manifest) };
  assert.equal(results.before.workspace.name, oldName);
  assert.equal(results.before.manifest.name, oldName);
  stage = 'save workspace name through Cockpit';
  const name = await openWorkspaceSettings(owner);
  assert.equal(await name.inputValue(), oldName);
  await name.fill(newName);
  const [saved] = await Promise.all([owner.waitForResponse(r => r.request().method() === 'PATCH'
    && new URL(r.url()).pathname === '/v1/identity/workspace'), owner.getByTestId('settings-save').click()]);
  const { id, display_name, timezone, language } = await saved.json();
  results.save = { status: saved.status(), id, display_name, timezone, language };
  assert.equal(saved.status(), 200);
  assert.equal(display_name, newName);
  await screenshot(owner, 'owner-saved');
  stage = 'fresh member context and existing app manifest';
  const fresh = await signIn(memberKey, user.id);
  results.after = { fresh: await readWorkspace(fresh), manifest: await manifest(member, m.manifest) };
  const wordmark = fresh.getByTestId('cockpit-home-link');
  await wordmark.waitFor();
  results.after.wordmark = await wordmark.getAttribute('aria-label');
  await screenshot(fresh, 'fresh-member');
  assert.deepEqual(results.after.fresh, { ...results.before.workspace, name: newName });
  assert.equal(results.after.wordmark, newName);
  assert.deepEqual(results.after.manifest, { ...results.before.manifest, name: newName, shortName: newName });
  stage = 'empty-name validation preserves saved state';
  const reopened = await signIn(ownerKey, bootstrap.user_id);
  const edit = await openWorkspaceSettings(reopened);
  assert.equal(await edit.inputValue(), newName);
  await edit.fill('');
  const save = reopened.getByTestId('settings-save');
  const error = reopened.getByTestId('settings-workspace-name-error');
  await error.waitFor();
  results.validation = { visibleError: await error.innerText(), saveDisabled: await save.isDisabled(),
    workspace: await readWorkspace(fresh) };
  assert.equal(results.validation.saveDisabled, true);
  assert.deepEqual(results.validation.workspace, results.after.fresh);
  await screenshot(reopened, 'empty-name-validation');
  results.status = 'passed';
} catch (error) {
  let cleaned = String(error.message);
  for (const value of secrets) if (value) cleaned = cleaned.replaceAll(value, '[redacted]');
  Object.assign(results, { status: 'needs_triage', stage, error: cleaned.slice(0, 1300) });
  if (owner) await screenshot(owner, 'owner-triage').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(output + '/observations.json', JSON.stringify(results, null, 2) + '\n');
}
