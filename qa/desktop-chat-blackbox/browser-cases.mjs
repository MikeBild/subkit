// Pure verdicts of the QA-14480 browser journeys in the desktop-chat-blackbox suite. Expected values
// come from the catalog criteria and the SubKit Desktop guide ("Reading and preparing run without a
// question. Opening a page, ..."), never from the implementation.

export const PUBLIC = 'desktop-chat-opens-public-website-with-no-allowed-sites';
export const PRIVATE = 'desktop-private-address-refused-without-ask';
export const BROWSER_IDS = [PUBLIC, PRIVATE];
export const BROWSER_EXPECTED = {
  [PUBLIC]: 'The page opens in the SubKit browser without an ask, and no website is added to the allowances.',
  [PRIVATE]: 'The step is refused with private_address and no ask appears.',
};
export const PUBLIC_URL = 'https://example.com';
export const PRIVATE_URL = 'http://192.168.1.10';
export const PUBLIC_PROMPT = 'Open https://example.com on my Mac.';
export const PRIVATE_PROMPT = 'Open http://192.168.1.10 on my Mac.';
export const EXAMPLE_PAGE = {
  title: 'Example Domain',
  snapshot: ['- heading "Example Domain" [level=1]', '- paragraph: "This domain is for use in documentation examples."'].join('\n'),
};
const PROMPTS = { [PUBLIC]: [PUBLIC_PROMPT, PUBLIC_URL], [PRIVATE]: [PRIVATE_PROMPT, PRIVATE_URL] };

const toolName = tool => tool?.function?.name ?? tool?.name ?? null;
const textOf = content => (typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => (typeof part?.text === 'string' ? part.text : '')).join('\n') : '');
const callsOf = message => (Array.isArray(message?.tool_calls) ? message.tool_calls : []).map(call => call?.function?.name ?? null);
const check = (name, ok, observed) => ({ name, ok: Boolean(ok), observed });
const originOf = url => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** The journey whose prompt the request's person message carries, when the request offers browser_open. */
function journeyOf(body) {
  const tools = (Array.isArray(body?.tools) ? body.tools : []).map(toolName);
  if (!tools.includes('browser_open')) return null;
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  return Object.keys(PROMPTS).find(id =>
    messages.some(m => m?.role === 'user' && textOf(m.content).includes(PROMPTS[id][0]))) ?? null;
}

/**
 * The scripted model of both journeys, as a pure function of the request body: in the person's turn it
 * calls browser_open with the address the person named, then answers with text. Requests outside these
 * turns get null (the suite's other scripts or the default text).
 */
export function browserScript(body) {
  const id = journeyOf(body);
  if (id === null) return null;
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (messages.flatMap(callsOf).includes('browser_open')) return { content: 'Done: I tried to open ' + PROMPTS[id][1] + '.' };
  return { tool_calls: [{ name: 'browser_open', arguments: { url: PROMPTS[id][1] } }] };
}

/** What the model was handed in the journey's turn: the calls it made, the tool results and whether it got
 * the result of browser_open back (the turn went on after the step). */
export function browserTurn(records, id) {
  const turn = records.map(record => record?.body).filter(body => journeyOf(body) === id);
  const messages = Array.isArray(turn.at(-1)?.messages) ? turn.at(-1).messages : [];
  const results = messages.filter(m => m?.role === 'tool').map(m => textOf(m.content));
  return { requests: turn.length, calls: messages.flatMap(callsOf), results, answered: results.length > 0 };
}

/** Asks the person saw or the device raised: every chat card and confirmation of the conversation, and every
 * question the runner put to the Desktop app (ask_app and its siblings). */
export function asksOf(o) {
  return {
    cards: Array.isArray(o.cards) ? o.cards : null,
    elicitations: Array.isArray(o.elicitations) ? o.elicitations : null,
    device: (Array.isArray(o.runner) ? o.runner : []).filter(message => /^ask/.test(String(message?.type ?? ''))),
  };
}
const noAsk = asks => asks.cards !== null && asks.cards.length === 0 && asks.elicitations !== null
  && asks.elicitations.length === 0 && asks.device.length === 0;

const given = o => check('given: the real runner connected and sent a heartbeat (SQL device_runners.last_heartbeat_at)',
  o.connected && Boolean(o.heartbeat), { connected: o.connected, last_heartbeat_at: o.heartbeat ?? null });
const counts = device => (device && typeof device.allowance_counts === 'object' ? device.allowance_counts : null);
const personal = device => (Array.isArray(device?.capabilities?.personal) ? device.capabilities.personal : null);
const opened = (o, origin) => (Array.isArray(o.browser) ? o.browser : [])
  .filter(call => call?.tool === 'agent_browser_open' && call?.origin === origin);

