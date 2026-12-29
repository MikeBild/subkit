// QA-14511: runs the selected chat composer journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every effect is read
// back through a channel other than the one that caused it: a Cockpit session in Chromium and HTTP with a
// second credential of the same member.
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import {
  ids, expected, sha256, judgeRemoveOne, judgeRestage,
} from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };
const tray = '/v1/chat/composer/attachments';
const conversations = '/v1/conversations';

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function api(path, { key, method = 'GET', body, expect, binary = false } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(60000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  http.push({ method, path: path.split('?')[0], status: res.status });
  if (binary && res.ok) return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data };
}
// The shared Egress helper's requests are claimed like every other call.
async function recorded(work) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const res = await original(input, init);
    http.push({ method: init.method ?? 'GET', path: new URL(String(input)).pathname, status: res.status });
    return res;
  };
  try { return await work(); } finally { globalThis.fetch = original; }
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
const rateLimitedSignIns = [];
async function launch() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  // The full Chromium in its new headless mode moves the window focus between tabs like a person's browser;
  // the headless shell reports every tab as focused, so journey 1 could not take the focus away.
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : { channel: 'chromium' }), args: ['--no-proxy-server'] });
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
/** Signs a person in to the Cockpit with an API key in a fresh session; follows the Engine's request limit once. */
async function cockpit(key, label) {
  const page = await freshPage();
  try {
    await page.goto(base);
    const limited = page.getByText('Requests may be temporarily limited', { exact: false });
    const signIn = page.getByTestId('auth-provider-api-key');
    await Promise.race([signIn.waitFor(), limited.waitFor()]).catch(() => {});
    if (await limited.isVisible().catch(() => false)) {
      rateLimitedSignIns.push(label);
      await delay(65000);
      await page.goto(base);
    }
    await signIn.click();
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
const shot = (page, name) => page.screenshot({ path: out + '/' + name + '.png' }).catch(() => {});
const chipLabels = page => page.locator('[data-testid^="chat-tray-"][data-testid$="-open"]').allTextContents();
/** Waits for the Cockpit's own GET of `path` while `action` runs; answers {http, body} or null without one. */
async function cockpitRead(page, path, action, timeout = 15000) {
  const response = page.waitForResponse(res => new URL(res.url()).pathname === path && res.request().method() === 'GET', { timeout }).catch(() => null);
  await action();
  const res = await response;
  if (!res) return null;
  return { http: res.status(), body: await res.json().catch(() => null) };
}
/** The chips once the composer settled: waits for `count` chips (0 waits for the composer input only). */
async function settledChips(page, count) {
  await page.getByTestId('chat-composer-input').waitFor().catch(() => {});
  if (count > 0) await page.getByTestId('chat-tray-' + (count - 1) + '-open').waitFor().catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  return chipLabels(page);
}

let owner;
async function issueKey(ownerId, name) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}
/** A synthetic member invited and redeemed over HTTP, with two separate API keys: `key` acts, `reader` reads back. */
async function member(name) {
  const user = (await api('/v1/identity/users', { key: owner.api_key, method: 'POST', expect: 201, body: {
    email: name + '@example.test', display_name: name, role: 'member', invite: {},
  } })).data;
  secrets.push(user.invite?.plaintext_token);
  await api('/v1/identity/invites/redeem', { method: 'POST', expect: 200, body: { token: user.invite.plaintext_token } });
  return { id: user.id, name, key: await issueKey(user.id, name + ' session'), reader: await issueKey(user.id, name + ' independent readback') };
}

// ---- Composer helpers ----------------------------------------------------------------------------------
const contents = name => Buffer.from('Synthetic composer contents for ' + name + ' · São Paulo · 東京\n');
const upload = (filename, bytes) => ({ filename, content_type: 'text/plain', content_base64: bytes.toString('base64') });
const reply = res => ({ http: res.status, code: res.data?.code ?? null });
const staged = (res, filename) => ({ ...reply(res), id: res.data?.id ?? null, file: res.data?.file?.id ?? null, filename, size: res.data?.file?.size_bytes ?? null });
const pendingOf = async key => (await api(tray, { key, expect: 200 })).data.items.map(row => row.id);
const filesOf = async key => (await api('/v1/files', { key, expect: 200 })).data.items.map(file => file.id).sort();
const newConversation = async (key, title) => (await api(conversations, { key, method: 'POST', body: { title }, expect: 201 })).data.conversation.id;
const attachmentsPath = id => conversations + '/' + id + '/attachments';
const linkedOf = async (key, id) => (await api(attachmentsPath(id), { key, expect: 200 })).data.attachments.map(file => file.id).sort();
const claim = async (key, id, pending) => {
  const res = await api(tray + '/claim', { key, method: 'POST', body: { conversation_id: id, ids: pending } });
  return { ...reply(res), files: (res.data?.attachments ?? []).map(file => file.id).sort() };
};
async function download(key, file) {
  const res = await api('/v1/files/' + encodeURIComponent(file) + '/content', { key, binary: true });
  return res.bytes ? { http: res.status, bytes: res.bytes.length, sha256: sha256(res.bytes) } : { http: res.status, code: res.data?.code ?? null };
}

/** The member's pending entries as the reader key lists them: [{id, file, expiresAt}]. */
const entriesOf = async key => (await api(tray, { key, expect: 200 })).data.items.map(row => ({ id: row.id, file: row.file?.id ?? null, expiresAt: row.expires_at ?? null }));
/** Stages a file that already exists ({"$file": id}); `sentAt` is when the request left. */
async function stageExisting(key, file) {
  const sentAt = Date.now();
  const res = await api(tray, { key, method: 'POST', body: { $file: file } });
  return { ...reply(res), id: res.data?.id ?? null, file: res.data?.file?.id ?? null, expiresAt: res.data?.expires_at ?? null, sentAt };
}
/** A fresh Cockpit session on the chat; answers its chips once `count` chips are shown. */
async function freshChips(key, label, count, evidence) {
  const page = await cockpit(key, label);
  await page.goto(base + '/cockpit/chat');
  const chips = await settledChips(page, count);
  await shot(page, evidence);
  await closeContext(page);
  return chips;
}

// Journey 1: removing one of two waiting entries in the Cockpit keeps the other and both original files.
async function removeOneJourney() {
  const o = { downloads: {}, expectedSha256: {} };
  step('remove: member');
  const person = await member('qa14511-remove-member');
  step('remove: stage two files');
  const keepBytes = contents('keep'), discardBytes = contents('discard');
  o.expectedSha256 = { keep: sha256(keepBytes), discard: sha256(discardBytes) };
  o.keep = staged(await api(tray, { key: person.key, method: 'POST', body: upload('keep.txt', keepBytes) }), 'keep.txt');
  await delay(30);
  o.discard = staged(await api(tray, { key: person.key, method: 'POST', body: upload('discard.txt', discardBytes) }), 'discard.txt');
  fail(o.keep.http === 201 && o.discard.http === 201, 'staging the two files answered HTTP ' + o.keep.http + ' and ' + o.discard.http);
  step('remove: open the chat');
  const page = await cockpit(person.key, 'remove');
  await page.goto(base + '/cockpit/chat');
  o.chipsBefore = await settledChips(page, 2);
  await shot(page, ids[0] + '-before');
  step('remove: remove one entry in the Cockpit');
  const index = o.chipsBefore.findIndex(label => label.split(' · ')[0].trim() === o.discard.filename);
  fail(index >= 0, 'the composer offers no chip for ' + o.discard.filename + ': ' + JSON.stringify(o.chipsBefore));
  const deleted = page.waitForResponse(res => res.request().method() === 'DELETE' && new URL(res.url()).pathname.startsWith(tray + '/'), { timeout: 15000 }).catch(() => null);
  await page.getByTestId('chat-tray-' + index + '-remove').click();
  const res = await deleted;
  o.removed = res && { http: res.status(), id: decodeURIComponent(new URL(res.url()).pathname.slice(tray.length + 1)) };
  await page.getByTestId('chat-tray-1-open').waitFor({ state: 'hidden' }).catch(() => {});
  o.chipsAfter = await settledChips(page, 1);
  await shot(page, ids[0]);
  await closeContext(page);
  step('remove: independent read-back');
  o.pending = await pendingOf(person.reader);
  o.files = await filesOf(person.reader);
  o.downloads = { keep: await download(person.reader, o.keep.file), discard: await download(person.reader, o.discard.file) };
  o.cockpit = { chips: await freshChips(person.reader, 'remove-fresh', 1, ids[0] + '-fresh') };
  save(ids[0] + '.observation.json', o);
  return judgeRemoveOne(o);
}

// Journey 2: staging an already claimed file again, and once more, renews one waiting entry.
async function restageJourney() {
  const o = {};
  step('restage: member');
  const person = await member('qa14511-restage-member');
  step('restage: stage and claim the file');
  const bytes = contents('reusable');
  o.expectedSha256 = sha256(bytes);
  o.original = staged(await api(tray, { key: person.key, method: 'POST', body: upload('reusable.txt', bytes) }), 'reusable.txt');
  fail(o.original.http === 201, 'staging the file answered HTTP ' + o.original.http + ' ' + (o.original.code ?? ''));
  const conversation = await newConversation(person.key, 'Synthetic restage conversation');
  o.claimed = await claim(person.key, conversation, [o.original.id]);
  o.pendingAfterClaim = await pendingOf(person.reader);
  step('restage: stage the claimed file again');
  o.first = await stageExisting(person.key, o.original.file);
  // Long enough for a later expiry even when the Engine answers whole seconds.
  await delay(1500);
  step('restage: stage it once more');
  o.second = await stageExisting(person.key, o.original.file);
  step('restage: independent read-back');
  o.pending = await entriesOf(person.reader);
  o.links = await linkedOf(person.reader, conversation);
  o.download = await download(person.reader, o.original.file);
  o.cockpit = { chips: await freshChips(person.reader, 'restage', 1, ids[1]) };
  save(ids[1] + '.observation.json', o);
  return judgeRestage(o);
}

const journeys = [removeOneJourney, restageJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14511-owner@example.test', tenant_name: 'Synthetic QA14511 composer workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  // A new workspace asks before a file's bytes leave SubKit through an API key (when-subkit-asks.en.md); the
  // documented way to read them back without a question is workspace Egress, allowed here as fixture setup.
  await recorded(() => allowWorkspaceEgressWithKey(base, owner.api_key));
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    step('');
    let row;
    try { row = await journeys[index](); }
    catch (error) {
      const pages = (browser?.contexts() ?? []).flatMap(context => context.pages());
      for (const [n, page] of pages.entries()) await shot(page, id + '-interrupted-' + n);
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
