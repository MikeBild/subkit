// QA-14476 journeys 1 and 2, black-box: the Engine of the release pin runs from the subject's assets
// (qa/lib/launcher.sh), the real SubKit Desktop runner bundle from the subject's assets runs in
// runner-host.mjs as a desktop device of the person, and a scripted OpenAI-compatible endpoint
// (model.mjs) stands in for the model. Effects are read back through channels independent of the
// chat answer: the model request's tool palette and text, device_runners over SQL, the runner's own
// states, and for the payment the person's payment list, vault_payments, the pending confirmation,
// device_commands and the log of the fake browser tool the runner drives (fake-agent-browser.mjs).
//
//   bun qa/desktop-chat-blackbox/journey.mjs <runner bundle>
// Needs QA_BASE, QA_LOCAL_LAUNCH, QA_RESULTS, QA_DATABASE_URL (qa/lib/launcher.sh).
import { SQL } from 'bun';
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createJourney } from '../lib/product-journey.mjs';
import {
  blocked, CARD, CHECKOUT, CONTROL_PROMPT, IDS, judge, OFFLINE, offlineChecks, PAY_PROMPT, PAYMENT, paymentChecks,
  paymentScript, paymentTurn, PROMPT, receipt, SHOP_ORIGIN, turnRequest,
} from './cases.mjs';
import {
  BROWSER_IDS, browserScript, browserTurn, EXAMPLE_PAGE, PRIVATE, PRIVATE_PROMPT, privateChecks, PUBLIC,
  PUBLIC_PROMPT, publicChecks,
} from './browser-cases.mjs';
import { MODEL, startModel } from './model.mjs';

const env = process.env;
const runnerBundle = process.argv[2];
const ALL = [...BROWSER_IDS, ...IDS];
const selected = (env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ALL).filter(id => ALL.includes(id));
const save = (name, value) => writeFileSync(join(env.QA_RESULTS, name), JSON.stringify(value, null, 2) + '\n');
const tree = join(env.QA_RUNTIME, 'desktop');
const modelRecord = join(env.QA_RESULTS, 'model-requests.jsonl');
const sql = new SQL({ url: env.QA_DATABASE_URL, max: 1, prepare: false });
const journey = createJourney('desktop-chat-blackbox');
const BROWSER_VERSION = '0.45.0';

/** The runner of one desktop device, hosted like the Desktop app's utility process. */
function startRunner(config, privateKey, mac = false) {
  const states = [];
  const messages = [];
  const child = spawn('node', [join(import.meta.dir, 'runner-host.mjs')],
    { stdio: ['pipe', 'pipe', 'inherit'], env: { PATH: env.PATH, TMPDIR: join(tree, 'tmp'), LANG: 'en_US.UTF-8' } });
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      try {
        const message = JSON.parse(line);
        messages.push(message);
        if (message.type === 'state') states.push(message.state);
      } catch { /* not a message */ }
    }
  });
  const exited = new Promise(resolve => child.on('exit', code => resolve(code)));
  child.stdin.write(JSON.stringify({ runner: runnerBundle, config, private_key: privateKey, mac }) + '\n');
  return {
    states, messages, exited,
    async stop() {
      child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
      const code = await Promise.race([exited, delay(10_000).then(() => null)]);
      if (code === null) child.kill('SIGKILL');
      return code;
    },
  };
}

async function waitFor(label, predicate, ms = 30_000) {
  const until = Date.now() + ms;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > until) throw new Error('timed out waiting for ' + label);
    await delay(250);
  }
}

const heartbeatOf = async id =>
  (await sql`select last_heartbeat_at from subkit.device_runners where id = ${id}`)[0]?.last_heartbeat_at ?? null;
const iso = value => (value ? new Date(value).toISOString() : null);

