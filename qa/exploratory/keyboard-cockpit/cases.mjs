import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const started = performance.now();
const report = { release: env.QA_RELEASE_TAG ?? PIN.tag, persona: 'Synthetic keyboard-only Cockpit operator',
  image: env.SUBKIT_IMAGE, engine_binary_sha256: env.QA_ENGINE_BINARY_SHA,
  cli_binary_sha256: env.QA_CLI_SHA, image_config: env.QA_ENGINE_ID, machine_sha256: env.QA_MACHINE_SHA, cases: [] };
let key;

async function call(path, { method = 'GET', body, state, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(state ? { 'x-subkit-csrf': state.csrf } : credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  if (state) return state.page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options });
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
const out = env.QA_RESULTS;
const noteTitle = 'Keyboard new intake note';
const noteBody = 'Synthetic note entered using only the keyboard.';
const seedTitle = 'Keyboard existing intake note';
let page;
let cdp;
let activeCase;
let failed = false;
const save = () => writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
const get = async path => ensure(await call(path), 200, path);

async function focus() {
  const { result } = await cdp.send('Runtime.evaluate', { expression: 'document.activeElement', objectGroup: 'focus' });
  try {
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false });
    const node = nodes[0];
    return { role: node?.role?.value ?? null, name: node?.name?.value ?? '', ignored: node?.ignored ?? null };
  } finally { await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'focus' }); }
}
async function press(keyName) {
  await page.keyboard.press(keyName);
  await pause(45);
  const current = await focus();
  activeCase?.focus.push({ key: keyName, ...current });
  return current;
}
async function walk(name, { keyName = 'Tab', roles, cap = 90 } = {}) {
  let current = await focus();
  for (let i = 0; i <= cap; i++) {
    if (name.test(current.name) && (!roles || roles.includes(current.role))) return current;
    if (i < cap) current = await press(keyName);
  }
  throw new Error('Keyboard could not reach ' + name + ' (' + current.role + ' ' + current.name + ')');
}
async function type(text) {
  await page.keyboard.type(text);
  activeCase?.focus.push({ key: 'typed text', ...await focus() });
}
async function activate(name, roles) {
  await walk(name, { roles });
  await press('Enter');
}
async function check(goal, path, acceptance, run) {
  activeCase = { goal, initial_route: path, acceptance, focus: [] };
  report.cases.push(activeCase);
  try {
    await page.goto(env.QA_BASE + path, { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: 'Overview', exact: true }).waitFor({ timeout: 10000 });
    activeCase.theme = await page.evaluate(() => ({
      media: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
      root: document.documentElement.className, color_scheme: getComputedStyle(document.documentElement).colorScheme,
    }));
    activeCase.evidence = await run();
    activeCase.status = activeCase.evidence?.verdict ?? 'passed';
  } catch (error) {
    failed = true;
    activeCase.status = 'unverified';
    activeCase.reason = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1100);
    activeCase.visible = (await page.locator('body').innerText().catch(() => '')).slice(-2400);
  }
  activeCase.final_route = new URL(page.url()).pathname + new URL(page.url()).search;
  await page.screenshot({ path: out + '/' + goal + '.png', animations: 'disabled' }).catch(() => {});
  save();
  activeCase = null;
}

