// QA-14510: runs the selected chat composer journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every effect is read
// back through a channel other than the one that caused it: a Cockpit session in Chromium and HTTP with a
// second credential of the same member.
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import {
  ids, expected, composerLimitBytes, sha256,
  judgeFocus, judgePrivateHandoff, judgeStaleSelection, judgeOversized,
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
const stageAs = async (key, name) => {
  const row = staged(await api(tray, { key, method: 'POST', body: upload(name + '.txt', contents(name)) }), name + '.txt');
  fail(row.http === 201, 'POST ' + tray + ' HTTP ' + row.http + ' ' + (row.code ?? ''));
  return row;
};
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

// Journey 1: an open chat offers a file staged while it had no focus, once it gets the focus back.
async function focusJourney() {
  const o = {};
  step('focus: member');
  const person = await member('qa14510-focus-member');
  step('focus: open the chat');
  const page = await cockpit(person.key, 'focus');
  await page.goto(base + '/cockpit/chat');
  await page.getByTestId('chat-composer-input').waitFor();
  const other = await page.context().newPage();
  // Playwright otherwise reports document.hasFocus() as true in every page.
  for (const tab of [page, other]) {
    const session = await tab.context().newCDPSession(tab);
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await session.detach();
  }
  await other.goto('about:blank');
  await other.bringToFront();
  o.focusBefore = await page.evaluate(() => document.hasFocus());
  o.chipsBefore = await chipLabels(page);
  step('focus: stage a file for the open chat');
  const bytes = contents('focus');
  o.expectedSha256 = sha256(bytes);
  o.staged = staged(await api(tray, { key: person.key, method: 'POST', body: upload('focus.txt', bytes) }), 'focus.txt');
  step('focus: focus the chat again');
  const refresh = await cockpitRead(page, tray, () => page.bringToFront());
  o.refresh = refresh && { http: refresh.http };
  o.focusAfter = await page.evaluate(() => document.hasFocus());
  o.chipsAfter = await settledChips(page, 1);
  await shot(page, ids[0]);
  await closeContext(page);
  step('focus: independent read-back');
  o.pending = await pendingOf(person.reader);
  if (o.staged.file) o.download = await download(person.reader, o.staged.file);
  save(ids[0] + '.observation.json', o);
  return judgeFocus(o);
}

// Journey 2: a waiting file stays private to its owner; another member can neither see, remove nor claim it.
async function privateHandoffJourney() {
  const o = { other: {}, owner: {} };
  step('private: members');
  const first = await member('qa14510-handoff-owner');
  const second = await member('qa14510-handoff-other');
  step('private: stage the handoff');
  const bytes = contents('private-handoff');
  o.expectedSha256 = sha256(bytes);
  o.staged = staged(await api(tray, { key: first.key, method: 'POST', body: upload('private-handoff.txt', bytes) }), 'private-handoff.txt');
  fail(o.staged.http === 201, 'staging the handoff answered HTTP ' + o.staged.http);
  const otherConversation = await newConversation(second.key, 'Synthetic other member chat');
  step('private: the other member opens the chat');
  const otherPage = await cockpit(second.key, 'private-other');
  const read = await cockpitRead(otherPage, tray, () => otherPage.goto(base + '/cockpit/chat'));
  o.other.cockpit = read && { http: read.http, items: (read.body?.items ?? []).map(row => row.id) };
  o.other.chips = await settledChips(otherPage, 0);
  await shot(otherPage, ids[1] + '-other');
  await closeContext(otherPage);
  o.other.pending = await pendingOf(second.reader);
  step('private: the other member tries to remove and claim');
  o.other.remove = reply(await api(tray + '/' + encodeURIComponent(o.staged.id), { key: second.key, method: 'DELETE' }));
  const otherClaim = await claim(second.key, otherConversation, [o.staged.id]);
  o.other.claim = { http: otherClaim.http, code: otherClaim.code };
  o.other.attachments = await linkedOf(second.reader, otherConversation);
  step('private: the owner reopens and claims');
  o.owner.pendingAfterRefusals = await pendingOf(first.reader);
  const ownerPage = await cockpit(first.reader, 'private-owner');
  await ownerPage.goto(base + '/cockpit/chat');
  o.owner.chips = await settledChips(ownerPage, 1);
  await shot(ownerPage, ids[1]);
  await closeContext(ownerPage);
  const ownerConversation = await newConversation(first.key, 'Synthetic owner handoff');
  const ownerClaim = await claim(first.key, ownerConversation, [o.staged.id]);
  o.owner.claim = { http: ownerClaim.http, code: ownerClaim.code };
  o.owner.attachments = await linkedOf(first.reader, ownerConversation);
  o.owner.pendingAfterClaim = await pendingOf(first.reader);
  o.owner.download = await download(first.reader, o.staged.file);
  save(ids[1] + '.observation.json', o);
  return judgePrivateHandoff(o);
}

// Journey 3: a claim that names a removed entry changes nothing; the corrected claim attaches exactly one file.
async function staleSelectionJourney() {
  const o = {};
  step('stale: member');
  const person = await member('qa14510-stale-member');
  step('stale: stage two files and remove one');
  o.stale = await stageAs(person.key, 'stale-selection');
  await delay(30);
  o.live = await stageAs(person.key, 'still-waiting');
  const conversation = await newConversation(person.key, 'Synthetic corrected selection');
  o.removed = reply(await api(tray + '/' + encodeURIComponent(o.stale.id), { key: person.key, method: 'DELETE' }));
  o.trayBefore = await pendingOf(person.reader);
  o.linksBefore = await linkedOf(person.reader, conversation);
  step('stale: claim the live and the removed id');
  const rejected = await claim(person.key, conversation, [o.live.id, o.stale.id]);
  o.rejected = { http: rejected.http, code: rejected.code };
  o.trayAfter = await pendingOf(person.reader);
  o.linksAfter = await linkedOf(person.reader, conversation);
  step('stale: fresh Cockpit session on the conversation');
  const page = await cockpit(person.reader, 'stale');
  const first = await cockpitRead(page, attachmentsPath(conversation), () => page.goto(base + '/cockpit/chat/' + conversation));
  o.cockpitAfterRejection = { http: first?.http ?? null, attachments: (first?.body?.attachments ?? []).map(file => file.id).sort(), chips: await settledChips(page, 1) };
  await shot(page, ids[2] + '-refused');
  step('stale: claim the live id alone');
  o.corrected = await claim(person.key, conversation, [o.live.id]);
  o.correctedLinks = await linkedOf(person.reader, conversation);
  o.correctedPending = await pendingOf(person.reader);
  step('stale: reload the Cockpit');
  const second = await cockpitRead(page, attachmentsPath(conversation), () => page.reload());
  o.cockpitAfterCorrection = { http: second?.http ?? null, attachments: (second?.body?.attachments ?? []).map(file => file.id).sort(), chips: await settledChips(page, 0) };
  await shot(page, ids[2]);
  await closeContext(page);
  save(ids[2] + '.observation.json', o);
  return judgeStaleSelection(o);
}

// Journey 4: one byte above 5 MiB is refused without a partial effect; exactly 5 MiB is accepted unchanged.
async function oversizedJourney() {
  const o = {};
  step('oversized: member');
  const person = await member('qa14510-size-member');
  step('oversized: one file waits');
  o.existing = await stageAs(person.key, 'keep-existing-handoff');
  o.before = { pending: await pendingOf(person.reader), files: await filesOf(person.reader) };
  step('oversized: one byte above the limit');
  const tooLarge = Buffer.alloc(composerLimitBytes + 1, 'y');
  const refused = await api(tray, { key: person.key, method: 'POST', body: upload('dispatch-too-large.txt', tooLarge) });
  o.refused = { ...reply(refused), bytes: tooLarge.length };
  o.afterRefusal = { pending: await pendingOf(person.reader), files: await filesOf(person.reader) };
  step('oversized: exactly at the limit');
  await delay(30);
  const atLimit = Buffer.alloc(composerLimitBytes, 'x');
  o.expectedSha256 = sha256(atLimit);
  o.accepted = staged(await api(tray, { key: person.key, method: 'POST', body: upload('dispatch-5-mib.txt', atLimit) }), 'dispatch-5-mib.txt');
  if (o.accepted.http === 201) {
    o.download = await download(person.reader, o.accepted.file);
    step('oversized: reopen the tray in a fresh session');
    const page = await cockpit(person.reader, 'oversized');
    await page.goto(base + '/cockpit/chat');
    o.cockpit = { chips: await settledChips(page, 2) };
    await shot(page, ids[3]);
    await closeContext(page);
  }
  save(ids[3] + '.observation.json', o);
  return judgeOversized(o);
}

const journeys = [focusJourney, privateHandoffJourney, staleSelectionJourney, oversizedJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14510-owner@example.test', tenant_name: 'Synthetic QA14510 composer workspace', llm_provider: 'mock', llm_api_key: 'mock',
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
