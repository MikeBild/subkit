// QA-14516: runs the selected cockpit journeys on one server-mode Engine (built-in mock LLM) from the release
// pin and writes attempt.json (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every
// effect is read back through a channel other than the one that caused it: HTTP with a second credential of
// the same member, the owner's credential, and a fresh Cockpit session in Chromium.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '../../exploratory/mcp-member-task/client.mjs';
import {
  ids, expected, isFinalRunCard, judgeDraftBeforeFinalRun, judgeDeclineThenAllow,
} from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
// Executions the journeys observed over HTTP; the Engine-log check expects exactly these in the log.
const claimedExecutions = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };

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
const itemsOf = data => (Array.isArray(data) ? data : data?.items ?? data?.workflows ?? []);

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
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

// ---- Journey 1 -----------------------------------------------------------------------------------------
const workflowIds = async key => itemsOf((await api('/v1/workflows', { key, expect: 200 })).data).map(row => row.id).sort();
const cardsOf = async (key, id) => (await api('/v1/conversations/' + id + '/cards', { key, expect: 200 })).data.cards
  .map(({ id: card, kind, state, tool_name, tool_call_id, question, payload }) => ({ id: card, kind, state, tool_name, tool_call_id, question, payload }));
/** The conversation's pending decision as the Engine summarizes it for a resumed chat. */
const pendingOf = detail => {
  const pending = detail?.resume_summary?.pending_approval ?? null;
  return pending && { id: pending.id ?? null, tool_name: pending.tool_name ?? null, tool_call_id: pending.tool_call_id ?? null,
    intent_kind: pending.prompt?.intent_kind ?? null, kind: pending.prompt?.kind ?? null, raw: pending };
};
/** The workflow as the reader key sees it: its lifecycle and which version is current (live) or a draft. */
async function workflowOf(key, id) {
  const data = (await api('/v1/workflows/' + id, { key, expect: 200 })).data;
  const workflow = data?.workflow ?? data;
  return { id: workflow.id, name: workflow.name ?? null, lifecycle: workflow.lifecycle ?? null,
    currentVersion: workflow.current_version_id ?? null, draftVersion: workflow.draft_version_id ?? null };
}
/** Every execution the key can see, in the fields the verdict needs. */
const executionsOf = async (key, query = '') => itemsOf((await api('/v1/executions' + query, { key, expect: 200 })).data)
  .map(({ id, workflow_id, status, hold_writes, source_kind }) => ({ id, workflow_id, status, hold_writes, source_kind }));

