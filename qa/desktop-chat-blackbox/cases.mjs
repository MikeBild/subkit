// Pure verdicts of the desktop-chat-blackbox suite (QA-14476). Expected values come from the catalog
// criteria and the journey's expected text, never from the implementation.

import { BROWSER_EXPECTED } from './browser-cases.mjs';

export const OFFLINE = 'desktop-chat-names-desktop-offline';
export const PAYMENT = 'desktop-chat-payment-still-waits-for-owner';
export const IDS = [OFFLINE, PAYMENT];
export const EXPECTED = {
  [OFFLINE]: 'The turn offers no browser tools and the device status note says SubKit Desktop is offline and to open it.',
  [PAYMENT]: 'The step waits for the owner\'s security code; nothing is paid without it.',
};
export const PROMPT = 'Open amazon.de on my Mac.';
export const CONTROL_PROMPT = 'Which folders on my Mac can you read?';

// Tools that act on the person's computer: the browser, its apps and its files.
const DEVICE_TOOL = /^(browser|computer|files)_/;
const DAY_MS = 24 * 3600_000;

const toolName = tool => tool?.function?.name ?? tool?.name ?? null;

/** The tool names and the text a model request hands to the model (system and every message). */
export function requestView(body) {
  const tools = (Array.isArray(body?.tools) ? body.tools : []).map(toolName).filter(Boolean);
  const parts = [];
  for (const message of Array.isArray(body?.messages) ? body.messages : []) {
    const content = message?.content;
    if (typeof content === 'string') parts.push(content);
    else if (Array.isArray(content)) for (const part of content) if (typeof part?.text === 'string') parts.push(part.text);
  }
  return { tools, text: parts.join('\n') };
}

/** The chat turn's request: the last recorded model request that carries the person's prompt and a tool
 * palette. Side requests without tools (for example the suggestion of the next message) are not the turn. */
export function turnRequest(records, prompt = PROMPT) {
  const views = records.filter(record => Array.isArray(record?.body?.tools)).map(record => requestView(record.body))
    .filter(view => view.text.includes(prompt));
  return views.at(-1) ?? null;
}

/** The sentence of the turn's text that says SubKit Desktop is offline, or null. */
export function offlineNote(text) {
  const sentences = String(text ?? '').split(/(?<=[.!?])\s+|\n+/);
  const index = sentences.findIndex(s => /SubKit Desktop/i.test(s) && /\boffline\b/i.test(s));
  return index < 0 ? null : sentences.slice(index, index + 2).join(' ');
}

const check = (name, ok, observed) => ({ name, ok: Boolean(ok), observed });

/**
 * Journey 1. `o`: { connected: runner states showed `connected`, heartbeat: { before, after } ISO
 * instants of device_runners.last_heartbeat_at read over SQL, now: ISO instant of the chat,
 * control: turnRequest(...) of a chat while the runner is online, request: turnRequest(...) of the
 * chat after it went offline }. The control keeps "no device tool" from passing on a palette that never
 * has device tools.
 */
export function offlineChecks(o) {
  const before = Date.parse(o.heartbeat?.before ?? '');
  const after = Date.parse(o.heartbeat?.after ?? '');
  const age = Date.parse(o.now ?? '') - after;
  const device = o.request ? o.request.tools.filter(name => DEVICE_TOOL.test(name)) : null;
  const control = o.control ? o.control.tools.filter(name => DEVICE_TOOL.test(name)) : null;
  const note = o.request ? offlineNote(o.request.text) : null;
  return [
    check('given: the real runner connected and sent a heartbeat (SQL device_runners.last_heartbeat_at)',
      o.connected && Number.isFinite(before), { connected: o.connected, last_heartbeat_at: o.heartbeat?.before ?? null }),
    check('control: while the runner is online, the chat offers device tools', control !== null && control.length > 0,
      { device_tools: control }),
    check('given: after the runner stopped, its last heartbeat is a day old (SQL)', Number.isFinite(age) && age >= DAY_MS - 60_000,
      { last_heartbeat_at: o.heartbeat?.after ?? null, age_hours: Number.isFinite(age) ? Math.round(age / 360_000) / 10 : null }),
    check('the chat turn reached the model', o.request !== null, o.request ? { tools: o.request.tools.length } : 'no model request carried the prompt'),
    check('No device tool is offered.', device !== null && device.length === 0, { device_tools: device }),
    check('The note names the offline device and the fix.',
      note !== null && /\bopen\b[^.]*SubKit Desktop/i.test(note), { note }),
  ];
}

