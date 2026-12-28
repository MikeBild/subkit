// QA-14505: runs the selected cockpit journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every effect is read
// back through a channel other than the one that caused it: a fresh Cockpit session in Chromium and HTTP
// with a second credential.
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import {
  ids, expected, composerCapacity,
  judgeSignedOutLogin, judgeAccessibleAttribution, judgeCapacityRecovery, judgeClaimSelected,
} from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };
const tray = '/v1/chat/composer/attachments';
const brandingPath = '/v1/tenant/branding';

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function api(path, { key, method = 'GET', body, expect, html = false } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(html ? { accept: 'text/html' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  http.push({ method, path: path.split('?')[0], status: res.status });
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data, text };
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
const rateLimitedSignIns = [];
async function launch() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : {}), args: ['--no-proxy-server'] });
  return browser;
}
/** A fresh browser context (no cookies); the Cockpit's own /v1 calls are recorded. */
async function freshPage() {
  const context = await (await launch()).newContext({ locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', viewport: { width: 1280, height: 900 } });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base && url.pathname.startsWith('/v1/')) browserCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  return page;
}
/** A fresh signed-out session on the Cockpit login; follows the Engine's request limit once, as a person would. */
async function loginPage(label) {
  const page = await freshPage();
  await page.goto(base);
  const limited = page.getByText('Requests may be temporarily limited', { exact: false });
  const signIn = page.getByTestId('auth-provider-api-key');
  await Promise.race([signIn.waitFor(), limited.waitFor()]).catch(() => {});
  if (await limited.isVisible().catch(() => false)) {
    rateLimitedSignIns.push(label);
    await delay(65000);
    await page.goto(base);
  }
  await signIn.waitFor();
  return page;
}
/** Signs a person in to the Cockpit with an API key in a fresh session and returns the page. */
async function cockpit(key, label) {
  const page = await loginPage(label);
  try {
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name=api_key]');
    await field.fill(key);
    await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  } catch (error) {
    await page.screenshot({ path: out + '/cockpit-sign-in-' + label + '.png' }).catch(() => {});
    const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    throw new Error('Cockpit sign-in at ' + new URL(page.url()).pathname + ' failed: ' + String(error.message).split('\n')[0] + ' Page: ' + text);
  }
  const skip = page.getByTestId('setup-skip').filter({ visible: true });
  if (await skip.first().waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.first().click();
    await skip.first().waitFor({ state: 'hidden' });
  }
  return page;
}
const closeContext = page => page.context().close().catch(() => {});
const visible = locator => locator.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const bodyText = async page => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');

let owner;
async function issueKey(ownerId, name) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}
/** A synthetic person invited and redeemed over HTTP, with two separate API keys: `key` acts, `reader` reads back. */
async function account(name, role) {
  const user = (await api('/v1/identity/users', { key: owner.api_key, method: 'POST', expect: 201, body: {
    email: name + '@example.test', display_name: name, role, invite: {},
  } })).data;
  secrets.push(user.invite?.plaintext_token);
  await api('/v1/identity/invites/redeem', { method: 'POST', expect: 200, body: { token: user.invite.plaintext_token } });
  return { id: user.id, name, key: await issueKey(user.id, name + ' session'), reader: await issueKey(user.id, name + ' independent readback') };
}

// ---- Branding ------------------------------------------------------------------------------------------
async function persistedBranding(key) {
  const { revision, subtitle, palette } = (await api(brandingPath, { key, expect: 200 })).data;
  return { revision, subtitle: subtitle ?? null, palette: palette ?? null };
}
/** Saves a subtitle and a palette through the documented PUT, keeping both logos. */
async function saveBranding(key, revision, subtitle, palette) {
  const res = await api(brandingPath, { key, method: 'PUT', body: {
    revision, display_name: null, subtitle, palette, logos: { light: { operation: 'keep' }, dark: { operation: 'keep' } },
  } });
  return { http: res.status, code: res.data?.code ?? null };
}
/** What a fresh signed-out visitor sees on the login. */
async function signedOutLogin(subtitle, label) {
  const page = await loginPage(label);
  const text = await bodyText(page);
  const seen = { title: await page.title(), subkit: /SubKit/.test(text), subtitle: subtitle ? text.includes(subtitle) : false };
  await page.screenshot({ path: out + '/' + ids[0] + '-' + label + '.png' });
  await closeContext(page);
  return seen;
}