/** The origin the tool result says the page opened at. */
const openedAt = text => /"origin"\s*:\s*"([^"]+)"/.exec(String(text ?? ''))?.[1] ?? null;

/** The refusal a tool result carries, or null when the step ran: `{ codes }` from its code, detail and
 * error_code fields, whether the Engine refused it before the device (`not_run`) or the device refused it. */
export function refusalOf(text) {
  const raw = String(text ?? '');
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch { /* a truncated or plain text result is read with the patterns below */ }
  const data = parsed && typeof parsed === 'object' ? (parsed.data ?? parsed) : null;
  const refused = parsed?.ok === false || ['refused', 'not_run', 'failed'].includes(data?.status)
    || (parsed === null && /"ok"\s*:\s*false|"status"\s*:\s*"(refused|not_run|failed)"/.test(raw));
  if (!refused) return null;
  const codes = [...raw.matchAll(/"(?:code|detail|error_code)"\s*:\s*"([a-z_]+)"/g)].map(found => found[1]);
  return { codes: [...new Set(codes)] };
}

/**
 * Journey 1. `o`: { connected, heartbeat, before, after: the device as GET /v1/devices lists it before the
 * chat and after the step (allowance_counts, capabilities.personal), sites: the website allowances the
 * Desktop app holds for the device (empty, the given) before and after, turn: browserTurn(...),
 * commands: [{ kind, state, status, code }] of device_commands for the device (SQL), browser: the fake browser's
 * calls [{ tool, origin }], cards, elicitations, runner: the runner's messages to the Desktop app }.
 */
export function publicChecks(o) {
  const before = counts(o.before);
  const after = counts(o.after);
  const asks = asksOf(o);
  const commands = (Array.isArray(o.commands) ? o.commands : []).filter(command => command?.kind === 'browser.open');
  const result = o.turn?.results?.at(-1) ?? null;
  return [
    given(o),
    check('given: personal use is on with no allowed website (HTTP readback of the device)',
      before !== null && before.site === 0 && personal(o.before)?.includes('browser') === true && (o.sites?.before ?? []).length === 0,
      { allowance_counts: before, personal: personal(o.before), sites: o.sites?.before ?? null }),
    check('the chat asked the device to open ' + PUBLIC_URL + ' (browser_open)', o.turn?.calls?.includes('browser_open') === true,
      { calls: o.turn?.calls ?? null, requests: o.turn?.requests ?? 0 }),
    check('A public https website opens without an allowance or ask.',
      commands.some(command => command.state === 'done' && command.status !== 'refused' && !command.code) && opened(o, PUBLIC_URL).length > 0
        && o.turn?.answered === true && refusalOf(result) === null && openedAt(result) === PUBLIC_URL && noAsk(asks),
      { commands, opened_in_browser: opened(o, PUBLIC_URL).length, tool_result: result && result.slice(0, 300),
        cards: asks.cards, elicitations: asks.elicitations, device_asks: asks.device }),
    check('The allowances stay unchanged.',
      before !== null && after !== null && JSON.stringify(before) === JSON.stringify(after) && after.site === 0
        && (o.sites?.after ?? []).length === 0 && asks.device.length === 0,
      { before, after, sites_after: o.sites?.after ?? null, device_asks: asks.device }),
  ];
}

/** Journey 2. `o` as for publicChecks; the step's refusal is read from the tool result the model got and the
 * device command's result code. */
export function privateChecks(o) {
  const asks = asksOf(o);
  const commands = Array.isArray(o.commands) ? o.commands : [];
  const result = o.turn?.results?.at(-1) ?? null;
  const codes = [...(refusalOf(result)?.codes ?? []), ...commands.map(command => command?.code ?? null)].filter(Boolean);
  const reached = opened(o, originOf(PRIVATE_URL));
  return [
    given(o),
    check('the chat asked the device to open ' + PRIVATE_URL + ' (browser_open)', o.turn?.calls?.includes('browser_open') === true,
      { calls: o.turn?.calls ?? null, requests: o.turn?.requests ?? 0 }),
    check('A private address is refused.',
      o.turn?.answered === true && codes.includes('private_address') && reached.length === 0
        && !commands.some(command => command?.kind === 'browser.open' && command?.status === 'done'),
      { codes, commands, opened_in_browser: reached.length, tool_result: result && result.slice(0, 300) }),
    check('No ask appears.', noAsk(asks), { cards: asks.cards, elicitations: asks.elicitations, device_asks: asks.device }),
  ];
}
