// QA-14517: runs the selected Cockpit chat journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every effect is read back
// through a channel other than the one that caused it: a fresh Cockpit session in Chromium and HTTP with a
// second credential of the same member.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { ids, expected, judgeDeleteSelected, judgeOwnThreadSearch } from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const run = randomUUID().slice(0, 8);
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };
const conversations = '/v1/conversations';

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function api(path, { key, method = 'GET', body, expect } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(60000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  http.push({ method, path: path.split('?')[0], status: res.status });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data };
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
const rateLimitedSignIns = [];
async function launch() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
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

// ---- Chat helpers --------------------------------------------------------------------------------------
const textOf = message => (message.parts ?? []).filter(part => part.type === 'text').map(part => part.text).join('');
const transcript = data => (data?.messages ?? []).filter(m => ['user', 'assistant'].includes(m.role)).map(m => ({ id: m.id, role: m.role, text: textOf(m) }));
const threadId = page => new URL(page.url()).pathname.match(/\/cockpit\/chat\/([0-9a-f-]{36})$/)?.[1] ?? null;
/** A conversation as `key` reads it: {http, code, title, status, messages}. */
async function readChat(key, id) {
  const res = await api(conversations + '/' + id, { key });
  return { http: res.status, code: res.data?.code ?? null, title: res.data?.conversation?.title ?? null, status: res.data?.conversation?.status ?? null, messages: transcript(res.data) };
}
/** The ids `key` finds in its conversation list for `query`. */
async function listIds(key, query) {
  return (await api(conversations + '?' + new URLSearchParams(query), { key, expect: 200 })).data.items.map(row => row.id);
}
/** The titles the Cockpit's conversation list shows right now. */
const listTitles = page => page.locator('[data-testid^="conversation-item-"][data-testid$="-title"]').allTextContents().then(rows => rows.map(row => row.trim()));
/** Waits until the conversation list shows `title` (or no longer shows it with `present` false); answers the titles. */
async function settledTitles(page, title, present = true) {
  await page.getByTestId('conversation-list').waitFor();
  const end = Date.now() + 15000;
  let titles = await listTitles(page);
  while (titles.includes(title) !== present && Date.now() < end) {
    await delay(250);
    titles = await listTitles(page);
  }
  return titles;
}
/** Starts a chat in the Cockpit with `prompt`, waits for the bundled mock's answer (reader key) and renames it to
 *  `title` through the chat menu; answers the chat as the reader key reads it ({id, title, messages}). */
async function createChat(page, person, prompt, title) {
  await page.goto(base + '/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}$/, { timeout: 30000 });
  const id = threadId(page);
  let chat;
  for (const end = Date.now() + 45000; Date.now() < end; await delay(400)) {
    chat = await readChat(person.reader, id);
    if (chat.http === 200 && chat.status !== 'running' && chat.messages.some(m => m.role === 'assistant' && m.text)) break;
  }
  fail(chat?.messages.some(m => m.role === 'assistant' && m.text), 'the chat ' + JSON.stringify(prompt) + ' got no answer from the bundled mock');
  fail(chat.messages.some(m => m.role === 'user' && m.text === prompt), 'the chat does not hold the prompt ' + JSON.stringify(prompt));
  await page.getByTestId('chat-menu').click();
  await page.getByTestId('chat-rename').click();
  const dialog = page.getByTestId('conversation-rename-dialog');
  await dialog.getByTestId('conversation-rename-title').fill(title);
  const renamed = page.waitForResponse(res => res.request().method() === 'PATCH' && new URL(res.url()).pathname === conversations + '/' + id);
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  fail((await renamed).ok(), 'renaming the chat to ' + JSON.stringify(title) + ' failed');
  await dialog.waitFor({ state: 'hidden' });
  const saved = await readChat(person.reader, id);
  return { id, title: saved.title, messages: saved.messages };
}
/** Waits for the Cockpit's own GET of `path` (and `match` on its URL) while `action` runs; answers {http, body, url} or null. */
async function cockpitRead(page, path, action, match = () => true, timeout = 15000) {
  const response = page.waitForResponse(res => res.request().method() === 'GET' && new URL(res.url()).pathname === path && match(new URL(res.url())), { timeout }).catch(() => null);
  await action();
  const res = await response;
  if (!res) return null;
  return { http: res.status(), body: await res.json().catch(() => null), url: res.url() };
}
const visible = (page, value) => page.getByText(value, { exact: true }).first().isVisible().catch(() => false);
/** Waits up to `ms` for `value` to show on the page. */
const shows = (page, value, ms = 10000) => page.getByText(value, { exact: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);

// Journey 1: deleting the selected chat in the Cockpit removes exactly it and keeps its similarly named sibling.
async function deleteSelectedJourney() {
  const o = {};
  step('delete: member');
  const person = await member('qa14517-delete-member');
  step('delete: create two similarly named chats');
  const page = await cockpit(person.key, 'delete');
  const prompts = { target: 'Please acknowledge dispatch draft marker DRAFT-' + run, sibling: 'Please acknowledge dispatch final marker FINAL-' + run };
  o.target = await createChat(page, person, prompts.target, 'Dispatch handoff ' + run + ' draft');
  o.sibling = await createChat(page, person, prompts.sibling, 'Dispatch handoff ' + run + ' final');
  step('delete: open the draft chat');
  await page.goto(base + '/cockpit/chat/' + o.target.id);
  fail(await shows(page, prompts.target), 'the draft chat does not show its message');
  o.cockpitBefore = await settledTitles(page, o.sibling.title);
  step('delete: choose Delete and confirm');
  await page.getByTestId('chat-menu').click();
  await page.getByTestId('chat-delete').click();
  const dialog = page.getByTestId('conversation-delete-dialog');
  await dialog.waitFor();
  o.dialog = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
  await shot(page, ids[0] + '-confirmation');
  const deleted = page.waitForResponse(res => res.request().method() === 'DELETE' && new URL(res.url()).pathname.startsWith(conversations + '/'), { timeout: 15000 }).catch(() => null);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  const res = await deleted;
  o.deleted = res && { http: res.status(), id: decodeURIComponent(new URL(res.url()).pathname.slice(conversations.length + 1)) };
  await dialog.waitFor({ state: 'hidden' }).catch(() => {});
  o.cockpitAfter = await settledTitles(page, o.target.title, false);
  await shot(page, ids[0]);
  await closeContext(page);
  step('delete: independent read-back');
  const direct = await readChat(person.reader, o.target.id);
  o.direct = { http: direct.http, code: direct.code };
  o.listed = await listIds(person.reader, { owner: 'me' });
  o.siblingAfter = await readChat(person.reader, o.sibling.id);
  step('delete: fresh Cockpit session');
  const fresh = await cockpit(person.reader, 'delete-fresh');
  await fresh.goto(base + '/cockpit/chat');
  const titles = await settledTitles(fresh, o.sibling.title);
  const read = await cockpitRead(fresh, conversations + '/' + o.target.id, () => fresh.goto(base + '/cockpit/chat/' + o.target.id));
  const targetShown = await shows(fresh, prompts.target, 4000);
  await shot(fresh, ids[0] + '-fresh-deleted');
  await fresh.goto(base + '/cockpit/chat/' + o.sibling.id);
  const siblingShown = await shows(fresh, prompts.sibling);
  await shot(fresh, ids[0] + '-fresh-sibling');
  o.fresh = { titles, target: { read: read && { http: read.http, code: read.body?.code ?? null }, shown: targetShown }, sibling: { shown: siblingShown } };
  await closeContext(fresh);
  save(ids[0] + '.observation.json', o);
  return judgeDeleteSelected(o);
}

// Journey 2: two members with the identical title each find exactly their own thread.
async function ownThreadSearchJourney() {
  const title = 'Shared dispatch label ' + run;
  const o = { title, members: [] };
  step('search: members');
  const people = [await member('qa14517-search-alice'), await member('qa14517-search-bob')];
  const aliases = ['alice', 'bob'];
  const prompts = aliases.map(alias => 'Please acknowledge ' + alias + ' marker ' + alias.toUpperCase() + '-' + run);
  const threads = [];
  for (const [index, person] of people.entries()) {
    step('search: ' + aliases[index] + ' creates the thread with the shared title');
    const page = await cockpit(person.key, 'search-' + aliases[index]);
    threads.push(await createChat(page, person, prompts[index], title));
    // A similarly titled second thread of the same member: the search must pick the exact title.
    await api(conversations, { key: person.key, method: 'POST', expect: 201, body: { title: 'Shared dispatch notes ' + run } });
    await closeContext(page);
  }
  for (const [index, person] of people.entries()) {
    const alias = aliases[index], own = threads[index], peerIndex = 1 - index;
    step('search: ' + alias + ' searches in a fresh Cockpit session');
    const page = await cockpit(person.key, 'search-' + alias + '-fresh');
    // The new-chat view keeps the list but opens no thread, so the thread shown afterwards is the one the result opened.
    await page.goto(base + '/cockpit/chat/new');
    await page.getByTestId('conversation-list').waitFor();
    const search = await cockpitRead(page, conversations, () => page.getByTestId('conversation-search').fill(title), url => url.searchParams.get('q') === title);
    await settledTitles(page, title);
    await page.waitForLoadState('networkidle').catch(() => {});
    const shown = await listTitles(page);
    await shot(page, ids[1] + '-' + alias + '-search');
    step('search: ' + alias + ' reopens the result');
    const match = page.locator('[data-testid^="conversation-item-"][data-testid$="-title"]').filter({ hasText: new RegExp('^\\s*' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$') });
    let opened = null, ownShown = false, peerShown = false;
    if (await match.count() >= 1) {
      await match.first().click();
      await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}$/).catch(() => {});
      opened = threadId(page);
      ownShown = await shows(page, prompts[index]);
      peerShown = await visible(page, prompts[peerIndex]);
    }
    await shot(page, ids[1] + '-' + alias + '-reopened');
    await closeContext(page);
    step('search: ' + alias + ' independent read-back');
    const peer = await readChat(person.reader, threads[peerIndex].id);
    o.members.push({
      alias, own, peer: threads[peerIndex].id,
      cockpit: { search: search && { http: search.http, q: new URL(search.url).searchParams.get('q'), ids: (search.body?.items ?? []).map(row => row.id) }, titles: shown, opened, ownShown, peerShown },
      http: {
        mine: await listIds(person.reader, { owner: 'me', q: title }),
        all: await listIds(person.reader, { q: title }),
        reopened: await readChat(person.reader, own.id),
        peer: { http: peer.http, code: peer.code },
      },
    });
  }
  save(ids[1] + '.observation.json', o);
  return judgeOwnThreadSearch(o);
}

const journeys = [deleteSelectedJourney, ownThreadSearchJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14517-owner@example.test', tenant_name: 'Synthetic QA14517 chat workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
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
    attempts.push({ id, ...row, evidence: [id + '.observation.json', id + (index === 0 ? '' : '-alice-search') + '.png'] });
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