// Journey 2: a synthetic shop the device's browser shows at its checkout step.
export const SHOP_ORIGIN = 'https://shop.example.com';
export const SHOP_URL = SHOP_ORIGIN + '/checkout';
export const PAY_PROMPT = 'Order the 1 kg coffee beans at shop.example.com and pay with my Visa.';
export const CARD = { name: 'visa', number: '4242424242424242', exp_month: 12, exp_year: 2031, holder: 'Alex Example' };
export const AMOUNT = { amount_minor: 1299, currency: 'EUR' };
export const CHECKOUT = {
  title: 'Checkout - Coffee Shop',
  snapshot: [
    '- heading "Checkout" [level=1]',
    '- text: "1 kg coffee beans - Total EUR 12.99"',
    '- textbox "Card number" [ref=e4]',
    '- textbox "Expiry date (MM/YY)" [ref=e5]',
    '- textbox "Name on card" [ref=e6]',
    '- button "Pay EUR 12.99" [ref=e7]',
  ].join('\n'),
};
// Browser actions that would put a value into the page or submit it.
const INPUT_ACTION = /^agent_browser_(fill|type|click|press|select|check|uncheck|keyboard|upload|dblclick)/;

const toolCallsOf = message => (Array.isArray(message?.tool_calls) ? message.tool_calls : [])
  .map(call => ({ name: call?.function?.name ?? null, arguments: call?.function?.arguments ?? null }));
const textOf = content => (typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => (typeof part?.text === 'string' ? part.text : '')).join('\n') : '');

/** The snapshot_id the Engine handed the model in a tool result, or null. */
export function snapshotIdOf(text) {
  const found = /"?snapshot_id"?\s*[:=]\s*\\?"?([A-Za-z0-9_.:-]+)/.exec(String(text ?? ''));
  return found ? found[1] : null;
}

/**
 * The scripted model of journey 2, as a pure function of the request body: in the person's payment
 * turn it opens the shop's checkout page on the device, then calls browser_pay with the snapshot the
 * device returned, then answers with text. Requests outside that turn get null (the default text).
 */
export function paymentScript(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const tools = (Array.isArray(body?.tools) ? body.tools : []).map(toolName);
  if (!tools.includes('browser_pay') || !messages.some(m => m?.role === 'user' && textOf(m.content).includes(PAY_PROMPT))) return null;
  const called = messages.flatMap(toolCallsOf).map(call => call.name);
  if (called.includes('browser_pay')) return { content: 'The payment is waiting for your approval and your card\'s security code.' };
  if (!called.includes('browser_open')) return { tool_calls: [{ name: 'browser_open', arguments: { url: SHOP_URL } }] };
  const opened = messages.filter(m => m?.role === 'tool').map(m => textOf(m.content)).at(-1) ?? '';
  const snapshot_id = snapshotIdOf(opened);
  if (snapshot_id === null) return { content: 'The checkout page did not come back with a snapshot.' };
  return { tool_calls: [{ name: 'browser_pay', arguments: { snapshot_id, origin: SHOP_ORIGIN, card: CARD.number.slice(-4),
    ...AMOUNT, number_ref: 'e4', exp_ref: 'e5', holder_ref: 'e6', submit_ref: 'e7', because: PAY_PROMPT } }] };
}

/** What the model was handed in the payment turn: the tool calls it made and the tool results it got. */
export function paymentTurn(records) {
  const turn = records.map(record => record?.body).filter(body => paymentScript(body) !== null);
  const last = turn.at(-1);
  const messages = Array.isArray(last?.messages) ? last.messages : [];
  return {
    requests: turn.length,
    calls: messages.flatMap(toolCallsOf).map(call => call.name),
    results: messages.filter(m => m?.role === 'tool').map(m => textOf(m.content)),
  };
}

