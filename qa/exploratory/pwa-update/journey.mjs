import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { member } from '../installed-cockpit-lifecycle/accounts.mjs';

const { QA_BASE: base, QA_FIRST_BOOTSTRAP: bootstrap, QA_PWA_SYNC: sync, QA_PWA_OUTPUT: out } = process.env;
const result = {};
const draft = 'Unsent QA draft ' + randomUUID();
const save = () => writeFileSync(out + '/journey.json', JSON.stringify(result, null, 2) + '\n');
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
let stage = 'sign in and create installed session';
try {
  const account = await member(base, bootstrap, 'Synthetic PWA Update');
  async function signIn(context) {
    const page = await context.newPage();
    await page.goto(base);
    await page.getByTestId('auth-provider-api-key').click();
    const input = page.locator('input[name=api_key]');
    await input.fill(account.key);
    await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
    const skip = page.getByTestId('setup-skip');
    await skip.or(page.getByTestId('nav-chat')).first().waitFor();
    if (await skip.isVisible()) await skip.click();
    return page;
  }
  async function independentInventory() {
    const response = await fetch(base + '/v1/conversations', { headers: { Authorization: 'Bearer ' + account.key } });
    assert.equal(response.status, 200);
    const json = await response.json();
    const rows = Array.isArray(json) ? json : json.items ?? json.conversations;
    assert.ok(Array.isArray(rows));
    return rows.map(row => row.id).sort();
  }
  async function build(page) {
    const script = await page.locator('script[type="module"][src]').first().getAttribute('src');
    const url = new URL(script, base);
    assert.equal(url.origin, base);
    const response = await fetch(url);
    assert.ok(response.ok);
    return { asset: url.pathname, sha256: createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex') };
  }
  const context = await browser.newContext({ locale: 'en-US' });
  const app = await signIn(context);
  await app.getByRole('button', { name: 'Switch workspace', exact: true }).click();
  await app.getByTestId('workspace-install').click();
  await app.getByTestId('installation-dialog').getByRole('button', { name: 'Install app', exact: true }).click();
  await app.waitForURL(/\/cockpit\/i\/[a-f0-9-]+\//);
  const scope = new URL(app.url()).pathname.match(/^\/cockpit\/i\/[^/]+\//)[0];
  const scopedLogin = await app.evaluate(async scope => {
    const response = await fetch(scope + 'api/v1/cockpit/bootstrap');
    return { http: response.status, tenant: (await response.json()).tenant?.id };
  }, scope);
  assert.equal(scopedLogin.http, 200);
  assert.equal(scopedLogin.tenant, account.tenant);
  result.sameAuthenticatedWorkspace = true;
  result.mode = await app.evaluate(() => matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'scoped-tab');
  if (await app.getByTestId('installation-dialog').isVisible()) {
    await app.getByTestId('installation-dialog').getByRole('button', { name: 'Install app', exact: true }).click();
    const unavailable = app.getByTestId('installation-unavailable-dialog');
    result.installationUnavailable = await unavailable.waitFor({timeout:5000}).then(() => true, () => false);
    if (result.installationUnavailable) await app.keyboard.press('Escape');
  }
  await app.getByTestId('nav-chat').click();
  const input = app.getByTestId('chat-composer-input');
  await input.waitFor();
  result.oldBuild = await build(app);
  const before = await independentInventory();
  const oldPage = await app.evaluate(() => performance.timeOrigin);
  let posts = 0;
  app.on('request', request => {
    if (request.method() === 'POST' && /conversation|chat|message/.test(new URL(request.url()).pathname)) posts++;
  });
  await input.fill(draft);
  await app.screenshot({ path: out + '/draft-before-upgrade.png' });
  stage = 'swap signed engine and observe update notice';
  writeFileSync(sync + '/upgrade', '');
  save();
  for (let i = 0; i < 90 && !existsSync(sync + '/upgraded'); i++) await delay(1000);
  assert.ok(existsSync(sync + '/upgraded'));
  const focused = await context.newPage();
  await focused.goto('about:blank');
  await app.bringToFront();
  await focused.close();
  const reload = app.getByRole('button', { name: 'Reload', exact: true });
  await reload.waitFor({ timeout: 75000 });
  result.visibleUpdateNotice = true;
  result.draftPreserved = await input.inputValue() === draft;
  result.sameDocumentBeforeExplicitReload = await app.evaluate(() => performance.timeOrigin) === oldPage;
  await app.screenshot({ path: out + '/notice-before-reload.png' });
  assert.ok(result.draftPreserved && result.sameDocumentBeforeExplicitReload);
  stage = 'explicit Reload and independent readback';
  await reload.click();
  await app.getByText('Save your input first; reloading would discard it.', { exact: true }).waitFor({ timeout: 8000 });
  result.dirtyReloadGuardPreservedDraft = await input.inputValue() === draft
    && await app.evaluate(() => performance.timeOrigin) === oldPage;
  assert.equal(result.dirtyReloadGuardPreservedDraft, true);
  await app.screenshot({ path: out + '/dirty-reload-guard.png' });
  await input.fill('');
  await app.bringToFront();
  const clicked = await reload.click({ timeout: 8000 }).then(() => true, () => false);
  result.reloadActionClickableAfterDirtyGuard = clicked;
  if (clicked) {
    result.reloadMethod = 'Cockpit action';
  } else {
    result.reloadMethod = 'browser refresh after clearing draft';
    await app.screenshot({ path: out + '/after-clearing-draft.png' });
    await app.reload();
  }
  await app.waitForFunction(old => performance.timeOrigin !== old, oldPage, {timeout:30000});
  await app.getByTestId('nav-chat').waitFor();
  result.newBuild = await build(app);
  assert.notEqual(result.oldBuild.sha256, result.newBuild.sha256);
  const reader = await browser.newContext();
  const independent = await signIn(reader);
  await independent.getByTestId('nav-chat').click();
  await independent.getByTestId('chat-composer-input').waitFor();
  result.independentDraftTextVisible = (await independent.getByText(draft, {exact:true}).count()) > 0;
  const after = await independentInventory();
  result.noMessagePosted = posts === 0 && JSON.stringify(before) === JSON.stringify(after) && !result.independentDraftTextVisible;
  assert.ok(result.noMessagePosted);
  result.status = clicked ? 'scoped-tab-passed' : 'scoped-tab-partial';
} catch (error) {
  result.status = 'needs_triage';
  result.stage = stage;
  result.error = String(error.message).split('\n')[0].replace(/https?:\/\/[^ ]+/g, '<origin>').slice(0, 250);
  process.exitCode = 1;
} finally {
  save();
  await browser.close();
}
