// QA-14516 part 2: runs the selected web-watcher journeys on one server-mode Engine from the release pin and
// writes attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Each journey gives
// the workspace an AI connection to a synthetic offline provider that offers web search (OpenAI for Tesla,
// Anthropic for Hymer; provider.mjs, scripted by author.mjs) and a Gmail connector on a synthetic mailbox
// (mailbox.mjs). The member asks the Cockpit chat, answers at most two follow-up turns and confirms the
// final-run card. Every effect is read back through another channel: HTTP with a second credential of the
// member, the owner's credential, and the synthetic mailbox for the mail.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { SOLUTION } from './author.mjs';
import { startMailbox } from './mailbox.mjs';
import { startProvider } from './provider.mjs';
import { ids, expected, prompts, followUp, RECIPIENT, MAX_TURNS, listings, qualifying, judgeTesla, judgeHymer } from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
const claimedExecutions = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function api(path, { key, method = 'GET', body, expect, environment } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(60000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(environment ? { 'x-subkit-environment': environment } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  http.push({ method, path: path.split('?')[0], status: res.status });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? '') + ' ' + String(data?.message ?? '').slice(0, 200));
  return { status: res.status, data };
}
const itemsOf = data => (Array.isArray(data) ? data : data?.items ?? data?.workflows ?? data?.messages ?? []);

let browser, stage = '';
const step = name => { stage = name; };
async function launch() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : { channel: 'chromium' }), args: ['--no-proxy-server'] });
  return browser;
}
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
    throw new Error('Cockpit sign-in at ' + new URL(page.url()).pathname + ' failed: ' + String(error.message).split('\n')[0]);
  }
  const skip = page.getByTestId('setup-skip').filter({ visible: true });
  if (await skip.first().waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.first().click();
    await skip.first().waitFor({ state: 'hidden' });
  }
  return page;
}
const shot = (page, name) => page.screenshot({ path: out + '/' + name + '.png' }).catch(() => {});

let owner, solution;
async function issueKey(ownerId, name, scopes) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, ...(scopes ? { scopes } : {}), expires_at: new Date(Date.now() + 3600000).toISOString(),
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

const MODELS = { openai: 'gpt-4.1-mini', anthropic: 'claude-sonnet-4-6' };
/** The given: one AI connection of the journey's kind, the workspace's chat model, and the member's Gmail
 *  connector at the real Gmail address, which leads to the synthetic mailbox here. Returns what the journey cleans up afterwards. */
async function given(person, wire, record, mail, cleanup) {
  const provider = await startProvider({ wire, listings: listings[wire === 'openai' ? ids[0] : ids[1]], solution, record, port: Number(env.QA_GMAIL_PROVIDER_PORT) });
  cleanup.push(() => provider.close());
  secrets.push(provider.key);
  const mailbox = await startMailbox(mail, { port: Number(env.QA_GMAIL_MAILBOX_PORT),
    tls: { cert: readFileSync(env.QA_GMAIL_TLS_CERT), key: readFileSync(env.QA_GMAIL_TLS_KEY) } });
  cleanup.push(() => mailbox.close());
  secrets.push(mailbox.token);
  const connection = (await api('/v1/settings/ai/connections', { key: owner.api_key, method: 'POST', expect: 201, body: {
    name: wire, kind: wire, base_url: provider.url, api_key: provider.key,
  } })).data;
  // The next journey starts without this connection, as on a fresh SubKit.
  cleanup.push(() => api('/v1/settings/ai/connections/' + connection.id, { key: owner.api_key, method: 'DELETE' }));
  await api('/v1/settings/ai/roles/chat', { key: owner.api_key, method: 'PUT', expect: 200, body: { targets: [{ connection_id: connection.id, model: MODELS[wire] }] } });
  // The workspace's Gmail connector: saving its credential needs vault:write, which the owner holds.
  const gmail = (await api('/v1/connectors', { key: owner.api_key, method: 'POST', expect: 201, body: {
    name: 'Gmail', slug: 'gmail-' + wire, environment: 'prod', driver: 'http', auth_type: 'bearer',
    base_url: mailbox.origin + '/gmail/v1', template_slug: 'google-gmail', template_source: 'builtin',
  } })).data;
  cleanup.push(() => api('/v1/connectors/' + gmail.id, { key: owner.api_key, method: 'DELETE' }));
  await api('/v1/connectors/' + gmail.id + '/credentials', { key: owner.api_key, method: 'POST', expect: 201, body: { mode: 'bearer', token: mailbox.token } });
  return { connection: { id: connection.id, name: connection.name, kind: connection.kind }, mailbox, gmailId: gmail.id };
}