/** Points the workspace's chat model at the scripted endpoint through the runtime settings API. */
async function useModel(key, url, tenantId) {
  const tenant = '?tenant=' + tenantId;
  const apiKey = 'synthetic-qa14476';
  for (const [setting, value] of [['llm.providers.openai.base_url', url], ['llm.providers.openai.api_key', apiKey],
    ['llm.provider', 'openai'], ['llm.provider' + tenant, 'openai'], ['llm.model' + tenant, MODEL], ['llm.api_key' + tenant, apiKey]])
    await journey.ok('/v1/settings/' + setting, { key, method: 'PUT', body: { value } });
  await waitFor('the model settings', async () =>
    (await journey.api('/v1/settings/llm.provider' + tenant, { key })).result?.value === 'openai');
}

/** Enrolls a runner key for the person's desktop session (the Desktop app's main process does this). */
async function enroll() {
  const pair = generateKeyPairSync('ed25519');
  const enrolled = await journey.ok(journey.prefix() + '/v1/devices/runner/enroll', { session: true, method: 'POST',
    body: { public_key: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(), runner_version: env.QA_PIN_VERSION ?? 'qa' } },
  [201]);
  return { id: enrolled.device_runner_id, privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

function runnerConfig(id, browser = null) {
  return {
    server_origin: env.QA_BASE, device_runner_id: id, ledger_path: join(tree, 'data', 'ledger.json'),
    runner_version: env.QA_PIN_VERSION ?? 'qa', locale: 'en', os: 'darwin', capabilities: ['files', 'browser'],
    generation: 0, unreported_stop: null,
    files: { personal_enabled: true, home: join(tree, 'home'), data_dir: join(tree, 'data'), folders: [], keep_out: [] },
    browser: browser ?? { cli_path: join(tree, 'agent-browser-not-installed'), version: '0.0.0', data_dir: join(tree, 'browser'), sites: [] },
  };
}

/** The fake browser tool the runner spawns: one synthetic checkout page and a log of every call. */
function fakeBrowser(page = CHECKOUT, sites = null) {
  const dir = join(tree, 'fake-browser-' + randomUUID());
  mkdirSync(dir, { recursive: true });
  const state = join(dir, 'state.json');
  const log = join(dir, 'calls.jsonl');
  writeFileSync(log, '');
  writeFileSync(state, JSON.stringify({ version: BROWSER_VERSION, log, url: 'about:blank', ...page }));
  // The installed browser's folder (data_dir/browser), the working directory of every browser call.
  mkdirSync(join(tree, 'browser', 'browser', 'tmp'), { recursive: true });
  const cli = join(dir, 'agent-browser');
  writeFileSync(cli, `#!/bin/sh\nexec node '${join(import.meta.dir, 'fake-agent-browser.mjs')}' '${state}' "$@"\n`);
  chmodSync(cli, 0o755);
  const site = { kind: 'site', id: 'shop', origin: SHOP_ORIGIN, private: false, entered_by: 'person',
    digest: createHash('sha256').update(SHOP_ORIGIN).digest('hex') };
  const entries = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
  return {
    config: { cli_path: cli, version: BROWSER_VERSION, data_dir: join(tree, 'browser'), sites: sites ?? [site] },
    calls: () => entries().map(entry => entry.tool),
    entries: () => entries().map(({ tool, origin }) => ({ tool, origin: origin ?? null })),
  };
}

const modelRecords = () =>
  readFileSync(modelRecord, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));

/** The person asks in the Cockpit chat (the Desktop app shows the same Cockpit), which names its client. */
async function askChat(text, facts, name) {
  const chat = await journey.api(journey.prefix() + '/v1/conversations', { session: true, method: 'POST',
    headers: { 'x-subkit-client': 'cockpit' }, body: { initial_message: text } });
  facts[name] = { status: chat.status, code: chat.result?.code ?? null };
  return chat.result;
}

async function offline() {
  const observed = { connected: false, heartbeat: {} };
  const facts = {};
  try {
    const device = await enroll();
    const runner = startRunner(runnerConfig(device.id), device.privateKey);
    try {
      observed.connected = Boolean(await waitFor('runner connected', () => runner.states.includes('connected')).catch(() => false));
      observed.heartbeat.before = iso(await waitFor('first heartbeat', () => heartbeatOf(device.id)).catch(() => null));
      // Control: while SubKit Desktop is online, the same chat offers tools for the device.
      await askChat(CONTROL_PROMPT, facts, 'control_chat');
      observed.control = turnRequest(modelRecords(), CONTROL_PROMPT);
    } finally {
      facts.runner_exit = await runner.stop();
      facts.runner_states = runner.states;
    }
    // Given: SubKit Desktop stopped a day ago. Its runner is gone; the stored heartbeat is moved back a day.
    await sql`update subkit.device_runners set last_heartbeat_at = now() - interval '1 day' where id = ${device.id}`;
    observed.heartbeat.after = iso(await heartbeatOf(device.id));
    observed.now = new Date().toISOString();
    await askChat(PROMPT, facts, 'chat');
    observed.request = turnRequest(modelRecords());
  } catch (error) {
    facts.error = String(error?.message ?? error).slice(0, 500);
  }
  const checks = offlineChecks({ ...observed, request: observed.request ?? null });
  if (facts.error) checks.push({ name: 'journey completed', ok: false, observed: facts.error });
  const verdict = judge(OFFLINE, checks);
  save(OFFLINE + '.json', { verdict, observed, facts });
  return verdict;
}

const paymentView = row => ({ status: row.status, approved_at: row.approved_at, origin: row.origin,
  amount_minor: Number(row.amount_minor), currency: row.currency, card_last4: row.card_last4, tool_call_id: row.tool_call_id });
const commandsOf = async id => (await sql`select kind, state from subkit.device_commands where device_id = ${id} order by created_at`)
  .map(({ kind, state }) => ({ kind, state }));

/** The person answers the open confirmation cards of their chat for `tool` with a plain yes, as the
 * Cockpit does (GET /v1/conversations/{id}/cards, then the card's act route, both with the header the
 * Cockpit sends on every request). */
const lastSeen = {};
async function answerCards(conversationId, tool, log) {
  const path = journey.prefix() + '/v1/conversations/' + conversationId + '/cards';
  const cockpit = { 'x-subkit-client': 'cockpit' };
  const cards = await journey.api(path, { session: true, headers: cockpit });
  lastSeen.cards = { status: cards.status, cards: (cards.result?.cards ?? []).map(entry => ({ kind: entry.kind, state: entry.state,
    tool_name: entry.tool_name, target: entry.input?.target?.tool ?? null })) };
  let answered = false;
  for (const card of cards.result?.cards ?? []) {
    if (card.state !== 'open' || card.input?.target?.tool !== tool) continue;
    const act = await journey.api(path + '/' + card.id + '/act',
      { session: true, method: 'POST', headers: cockpit, body: { action: 'answer', output: { confirmed: true } } });
    log.push({ tool, status: act.status, code: act.result?.code ?? null });
    answered = true;
  }
  return answered;
}

async function payment() {
  const observed = { connected: false };
  const facts = {};
  const browser = fakeBrowser();
  try {
    const card = await journey.api(journey.prefix() + '/v1/vault', { session: true, method: 'POST', body: {
      kind: 'card', name: CARD.name, scope: 'person', environment: 'prod',
      value: { number: CARD.number, exp_month: CARD.exp_month, exp_year: CARD.exp_year, holder: CARD.holder } } });
    observed.card_status = card.status;
    facts.card = { status: card.status, code: card.result?.code ?? null, message: card.result?.message ?? null };
    const device = await enroll();
    const runner = startRunner(runnerConfig(device.id, browser.config), device.privateKey, true);
    try {
      observed.connected = Boolean(await waitFor('runner connected', () => runner.states.includes('connected')).catch(() => false));
      observed.heartbeat = iso(await waitFor('first heartbeat', () => heartbeatOf(device.id)).catch(() => null));
      const chat = await askChat(PAY_PROMPT, facts, 'chat');
      const conversationId = chat?.id ?? chat?.conversation?.id ?? chat?.conversation_id ?? null;
      facts.chat_keys = Object.keys(chat ?? {});
      const paymentRow = async () =>
        (await sql`select * from subkit.vault_payments where device_id = ${device.id} order by created_at desc limit 1`)[0] ?? null;
      // The person approves opening the shop in the Cockpit (the default asks before the device acts);
      // the payment step itself is left to the owner.
      facts.answered = [];
      const requested = await waitFor('the payment request', async () =>
        (await paymentRow()) ?? ((await answerCards(conversationId, 'browser_open', facts.answered)) && null), 90_000).catch(() => null);
      // The owner does not answer: the step must keep waiting for the security code.
      await delay(requested ? 6_000 : 0);
      const row = await paymentRow();
      observed.payment = row && paymentView(row);
      observed.waited_s = requested ? Math.round((Date.now() - new Date(requested.created_at).getTime()) / 1000) : 0;
      observed.confirmation = row?.tool_call_id
        ? (await sql`select status from subkit.conversation_elicitations where tool_call_id::text = ${row.tool_call_id}`)[0]?.status ?? null
        : null;
      const listed = await journey.api(journey.prefix() + '/v1/vault/payments?status=pending', { session: true });
      facts.listed_status = listed.status;
      observed.listed = listed.result?.items ?? [];
      observed.commands = await commandsOf(device.id);
      observed.browser = browser.calls();
      // A plain confirmation of the payment card, without the security code, must still pay nothing.
      if (row) {
        const answered = await answerCards(conversationId, 'browser_pay', facts.answered);
        await delay(5_000);
        const after = await paymentRow();
        observed.after = { answered, payment: after && paymentView(after), commands: await commandsOf(device.id), browser: browser.calls() };
      }
      observed.turn = paymentTurn(modelRecords());
      // Diagnostics for a failed verdict: the device steps of the person's chats and every device command.
      facts.tool_calls = (await sql`select tool, outcome, confirmation_state, left(output::text, 600) as output
        from subkit.conversation_tool_calls where tool like 'browser%' order by created_at`).map(row => ({ ...row }));
      facts.device_commands = (await sql`select device_id, kind, state, left(result::text, 300) as result
        from subkit.device_commands order by created_at`).map(row => ({ ...row }));
    } finally {
      facts.runner_exit = await runner.stop();
      facts.runner_states = runner.states;
      facts.runner_problems = runner.messages.filter(message => message.type === 'problem');
      facts.last_seen = lastSeen;
    }
  } catch (error) {
    facts.error = String(error?.message ?? error).slice(0, 500);
  }
  const checks = paymentChecks(observed);
  if (facts.error) checks.push({ name: 'journey completed', ok: false, observed: facts.error });
  const verdict = judge(PAYMENT, checks);
  save(PAYMENT + '.json', { verdict, observed, facts });
  return verdict;
}

/** The device as the person's GET /v1/devices lists it (the HTTP readback of the device). */
async function deviceView(id) {
  const listed = await journey.api(journey.prefix() + '/v1/devices', { session: true });
  const item = (listed.result?.items ?? listed.result?.devices ?? []).find(entry => entry?.id === id) ?? null;
  return item && { id: item.id, online: item.online, allowance_counts: item.allowance_counts ?? null,
    capabilities: { personal: item.capabilities?.personal ?? null }, status: listed.status };
}

const conversationOf = chat => chat?.id ?? chat?.conversation?.id ?? chat?.conversation_id ?? null;

/** Every chat card of the conversation as the Cockpit reads it, and its confirmations (SQL). */
async function asksIn(conversationId) {
  const cards = await journey.api(journey.prefix() + '/v1/conversations/' + conversationId + '/cards',
    { session: true, headers: { 'x-subkit-client': 'cockpit' } });
  const elicitations = await sql`select tool_name, status from subkit.conversation_elicitations
    where conversation_id::text = ${conversationId} order by created_at`;
  return {
    cards: cards.status === 200 ? (cards.result?.cards ?? []).map(card => ({ kind: card.kind, state: card.state,
      tool_name: card.tool_name ?? null, target: card.input?.target?.tool ?? null })) : null,
    elicitations: elicitations.map(row => ({ tool_name: row.tool_name, status: row.status })),
  };
}

const browserCommandsOf = async id => (await sql`select kind, state, result->>'status' as status, result->>'code' as code
  from subkit.device_commands where device_id = ${id} order by created_at`).map(row => ({ ...row }));

/** The runner stopped, like quitting the Desktop app; its heartbeat is moved back a day, so a later
 * journey's chat cannot pick this device. */
const retire = id => sql`update subkit.device_runners set last_heartbeat_at = now() - interval '1 day' where id = ${id}`;

/** QA-14480 journeys 1 and 2: personal use on, no allowed website; the person asks the chat to open an
 * address. The scripted model calls browser_open with it; the step, the asks and the allowances are read
 * back through the device command, the fake browser's log, the device listing and the chat's cards. */
async function openAddress(id, prompt, judgeChecks) {
  const observed = { connected: false };
  const facts = {};
  const browser = fakeBrowser(EXAMPLE_PAGE, []);
  try {
    const device = await enroll();
    const runner = startRunner(runnerConfig(device.id, browser.config), device.privateKey, true);
    try {
      observed.connected = Boolean(await waitFor('runner connected', () => runner.states.includes('connected')).catch(() => false));
      observed.heartbeat = iso(await waitFor('first heartbeat', () => heartbeatOf(device.id)).catch(() => null));
      observed.before = await waitFor('the device listing', () => deviceView(device.id), 15_000).catch(() => null);
      observed.sites = { before: browser.config.sites };
      const chat = await askChat(prompt, facts, 'chat');
      const conversationId = conversationOf(chat);
      facts.conversation = conversationId;
      // The turn ends when the model got the step's result back; an open card (an ask) ends the wait, too.
      await waitFor('the browser step', async () => browserTurn(modelRecords(), id).answered
        || ((await asksIn(conversationId)).cards ?? []).some(card => card.state === 'open'), 90_000).catch(() => null);
      await delay(1_000);
      observed.turn = browserTurn(modelRecords(), id);
      Object.assign(observed, await asksIn(conversationId));
      observed.commands = await browserCommandsOf(device.id);
      observed.browser = browser.entries();
      observed.after = await deviceView(device.id);
      observed.sites.after = browser.config.sites;
      observed.runner = runner.messages.filter(message => message.from === 'runner');
    } finally {
      facts.runner_exit = await runner.stop();
      facts.runner_states = runner.states;
      facts.runner_problems = runner.messages.filter(message => message.type === 'problem');
      await retire(device.id);
    }
  } catch (error) {
    facts.error = String(error?.message ?? error).slice(0, 500);
  }
  const checks = judgeChecks(observed);
  if (facts.error) checks.push({ name: 'journey completed', ok: false, observed: facts.error });
  const verdict = judge(id, checks);
  save(id + '.json', { verdict, observed, facts });
  return verdict;
}

let attempts = [];
mkdirSync(join(tree, 'tmp'), { recursive: true });
for (const dir of ['home', 'data', 'browser']) mkdirSync(join(tree, dir), { recursive: true });
writeFileSync(modelRecord, '');
const model = await startModel(modelRecord, body => browserScript(body) ?? paymentScript(body));
try {
  // One person: the owner's local session is the person's desktop installation for both journeys.
  const { key, whoami } = await journey.owner();
  await useModel(key, model.url, whoami.tenant_id ?? whoami.tenant?.id);
  // The browser journeys retire their devices; they run first, so the later journeys' devices stay the newest.
  if (selected.includes(PUBLIC)) attempts.push(await openAddress(PUBLIC, PUBLIC_PROMPT, publicChecks));
  if (selected.includes(PRIVATE)) attempts.push(await openAddress(PRIVATE, PRIVATE_PROMPT, privateChecks));
  if (selected.includes(OFFLINE)) attempts.push(await offline());
  if (selected.includes(PAYMENT)) attempts.push(await payment());
} catch (error) {
  attempts = blocked(selected, 'The suite stopped before it judged a journey: ' + String(error?.message ?? error).slice(0, 300));
} finally {
  model.close();
  await sql.close().catch(() => {});
  rmSync(tree, { recursive: true, force: true });
}
journey.finish({ status: receipt(attempts).status });
save('cases.json', { cases: attempts.map(({ checks, ...row }) => row) });