// Journey 1: the signed-out login keeps the SubKit look while signed-in members get the workspace branding.
async function signedOutLoginJourney() {
  const o = { subtitle: 'Synthetic branded entry QA14505' };
  step('login: accounts');
  const reader = await account('qa14505-login-observer', 'admin');
  const member = await account('qa14505-login-member', 'member');
  const writer = await issueKey(owner.user_id, 'qa14505 branding publisher');
  step('login: unbranded login');
  o.baseline = await signedOutLogin(null, 'baseline');
  step('login: publish branding');
  o.save = await saveBranding(writer, (await persistedBranding(reader.reader)).revision, o.subtitle, 'teal');
  o.persisted = await persistedBranding(reader.reader);
  step('login: fresh signed-out login');
  o.login = await signedOutLogin(o.subtitle, 'signed-out');
  // The same login, read over plain HTTP without a session: the server-rendered sign-in chooser.
  const html = (await api('/v1/identity/login/start?redirect_to=/cockpit', { html: true })).text;
  o.loginHtml = { title: html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? null, subtitle: html.includes(o.subtitle) };
  step('login: fresh signed-in member');
  const page = await cockpit(member.key, 'login-member');
  o.cockpit = { subtitle: await visible(page.getByText(o.subtitle, { exact: true })), title: await page.title() };
  await page.screenshot({ path: out + '/' + ids[0] + '.png' });
  await closeContext(page);
  save(ids[0] + '.observation.json', o);
  return judgeSignedOutLogin(o);
}

// Journey 2: the accessible "powered by SubKit" credit stays while custom branding is active.
async function attributionJourney() {
  const o = { subtitle: 'Synthetic customized workspace QA14505', palette: 'indigo' };
  step('attribution: accounts');
  const reader = await account('qa14505-attribution-observer', 'admin');
  const writer = await issueKey(owner.user_id, 'qa14505 branding editor');
  step('attribution: save subtitle and palette');
  o.save = await saveBranding(writer, (await persistedBranding(reader.reader)).revision, o.subtitle, o.palette);
  o.persisted = await persistedBranding(reader.reader);
  step('attribution: fresh signed-in session');
  const page = await cockpit(reader.key, 'attribution');
  // The branding this session received: custom branding is active when it is configured at the saved revision.
  const branding = await page.evaluate(async () => (await (await fetch('/v1/cockpit/bootstrap')).json()).branding ?? null);
  const subtitle = await visible(page.getByText(o.subtitle, { exact: true }));
  await page.waitForLoadState('networkidle').catch(() => {});
  const tree = await page.locator('body').ariaSnapshot();
  o.cockpit = {
    branding: branding && { configured: branding.configured, revision: branding.revision, subtitle: branding.subtitle, palette: branding.palette },
    subtitleVisible: subtitle, path: new URL(page.url()).pathname, credit: tree.split('\n').find(line => /powered by/i.test(line))?.trim() ?? null, tree,
  };
  await page.screenshot({ path: out + '/' + ids[1] + '.png' });
  await closeContext(page);
  save(ids[1] + '.observation.json', o);
  return judgeAccessibleAttribution(o);
}

// ---- Chat composer -------------------------------------------------------------------------------------
const upload = name => ({ filename: name + '.txt', content_type: 'text/plain', content_base64: Buffer.from('Synthetic composer contents for ' + name + '\n').toString('base64') });
const entry = row => ({ id: row.id, file: row.file?.id ?? null, filename: row.file?.filename ?? null });
const trayOf = async key => (await api(tray, { key, expect: 200 })).data.items.map(entry);
const filesOf = async key => (await api('/v1/files', { key, expect: 200 })).data.items.map(file => file.id);
const stageAs = async (key, name) => entry((await api(tray, { key, method: 'POST', body: upload(name), expect: 201 })).data);
const chipLabels = page => page.locator('[data-testid^="chat-tray-"][data-testid$="-open"]').allTextContents();

// Journey 3: a full composer refuses the eleventh file without a partial change and takes it after a removal.
async function capacityJourney() {
  const o = {};
  step('capacity: member');
  const member = await account('qa14505-capacity-member', 'member');
  step('capacity: fill ten slots');
  o.staged = [];
  for (let n = 1; n <= composerCapacity; n++) {
    o.staged.push(await stageAs(member.key, 'capacity-' + String(n).padStart(2, '0')));
    // Distinct staging times keep the newest-first order unambiguous.
    await delay(30);
  }
  o.full = await trayOf(member.reader);
  o.filesBefore = await filesOf(member.reader);
  step('capacity: eleventh file');
  const eleventh = upload('capacity-11');
  const refused = await api(tray, { key: member.key, method: 'POST', body: eleventh });
  o.refused = { http: refused.status, code: refused.data?.code ?? null };
  o.afterRefusal = await trayOf(member.reader);
  o.filesAfterRefusal = await filesOf(member.reader);
  step('capacity: remove one entry in the Cockpit');
  const page = await cockpit(member.key, 'capacity');
  await page.goto(base + '/cockpit/chat');
  await page.getByTestId('chat-tray-' + (composerCapacity - 1) + '-open').waitFor();
  o.uiFull = await chipLabels(page);
  await page.screenshot({ path: out + '/' + ids[2] + '-full.png' });
  // The oldest entry, found by its name among the chips.
  const dropped = o.full.at(-1);
  const index = o.uiFull.findIndex(label => label.split(' · ')[0].trim() === dropped.filename);
  fail(index >= 0, 'the Cockpit composer shows no chip for ' + dropped.filename);
  const [deleted] = await Promise.all([
    page.waitForResponse(res => new URL(res.url()).pathname === tray + '/' + dropped.id && res.request().method() === 'DELETE'),
    page.getByTestId('chat-tray-' + index + '-remove').click(),
  ]);
  o.removed = { id: dropped.id, filename: dropped.filename, http: deleted.status() };
  o.afterRemoval = await trayOf(member.reader);
  step('capacity: retry the eleventh file');
  const retry = await api(tray, { key: member.key, method: 'POST', body: eleventh });
  o.retry = { http: retry.status, code: retry.data?.code ?? null, ...(retry.status === 201 ? entry(retry.data) : {}) };
  o.afterRetry = await trayOf(member.reader);
  await page.reload();
  await page.getByTestId('chat-tray-0-open').waitFor().catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  o.uiAfterRetry = await chipLabels(page);
  await page.screenshot({ path: out + '/' + ids[2] + '.png' });
  await closeContext(page);
  save(ids[2] + '.observation.json', o);
  return judgeCapacityRecovery(o);
}