// Journey 1: the chat saves the draft as an inactive version on its own; the final-run card is the one open decision.
async function draftJourney() {
  const o = { clicks: 0, timeline: [] };
  step('draft: member');
  const person = await member('qa14516-draft-member');
  // Given: the ask-before-writing setting is off. A new member follows the workspace's recommendation (on), so
  // the member turns it off the way the Cockpit's Rules page does, and the reader key reads it back.
  await api('/v1/identity/me/setup', { key: person.key, method: 'PUT', expect: 200, body: { ask_before_writing: false } });
  o.askBeforeWriting = (await api('/v1/identity/me/setup', { key: person.reader, expect: 200 })).data?.ask_before_writing ?? null;
  const baseline = await workflowIds(person.reader);
  step('draft: ask the chat in the Cockpit');
  const page = await cockpit(person.key, 'draft');
  await page.goto(base + '/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill('Create a sample workflow to list users for an offline demonstration.');
  const sent = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === '/v1/conversations', { timeout: 30000 }).catch(() => null);
  await page.getByTestId('chat-composer-submit').click();
  const response = await sent;
  o.sent = { http: response?.status() ?? null };
  await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}$/, { timeout: 30000 });
  const conversation = new URL(page.url()).pathname.split('/').at(-1);
  o.conversation = conversation;
  step('draft: wait for the final-run card without a click');
  const end = Date.now() + 90000;
  do {
    const added = (await workflowIds(person.reader)).filter(id => !baseline.includes(id));
    const rows = [];
    for (const id of added) rows.push(await workflowOf(person.reader, id));
    const cards = await cardsOf(person.reader, conversation);
    const executions = [];
    for (const id of added) executions.push(...await executionsOf(person.reader, '?workflow_id=' + id));
    const detail = (await api('/v1/conversations/' + conversation, { key: person.reader, expect: 200 })).data;
    const pending = pendingOf(detail);
    o.timeline.push({ at: new Date().toISOString(), status: detail?.conversation?.status ?? null, added: rows.map(({ id, lifecycle }) => ({ id, lifecycle })), cards, pending, executions: executions.length });
    o.finalCard = cards.some(card => isFinalRunCard(card, pending));
    if (o.finalCard) break;
    await delay(750);
  } while (Date.now() < end);
  step('draft: independent read-back');
  // A moment for anything the card would start on its own.
  await page.locator('[data-testid$="-approval-run-now"]').filter({ visible: true }).first().waitFor({ timeout: 20000 }).catch(() => {});
  await delay(1500);
  o.addedIds = (await workflowIds(person.reader)).filter(id => !baseline.includes(id));
  o.workflow = o.addedIds.length ? await workflowOf(person.reader, o.addedIds[0]) : null;
  o.executions = [];
  for (const id of o.addedIds) o.executions.push(...await executionsOf(person.reader, '?workflow_id=' + id));
  // The owner sees every execution of the workspace; the trial run of a step holds its writes back.
  o.workspaceExecutions = await executionsOf(owner.api_key);
  claimedExecutions.push(...o.workspaceExecutions.map(row => row.id));
  o.cards = await cardsOf(person.reader, conversation);
  o.pending = pendingOf((await api('/v1/conversations/' + conversation, { key: person.reader, expect: 200 })).data);
  o.cockpit = {
    openCards: await page.locator('[data-testid^="chat-"][data-testid$="-approval"]').filter({ visible: true }).count(),
    runNow: await page.locator('[data-testid$="-approval-run-now"]').filter({ visible: true }).count(),
  };
  await shot(page, ids[0]);
  await closeContext(page);
  if (o.workflow?.name) {
    const fresh = await cockpit(person.reader, 'draft-fresh');
    await fresh.goto(base + '/cockpit/workflows');
    o.cockpit.listed = await fresh.getByText(o.workflow.name, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    await shot(fresh, ids[0] + '-workflows');
    await closeContext(fresh);
  }
  save(ids[0] + '.observation.json', o);
  return judgeDraftBeforeFinalRun(o);
}