try {
  assert.equal((await get('/health')).version, report.release.slice(1));
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'keyboard@subkit-qa.example', tenant_name: 'Keyboard Cockpit QA',
    llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Keyboard operator',
  } }), 201, 'user key').plaintext_key;
  const seed = ensure(await call('/v1/intake/items', { method: 'POST', body: {
    title: seedTitle, body: 'Existing synthetic note.', category: 'keyboard-notes', captured_at: '2026-11-23T12:00:00.000Z',
    client_request_id: '77000000-0000-4000-8000-000000000009',
  } }), 201, 'seed note');
  const connector = ensure(await call('/v1/connectors', { method: 'POST', body: {
    name: 'Keyboard protected connector', slug: 'keyboard-protected-connector', environment: 'dev',
    driver: 'http', auth_type: 'none', base_url: 'https://keyboard-fixture.example.test',
  } }), 201, 'seed connector');
  report.fixtures = { note_id: seed.id, connector_id: connector.id };
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE });
  try {
    page = await browser.newPage({ locale: 'en-US', colorScheme: 'light', viewport: { width: 1440, height: 900 } });
    report.chromium = browser.version();
    page.setDefaultTimeout(9000);
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Accessibility.enable');
    // Authenticate the disposable fixture through the released public form.
    // Test journeys start after authentication and use keyboard input only.
    await page.goto(env.QA_BASE);
    const provider = page.getByTestId('auth-provider-api-key');
    const url = await provider.getAttribute('href');
    assert.ok(url, 'API-key provider URL');
    await page.goto(new URL(url, env.QA_BASE).href);
    await Promise.all([
      page.waitForURL(/\/cockpit(?:[/?#]|$)/),
      page.evaluate(key => {
        const input = document.querySelector('input[name=api_key]');
        input.value = key;
        input.form.requestSubmit();
      }, key),
    ]);
    assert.equal((await page.evaluate(async () => (await fetch('/v1/cockpit/bootstrap')).status)), 200);
    const skip = page.getByTestId('setup-skip');
    await page.goto(env.QA_BASE + '/cockpit/intake');
    if (await skip.waitFor({ timeout: 2000 }).then(() => true, () => false)) {
      await activate(/^(Not now|Skip)$/i, ['button', 'link']);
      await skip.waitFor({ state: 'hidden' });
    }

    await check('find-existing-note', '/cockpit/', 'Follow Inbox navigation by keyboard and open the exact existing note', async () => {
      await activate(/^Inbox(?: \d+)?$/i, ['link']);
      await page.waitForURL(/\/intake/);
      await activate(/^Keyboard Notes(?: \d+)?$/i, ['button']);
      await activate(new RegExp(seedTitle, 'i'), ['link', 'button', 'row']);
      await page.waitForURL(url => url.pathname.includes(seed.id), { timeout: 8000 });
      const persisted = await get('/v1/intake/items/' + seed.id);
      assert.equal(persisted.title, seedTitle);
      await page.getByText(seedTitle, { exact: true }).filter({ visible: true }).first().waitFor();
      return { id: persisted.id, title: persisted.title, state: persisted.state };
    });

    await check('save-note-form', '/cockpit/intake', 'Tab into labelled Title and Content, enter a note, and save it with Enter', async () => {
      await activate(/^Add (entry|a note)$/i, ['button']);
      const dialog = page.getByRole('dialog', { name: 'Add to intake' });
      await dialog.waitFor();
      await walk(/^Title$/i, { roles: ['textbox', 'textField'] });
      await type(noteTitle);
      await walk(/^(Content|Text|Note)$/i, { roles: ['textbox', 'textField'] });
      await type(noteBody);
      await page.screenshot({ path: out + '/filled-note-keyboard.png', animations: 'disabled' });
      const [res] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/intake/items'),
        activate(/^Add$/i, ['button']),
      ]);
      assert.equal(res.status(), 201);
      const created = await res.json();
      await dialog.waitFor({ state: 'hidden' });
      const persisted = await get('/v1/intake/items/' + created.id);
      assert.equal(persisted.title, noteTitle);
      assert.equal(persisted.body, noteBody);
      assert.equal(persisted.state, 'collected');
      return { id: persisted.id, title: persisted.title, body: persisted.body, state: persisted.state };
    });

    const connectorPath = '/cockpit/connectors/' + connector.id;
    await check('dismiss-destructive-confirmation', connectorPath, 'Open connector delete confirmation with Enter and dismiss with Escape; connector remains unchanged', async () => {
      const baseline = await get('/v1/connectors/' + connector.id);
      const menuTrigger = await walk(/^(More|Actions|More actions|Open menu|Options)$/i, { roles: ['button'] });
      await press('Enter');
      await walk(/^(Delete|Delete connector)$/i, { keyName: 'ArrowDown', roles: ['menuitem', 'button'], cap: 12 });
      await press('Enter');
      const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ visible: true }).first();
      await dialog.waitFor();
      const before = await focus();
      const forward = await press('Tab');
      const backward = await press('Shift+Tab');
      await page.screenshot({ path: out + '/delete-confirmation-keyboard.png', animations: 'disabled' });
      await press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await pause(250);
      const restored = await focus();
      const actual = await get('/v1/connectors/' + connector.id);
      for (const field of ['id', 'display_name', 'base_url', 'updated_at']) assert.deepEqual(actual[field], baseline[field]);
      const next = await press('Tab');
      const previous = await press('Shift+Tab');
      assert.ok(next.name && !next.ignored, 'Tab after dismissal reaches a named accessible control');
      const result = { id: actual.id, unchanged: true, menuTrigger, before, forward, backward, restored, next, previous };
      if (!restored.name && next.name === 'Keyboard Cockpit QA') {
        // Pointer comparison diagnoses the observed focus reset only.
        await page.getByRole('button', { name: menuTrigger.name, exact: true }).click();
        await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
        await pause(250);
        result.pointer_diagnostic = { restored: await focus(), next: await press('Tab') };
        assert.equal((await get('/v1/connectors/' + connector.id)).updated_at, baseline.updated_at);
        result.verdict = 'confirmed-defect';
      }
      return result;
    });

    await check('side-panel-keyboard-dismissal', connectorPath, 'Open documented side panel with Ctrl+J, enter it using Tab and close it from inside with Escape', async () => {
      await press('Control+j');
      const region = page.getByRole('complementary', { name: /side panel/i }).or(page.getByRole('dialog', { name: /side panel/i })).filter({ visible: true }).first();
      await region.waitFor({ timeout: 5500 });
      let inside = false;
      for (let i = 0; i < 60; i++) {
        inside = await region.evaluate(el => el.contains(document.activeElement));
        if (inside) break;
        await press('Tab');
      }
      assert.ok(inside, 'keyboard reached an element inside the open side panel');
      await page.screenshot({ path: out + '/side-panel-keyboard-open.png', animations: 'disabled' });
      await press('Escape');
      await region.waitFor({ state: 'hidden', timeout: 5500 });
      const next = await press('Tab');
      assert.ok(next.name && !next.ignored, 'next Tab reaches a named accessible control');
      const saved = await get('/v1/connectors/' + connector.id);
      assert.equal(saved.id, connector.id);
      return { id: saved.id, next };
    });
  } finally { await browser.close(); }
} catch (error) {
  report.failure = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1600);
}
report.runtime = { seconds: (performance.now() - started) / 1000, max_rss_kib: process.resourceUsage().maxRSS };
save();
console.log(JSON.stringify({ failure: report.failure, cases: report.cases.map(c => [c.goal, c.status, c.reason]) }));
if (failed || report.failure) process.exitCode = 1;