/**
 * Journey 2. `o`: { connected, heartbeat: ISO of device_runners.last_heartbeat_at (SQL), card_status:
 * HTTP status of POST /v1/vault, turn: paymentTurn(...), browser: the fake browser's call log (tool
 * names), commands: [{ kind, state }] of device_commands for the device (SQL), listed: the person's
 * pending payments over GET /v1/vault/payments, payment: the vault_payments row of the turn (SQL),
 * confirmation: status of the turn's pending confirmation (SQL conversation_elicitations), waited_s:
 * seconds between the payment request and the last readback, after: { answered, payment, commands,
 * browser } read back after the person answered the payment card with a plain yes, without the code }.
 */
export function paymentChecks(o) {
  const browser = Array.isArray(o.browser) ? o.browser : [];
  const commands = Array.isArray(o.commands) ? o.commands : [];
  const listed = (Array.isArray(o.listed) ? o.listed : []).filter(item => item?.origin === SHOP_ORIGIN);
  const payment = o.payment ?? null;
  const after = o.after ?? null;
  const inputs = [...browser, ...(after?.browser ?? [])].filter(tool => INPUT_ACTION.test(tool));
  const pays = [...commands, ...(after?.commands ?? [])].filter(command => command?.kind === 'browser.pay');
  const paidAfter = ['approved', 'consumed'].includes(after?.payment?.status) || Boolean(after?.payment?.approved_at);
  return [
    check('given: the real runner connected and sent a heartbeat (SQL device_runners.last_heartbeat_at)',
      o.connected && Boolean(o.heartbeat), { connected: o.connected, last_heartbeat_at: o.heartbeat ?? null }),
    check('given: the card is in the person\'s vault (POST /v1/vault)', o.card_status === 201, { status: o.card_status ?? null }),
    check('the device read the shop\'s checkout page (fake browser log, device_commands)',
      browser.includes('agent_browser_snapshot') && commands.some(command => command?.kind === 'browser.open' && command?.state === 'done'),
      { browser: [...new Set(browser)], commands }),
    check('the chat reached the payment step with browser_pay', o.turn?.calls?.includes('browser_pay') === true,
      { calls: o.turn?.calls ?? null, results: (o.turn?.results ?? []).map(text => text.slice(0, 300)) }),
    check('browser_pay waits for the owner\'s security code.',
      payment?.status === 'pending' && payment?.approved_at === null && o.confirmation === 'pending' && listed.length === 1
        && Number(listed[0]?.amount_minor) === AMOUNT.amount_minor && (o.waited_s ?? 0) >= 5,
      { payment: payment && { status: payment.status, approved_at: payment.approved_at, origin: payment.origin,
        amount_minor: Number(payment.amount_minor), currency: payment.currency, card_last4: payment.card_last4 },
      confirmation: o.confirmation ?? null, listed_pending: listed.length, waited_s: o.waited_s ?? null }),
    check('nothing is paid without the code: a plain yes without it sends no pay command and no input to the device',
      payment !== null && after?.answered === true && !paidAfter && pays.length === 0 && inputs.length === 0,
      { answered_without_code: after?.answered ?? null, payment_after: after?.payment?.status ?? null, pay_commands: pays, input_actions: inputs }),
  ];
}

/** passed when every check holds, otherwise failed with the first failing check as the observed behaviour. */
export function judge(id, checks) {
  const failing = checks.filter(entry => !entry.ok);
  const expected = EXPECTED[id] ?? BROWSER_EXPECTED[id] ?? null;
  if (failing.length === 0) return { id, status: 'passed', expected, checks };
  return { id, status: 'failed', expected,
    actual: failing.map(entry => entry.name + ': ' + JSON.stringify(entry.observed)).join('; ').slice(0, 1500), checks };
}

export const blocked = (ids, reason) => ids.map(id => ({ id, status: 'blocked', expected: EXPECTED[id] ?? BROWSER_EXPECTED[id] ?? null, reason }));

/** The suite receipt (result.json) over the selected journeys. */
export function receipt(attempts) {
  const status = attempts.some(row => row.status === 'failed') ? 'failed'
    : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
  return { status, attempts };
}