// ---- Journey 4 -----------------------------------------------------------------------------------------
// Journey 4: Decline on the approval page stores nothing; a fresh request with Allow once stores one task, no run.
async function declineThenAllowJourney() {
  const o = { base };
  step('task approval: member');
  const person = await member('qa14516-task-member');
  const authoring = await issueKey(person.id, 'qa14516 assistant authoring session', ['*', 'mcp:authoring']);
  step('task approval: connect the assistant over MCP');
  const client = new Client(base, 'qa14516 assistant', authoring, { push: entry => http.push({ method: 'POST', path: '/mcp', status: entry.http }) }, randomUUID);
  await client.initialize();
  await client.refresh();
  const name = 'Synthetic evening stock review';
  const goal = 'Calculate the synthetic stock tally.';
  const done = 'Show the sum of three synthetic stock entries.';
  const args = { name, goal, done_when: done, plan: { title: name, goal, cancelled: false, completion_step_id: null,
    steps: [{ id: 'tally', label: 'Calculate tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null, criterion: { kind: 'assessment', description: done, result: null } }] } };
  const tasks = async () => itemsOf((await api('/v1/tasks', { key: person.reader, expect: 200 })).data).filter(item => item.name === name).map(item => item.id);
  const ownerTasks = async () => itemsOf((await api('/v1/tasks?owner_id=' + person.id, { key: owner.api_key, expect: 200 })).data).filter(item => item.name === name).map(item => item.id);
  // The approval link carries a one-time grant: it is a secret and never written to the evidence.
  const links = new Map();
  const request = reply => {
    if (typeof reply.approval_url === 'string') secrets.push(reply.approval_url, new URL(reply.approval_url, base).searchParams.get('grant'));
    links.set(reply.tool_call_id, reply.approval_url);
    return { status: reply.status ?? null, toolCallId: reply.tool_call_id ?? null,
      approvalOrigin: typeof reply.approval_url === 'string' ? new URL(reply.approval_url, base).origin : null };
  };
  // A tool result is a success unless MCP flags it as an error or it carries ok: false or an error code.
  const outcome = reply => {
    const code = reply.error_code ?? reply.code ?? null;
    return { protocolError: reply.protocol_error === true, ok: reply.protocol_error !== true && reply.ok !== false && !code, code, taskId: reply.data?.task_id ?? reply.task_id ?? null };
  };
  step('task approval: sign in to the Cockpit');
  const page = await cockpit(person.key, 'task-approval');
  async function decide(pending, label, evidence) {
    const link = links.get(pending.toolCallId);
    if (!link) return { http: null, heading: null };
    await page.goto(new URL(link, base).href);
    const button = page.getByRole('button', { name: label, exact: true });
    await button.waitFor();
    const action = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === '/v1/tool-approvals/decide', { timeout: 20000 }).catch(() => null);
    await button.click();
    const res = await action;
    // The page confirms the decision in its heading.
    const confirmation = page.getByRole('heading', { name: /^(Declined|Allowed)/ }).first();
    const shown = await confirmation.waitFor({ timeout: 15000 }).then(() => confirmation.innerText(), () => null);
    await shot(page, evidence);
    return { http: res?.status() ?? null, heading: shown };
  }
  step('task approval: first save_task request');
  const firstReply = await client.call('save_task', args, { includeProtocolStatus: true });
  o.first = request(firstReply);
  o.beforeDecline = await tasks();
  step('task approval: Decline in the browser');
  o.declined = await decide(o.first, 'Decline', ids[1] + '-declined');
  step('task approval: confirm the declined request');
  o.rejected = outcome(await client.call('confirm_tool_call', { tool: 'save_task', confirm_id: o.first.toolCallId }, { includeProtocolStatus: true }));
  o.afterDecline = await tasks();
  o.adminAfterDecline = await ownerTasks();
  step('task approval: fresh save_task request');
  o.second = request(await client.call('save_task', args, { includeProtocolStatus: true }));
  o.beforeAllow = await tasks();
  step('task approval: Allow once in the browser');
  o.allowed = await decide(o.second, 'Allow once', ids[1]);
  step('task approval: confirm the allowed request');
  const confirmed = await client.call('confirm_tool_call', { tool: 'save_task', confirm_id: o.second.toolCallId }, { includeProtocolStatus: true });
  o.confirmed = outcome(confirmed);
  step('task approval: independent read-back');
  o.afterAllow = await tasks();
  o.adminAfterAllow = await ownerTasks();
  if (o.confirmed.taskId) o.runs = itemsOf((await api('/v1/tasks/' + o.confirmed.taskId + '/runs', { key: person.reader, expect: 200 })).data).length;
  await closeContext(page);
  save(ids[1] + '.observation.json', o);
  return judgeDeclineThenAllow(o);
}

const journeys = [draftJourney, declineThenAllowJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14516-owner@example.test', tenant_name: 'Synthetic QA14516 cockpit workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  // Approval links of MCP requests point at the public base URL (mcp-clients.en.md); here that is the Engine itself.
  await api('/v1/settings/server.public_base_url', { key: owner.api_key, method: 'PUT', expect: 200, body: { value: base } });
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
save('browser-calls.json', { calls: browserCalls });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions: [...new Set(claimedExecutions)], attempts, verdict_before_log_check: status });