const cardsOf = async (key, id) => (await api('/v1/conversations/' + id + '/cards', { key, expect: 200 })).data.cards ?? [];
const statusOf = async (key, id) => (await api('/v1/conversations/' + id, { key, expect: 200 })).data;
const messagesOf = async (key, id) => (await statusOf(key, id))?.messages ?? [];
const contentText = content => typeof content === 'string' ? content : Array.isArray(content)
  ? content.map(contentText).join('') : content && typeof content === 'object' ? String(content.text ?? contentText(content.content ?? content.parts ?? '')) : '';
const workflowIds = async key => itemsOf((await api('/v1/workflows', { key, expect: 200 })).data).map(row => row.id).sort();
/** The workflow as the reader key sees it, with the definition of its live (or else draft) version. */
async function workflowOf(key, id) {
  const data = (await api('/v1/workflows/' + id, { key, expect: 200 })).data;
  const workflow = data?.workflow ?? data;
  const definition = data?.definition ?? workflow?.definition ?? data?.current_version?.definition ?? data?.version?.definition ?? null;
  return { id: workflow.id, name: workflow.name ?? null, lifecycle: workflow.lifecycle ?? null, currentVersion: workflow.current_version_id ?? null,
    draftVersion: workflow.draft_version_id ?? null, trigger: definition?.trigger ?? workflow.trigger ?? null, definition, raw: data };
}
const executionsOf = async (key, workflowId) => itemsOf((await api('/v1/executions?workflow_id=' + workflowId, { key, expect: 200 })).data)
  .map(({ id, status, hold_writes, source_kind, created_at }) => ({ id, status, hold_writes, source_kind, created_at }));
const TERMINAL = ['succeeded', 'failed', 'timed_out', 'cancelled', 'canceled', 'rejected'];
/** Waits for a terminal execution of the workflow that is not one of `known`. */
async function nextRun(key, workflowId, known, timeout = 60000) {
  const end = Date.now() + timeout;
  let rows = [];
  do {
    rows = (await executionsOf(key, workflowId)).filter(row => !known.includes(row.id) && row.hold_writes !== true);
    if (rows.some(row => TERMINAL.includes(row.status))) return rows.find(row => TERMINAL.includes(row.status));
    await delay(1000);
  } while (Date.now() < end);
  return rows[0] ?? null;
}

