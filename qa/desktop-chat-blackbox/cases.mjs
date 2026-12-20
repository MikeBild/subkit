// Pure verdicts of the desktop-chat-blackbox suite (QA-14476). Expected values come from the catalog
// criteria and the journey's expected text, never from the implementation.

export const OFFLINE = 'desktop-chat-names-desktop-offline';
export const PAYMENT = 'desktop-chat-payment-still-waits-for-owner';
export const IDS = [OFFLINE];
export const EXPECTED = {
  [OFFLINE]: 'The turn offers no browser tools and the device status note says SubKit Desktop is offline and to open it.',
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

/** passed when every check holds, otherwise failed with the first failing check as the observed behaviour. */
export function judge(id, checks) {
  const failing = checks.filter(entry => !entry.ok);
  if (failing.length === 0) return { id, status: 'passed', expected: EXPECTED[id], checks };
  return { id, status: 'failed', expected: EXPECTED[id],
    actual: failing.map(entry => entry.name + ': ' + JSON.stringify(entry.observed)).join('; ').slice(0, 1500), checks };
}

export const blocked = (ids, reason) => ids.map(id => ({ id, status: 'blocked', expected: EXPECTED[id] ?? null, reason }));

/** The suite receipt (result.json) over the selected journeys. */
export function receipt(attempts) {
  const status = attempts.some(row => row.status === 'failed') ? 'failed'
    : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
  return { status, attempts };
}