// Journey 4: a claim of two of three waiting files moves exactly those two; the third stays in the composer.
async function claimJourney() {
  const o = {};
  step('claim: member');
  const member = await account('qa14505-claim-member', 'member');
  step('claim: stage three files');
  o.staged = [];
  for (const name of ['claim-first', 'leave-pending', 'claim-last']) {
    o.staged.push(await stageAs(member.key, name));
    await delay(30);
  }
  const conversation = (await api('/v1/conversations', { key: member.key, method: 'POST', body: { title: 'Synthetic selected handoff' }, expect: 201 })).data.conversation.id;
  const attachmentsPath = '/v1/conversations/' + conversation + '/attachments';
  const linked = async key => (await api(attachmentsPath, { key, expect: 200 })).data.attachments.map(file => file.id);
  o.before = await linked(member.reader);
  step('claim: claim two of three');
  o.selected = [o.staged[0], o.staged[2]];
  const claim = await api(tray + '/claim', { key: member.key, method: 'POST', body: { conversation_id: conversation, ids: o.selected.map(row => row.id) } });
  o.claim = { http: claim.status, code: claim.data?.code ?? null, files: (claim.data?.attachments ?? []).map(file => file.id) };
  o.attachments = await linked(member.reader);
  o.pending = (await trayOf(member.reader)).map(({ id, file }) => ({ id, file }));
  step('claim: open the conversation fresh');
  const page = await cockpit(member.reader, 'claim');
  const [readback] = await Promise.all([
    page.waitForResponse(res => new URL(res.url()).pathname === attachmentsPath && res.request().method() === 'GET'),
    page.goto(base + '/cockpit/chat/' + conversation),
  ]);
  const cockpitAttachments = readback.status() === 200 ? (await readback.json()).attachments.map(file => file.id) : [];
  await page.getByTestId('chat-tray-0-open').waitFor().catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  o.cockpit = { path: new URL(page.url()).pathname, http: readback.status(), attachments: cockpitAttachments, chips: await chipLabels(page) };
  await page.screenshot({ path: out + '/' + ids[3] + '.png' });
  await closeContext(page);
  save(ids[3] + '.observation.json', o);
  return judgeClaimSelected(o);
}

const journeys = [signedOutLoginJourney, attributionJourney, capacityJourney, claimJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14505-owner@example.test', tenant_name: 'Synthetic QA14505 cockpit workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    step('');
    let row;
    try { row = await journeys[index](); }
    catch (error) {
      const pages = (browser?.contexts() ?? []).flatMap(context => context.pages());
      for (const [n, page] of pages.entries()) await page.screenshot({ path: out + '/' + id + '-interrupted-' + n + '.png' }).catch(() => {});
      row = { status: 'failed', expected: expected[index], actual: (stage ? stage + ': ' : '') + String(error.message).split('\n')[0] };
    }
    for (const context of browser?.contexts() ?? []) await context.close().catch(() => {});
    attempts.push({ id, ...row, evidence: [id + '.observation.json', id + '.png'] });
  }
} catch (error) {
  for (const [index, id] of ids.entries())
    if (selected.includes(id) && !attempts.some(row => row.id === id))
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: 'Setup did not complete: ' + String(error.message).split('\n')[0] });
} finally {
  await browser?.close();
}
const status = attempts.some(row => row.status === 'failed') ? 'failed' : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
save('browser-calls.json', { calls: browserCalls, rateLimitedSignIns });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions: [], attempts, verdict_before_log_check: status });