/** The chat part shared by both journeys: ask, answer at most two follow-ups, confirm the final-run card. */
async function chat(person, id, o) {
  const page = await cockpit(person.key, id);
  await page.goto(base + '/cockpit/chat/new');
  o.turns = 0; o.sent = []; o.timeline = [];
  let conversation = null;
  const send = async message => {
    await page.getByTestId('chat-composer-input').fill(message);
    const posted = page.waitForResponse(res => res.request().method() === 'POST' && /^\/v1\/conversations(?:\/|$)/.test(new URL(res.url()).pathname), { timeout: 30000 }).catch(() => null);
    await page.getByTestId('chat-composer-submit').click();
    o.sent.push({ http: (await posted)?.status() ?? null });
    o.turns += 1;
    if (!conversation) {
      await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}$/, { timeout: 30000 });
      conversation = new URL(page.url()).pathname.split('/').at(-1);
      o.conversation = conversation;
    }
  };
  step(id + ': ask the chat');
  await send(prompts[id]);
  while (true) {
    step(id + ': wait for turn ' + o.turns);
    const end = Date.now() + 120000;
    let card = null, idle = 0;
    do {
      await delay(1000);
      const detail = await statusOf(person.reader, conversation);
      const cards = await cardsOf(person.reader, conversation);
      const status = detail?.conversation?.status ?? detail?.status ?? null;
      const pending = detail?.resume_summary?.pending_approval ?? null;
      o.timeline.push({ at: new Date().toISOString(), turn: o.turns, status, cards: cards.map(({ id: cardId, kind, state, tool_name }) => ({ id: cardId, kind, state, tool_name })), pending: pending?.prompt?.intent_kind ?? null });
      card = cards.find(row => row.state === 'open') ?? null;
      if (card) break;
      idle = status === 'working' || status === 'running' ? 0 : idle + 1;
    } while (Date.now() < end && idle < 3);
    if (card && card.tool_name !== 'ask_user_confirm' && o.turns < MAX_TURNS) {
      // A question card: the person answers it with the recipient, one more user turn. A text question is
      // answered in the composer ("Type your answer"), a form in its fields.
      step(id + ': answer question card ' + o.turns);
      const field = page.locator('[data-testid^="chat-"][data-testid$="-field-0"]').filter({ visible: true }).first();
      await shot(page, id + '-question-' + o.turns);
      if (await field.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
        await field.fill(RECIPIENT);
        const answered = page.waitForResponse(res => res.request().method() === 'POST' && /^\/v1\/conversations\//.test(new URL(res.url()).pathname), { timeout: 30000 }).catch(() => null);
        await page.locator('[data-testid^="chat-"][data-testid$="-submit"]').filter({ visible: true }).first().click();
        o.sent.push({ http: (await answered)?.status() ?? null, card: card.tool_name });
        o.turns += 1;
      } else await send(RECIPIENT);
      continue;
    }
    if (card?.tool_name === 'ask_user_confirm') {
      step(id + ': confirm the final-run card');
      const run = page.locator('[data-testid$="-approval-run-now"]').filter({ visible: true }).first();
      await run.waitFor({ timeout: 20000 });
      await shot(page, id + '-final-run-card');
      // A card whose main action stays disabled cannot be confirmed: the verdict names what the card shows.
      const enabled = await run.isEnabled().then(async ready => ready || await page.waitForFunction(element => !element.disabled, await run.elementHandle(), { timeout: 20000 }).then(() => true, () => false));
      if (!enabled) {
        const text = (await page.locator('[data-testid$="-approval"]').filter({ visible: true }).first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400);
        o.confirmed = { http: null, disabled: true, text, card: { kind: card.kind, tool_name: card.tool_name } };
        break;
      }
      const acted = page.waitForResponse(res => res.request().method() === 'POST' && /\/v1\/(?:conversations|tool-approvals|workflows)\//.test(new URL(res.url()).pathname), { timeout: 30000 }).catch(() => null);
      await run.click();
      const response = await acted;
      o.confirmed = { http: response?.status() ?? null, path: response ? new URL(response.url()).pathname.replace(/[0-9a-f-]{36}/g, '<id>') : null, card: { kind: card.kind, tool_name: card.tool_name } };
      break;
    }
    const messages = await messagesOf(person.reader, conversation);
    o.lastReply = contentText(messages.filter(row => row.role === 'assistant').at(-1) ?? '').slice(0, 400);
    o.lastMessage = JSON.stringify(messages.at(-1) ?? null).slice(0, 600);
    if (card || o.turns >= MAX_TURNS || !/\?\s*$/.test(o.lastReply)) break;
    step(id + ': answer follow-up ' + o.turns);
    await send(followUp);
  }
  // A moment for the Engine to finish what the confirmation starts.
  await delay(3000);
  const messages = await messagesOf(person.reader, conversation);
  const cards = await cardsOf(person.reader, conversation);
  o.questions = [
    ...messages.filter(row => row.role === 'assistant').map(row => contentText(row)).filter(line => /\?/.test(line)),
    ...cards.filter(row => !(o.confirmed && row.kind === o.confirmed.card.kind && row.tool_name === o.confirmed.card.tool_name))
      .map(row => [row.question, JSON.stringify(row.payload?.fields ?? row.payload?.form ?? '')].filter(Boolean).join(' ')),
  ];
  o.cards = cards.map(({ id: cardId, kind, state, tool_name, question }) => ({ id: cardId, kind, state, tool_name, question }));
  await shot(page, id);
  return page;
}

async function watcherJourney(index) {
  const id = ids[index];
  const wire = index === 0 ? 'openai' : 'anthropic';
  const o = { model: [], mailbox: [] };
  step(id + ': member');
  const person = await member('qa14516-watcher-' + wire);
  step(id + ': AI connection and Gmail connector');
  const cleanup = [];
  try {
    const setup = await given(person, wire, entry => o.model.push({ at: new Date().toISOString(), ...entry }), entry => o.mailbox.push(entry), cleanup);
    o.connection = setup.connection;
    o.gmailId = setup.gmailId;
    const baseline = await workflowIds(person.reader);
    const page = await chat(person, id, o);
    step(id + ': independent read-back');
    const end = Date.now() + 30000;
    let added = [];
    do {
      added = (await workflowIds(person.reader)).filter(row => !baseline.includes(row));
      if (added.length) {
        o.workflow = await workflowOf(person.reader, added[0]);
        if (o.workflow.lifecycle === 'active' || !o.confirmed) break;
      }
      await delay(1000);
    } while (Date.now() < end);
    o.addedIds = added;
    if (o.workflow) {
      const known = [];
      o.firstRun = await nextRun(person.reader, o.workflow.id, known, 30000);
      if (index === 1) {
        if (!o.firstRun && o.workflow.lifecycle === 'active') {
          // The card turned the schedule on without a run: the first run is started like the second one.
          step(id + ': first run');
          o.firstRunStarted = await startRun(person, o.workflow.id);
          o.firstRun = await nextRun(person.reader, o.workflow.id, known);
        }
        o.firstMail = setup.mailbox.sent.slice();
        if (o.firstRun) {
          known.push(o.firstRun.id);
          step(id + ': second run with the same listings');
          o.secondRunStarted = await startRun(person, o.workflow.id);
          o.secondRun = await nextRun(person.reader, o.workflow.id, known);
          o.secondMail = setup.mailbox.sent.slice(o.firstMail.length);
        }
        o.qualifying = qualifying(id);
      }
      o.mail = setup.mailbox.sent.slice();
    }
    await page.context().close().catch(() => {});
    o.workspaceExecutions = itemsOf((await api('/v1/executions', { key: owner.api_key, expect: 200 })).data).map(({ id: executionId, workflow_id, status, hold_writes }) => ({ id: executionId, workflow_id, status, hold_writes }));
    claimedExecutions.push(...o.workspaceExecutions.map(row => row.id));
  } finally {
    for (const close of cleanup.reverse()) await close().catch(() => {});
    if (o.workflow) delete o.workflow.raw;
    save(id + '.observation.json', o);
  }
  return index === 0 ? judgeTesla(o) : judgeHymer(o);
}

/** Starts a run of the saved workflow under its standing execution authority, as the member. The final-run card
 *  grants that authority for production; without the header an API run starts in the test environment. */
async function startRun(person, workflowId) {
  const authorities = itemsOf((await api('/v1/workflows/' + workflowId + '/execution-authorities', { key: person.key, expect: 200 })).data);
  const authority = authorities.find(row => !row.revoked_at && (row.status ?? 'active') === 'active') ?? authorities[0];
  const res = await api('/v1/executions', { key: person.key, method: 'POST', environment: authority?.execution_environment ?? 'prod', body: {
    source: 'saved', workflow_id: workflowId, input: {}, ...(authority ? { execution_authority_id: authority.id } : {}), idempotency_key: randomUUID(),
  } });
  return { http: res.status, code: res.data?.code ?? null, execution: res.data?.execution_id ?? null };
}

try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14516-watcher-owner@example.test', tenant_name: 'Synthetic QA14516 web watcher workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  await api('/v1/settings/server.public_base_url', { key: owner.api_key, method: 'PUT', expect: 200, body: { value: base } });
  // The synthetic provider and mailbox listen on loopback.
  await api('/v1/settings/egress.mode', { key: owner.api_key, method: 'PUT', expect: 200, body: { value: 'permissive' } });
  // The solution SubKit's guidance names, as SubKit publishes it.
  const pack = (await api('/v1/recipe-packs/solutions', { key: owner.api_key, expect: 200 })).data;
  const recipe = (pack?.recipes ?? []).find(row => row.recipe_slug === SOLUTION || row.slug === SOLUTION);
  fail(recipe?.workflow, 'the solution ' + SOLUTION + ' is not published at /v1/recipe-packs/solutions');
  solution = { workflow: recipe.workflow, required_connectors: recipe.required_connectors ?? (recipe.connectors ?? []).map(row => ({ placeholder: row.placeholder, template: row.template })) };
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    step('');
    let row;
    try { row = await watcherJourney(index); }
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
save('browser-calls.json', { calls: browserCalls });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions: [...new Set(claimedExecutions)], attempts, verdict_before_log_check: status });
