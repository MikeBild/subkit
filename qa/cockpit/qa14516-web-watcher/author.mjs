// QA-14516 part 2: the scripted chat author of the web-watcher journeys. It stands in for a model that follows
// the guidance SubKit gives it (`workflow-step-kinds.md`, "Web watcher → email": start from the built-in
// solution `web-watcher-to-email`, put the goal's query, threshold and recipient into the settings step, set the
// goal's schedule, name the workspace AI connection that can search the web, ask for no API contract). Every
// decision is a pure function of the request the Engine sends; provider.mjs only speaks the wire formats.
//
// The author never invents what SubKit does not offer: it uses only tools in the Engine's palette, takes the AI
// connection and the Gmail connector from the Engine's own tool results, and writes the watcher only when the
// Engine's prompt carries the web-watcher guidance. Otherwise it ends the turn and says why, so the journey
// reports what SubKit offered instead of passing on the fixture's knowledge.

/** The solution SubKit's guidance names; the harness reads its workflow from GET /v1/recipe-packs/solutions. */
export const SOLUTION = 'web-watcher-to-email';
export const QUESTION = 'Which email address should I send the new hits to?';
export const DONE = 'The watcher is set up. It runs on its schedule and mails each new hit once.';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

const parse = value => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
};
const textOf = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : part?.text ?? (part?.type === 'tool_result' ? '' : '')).join('') : '';

/** One normalized transcript for both wire formats: the user's texts, the author's tool calls with their
 *  results, the tool names the Engine offered and the system prompt. `wire` is 'openai' (Chat Completions),
 *  'responses' (OpenAI Responses) or 'anthropic' (Messages). */
export function transcriptOf(body, wire) {
  const users = [], calls = [], results = new Map();
  let system = '';
  if (wire === 'anthropic') {
    system = typeof body.system === 'string' ? body.system : textOf(body.system);
    for (const message of body.messages ?? []) {
      const parts = Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content }];
      for (const part of parts) {
        if (message.role === 'assistant' && part?.type === 'tool_use') calls.push({ id: part.id, name: part.name, args: part.input ?? {} });
        else if (part?.type === 'tool_result') results.set(part.tool_use_id, parse(textOf(part.content)));
        else if (message.role === 'user' && part?.type === 'text') users.push(part.text);
      }
    }
    return { users, calls, results, system, tools: (body.tools ?? []).map(tool => tool.name).filter(Boolean) };
  }
  if (wire === 'responses') {
    system = typeof body.instructions === 'string' ? body.instructions + '\n' : '';
    for (const item of typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.input ?? []) {
      if (item.type === 'function_call') calls.push({ id: item.call_id, name: item.name, args: parse(item.arguments ?? '{}') });
      else if (item.type === 'function_call_output') results.set(item.call_id, parse(textOf(item.output)));
      else if (item.role === 'system' || item.role === 'developer') system += textOf(item.content) + '\n';
      else if (item.role === 'user') users.push(textOf(item.content));
    }
    return { users, calls, results, system, tools: (body.tools ?? []).filter(tool => tool.type === 'function').map(tool => tool.name).filter(Boolean) };
  }
  for (const message of body.messages ?? []) {
    if (message.role === 'system' || message.role === 'developer') system += textOf(message.content) + '\n';
    else if (message.role === 'user') users.push(textOf(message.content));
    else if (message.role === 'assistant') for (const call of message.tool_calls ?? [])
      calls.push({ id: call.id, name: call.function?.name, args: parse(call.function?.arguments ?? '{}') });
    else if (message.role === 'tool') results.set(message.tool_call_id, parse(textOf(message.content)));
  }
  return { users, calls, results, system, tools: (body.tools ?? []).map(tool => tool.function?.name ?? tool.name).filter(Boolean) };
}

/** The goal: the user's first message with a daily time. */
export function goalOf(users) {
  const text = users.find(line => /\bdaily at \d{1,2}:\d{2}\b/i.test(line));
  if (!text) return null;
  const [, hour, minute] = /\bdaily at (\d{1,2}):(\d{2})\b/i.exec(text);
  const score = /score of at least (\d+)/i.exec(text);
  const query = text.replace(/^.*?\bdaily at \d{1,2}:\d{2}\s*:?\s*/i, '')
    .replace(/,?\s*with a score of at least \d+/i, '')
    .replace(/\s*(?:,?\s*and\s+|if so,\s*)e-?mail me\b[\s\S]*$/i, '')
    .trim().replace(/[,;]$/, '');
  return { text, cron: Number(minute) + ' ' + Number(hour) + ' * * *', query, minScore: score ? Number(score[1]) : null };
}


/** Every object in a tool result (the Engine wraps results in envelopes and text parts). */
function objectsIn(value, out = []) {
  const parsed = parse(value);
  if (Array.isArray(parsed)) for (const entry of parsed) objectsIn(entry, out);
  else if (parsed && typeof parsed === 'object') {
    out.push(parsed);
    for (const entry of Object.values(parsed)) objectsIn(entry, out);
  }
  return out;
}
/** The workspace AI connection that can search the web, from the Engine's ai_connection_status result. */
export function searchConnectionOf(result) {
  return objectsIn(result).find(item => (item.kind === 'openai' || item.kind === 'anthropic') && typeof item.name === 'string') ?? null;
}
/** The saved Gmail connector, from the Engine's find_connector result. */
export function gmailConnectorOf(result) {
  return objectsIn(result).find(item => item.template_slug === 'google-gmail' && typeof item.id === 'string') ?? null;
}

const slugOf = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 6).join('-');
const js = value => JSON.stringify(value).replaceAll('"', "'");

/** The solution's workflow with the goal's schedule, query, threshold and recipient, the workspace's search
 *  connection and its Gmail connector; every step shape is the solution's own. A declared report delivery names the
 *  same recipient and sender as the settings; while the recipient is open it is left out (SubKit's guidance). */
export function watcherDefinition(solution, { goal, recipient, connection, gmail }) {
  const placeholder = solution.required_connectors?.[0]?.placeholder;
  const workflow = structuredClone(solution.workflow);
  const name = 'Web watcher ' + slugOf(goal.query).replaceAll('-', ' ');
  workflow.name = name;
  workflow.slug = slugOf('web watcher ' + goal.query);
  workflow.trigger = { ...workflow.trigger, cron: goal.cron };
  // Without a known recipient the destination is a workflow input without a default (SubKit's destination-first rule).
  workflow.input_schema = recipient ? { type: 'object', properties: {} }
    : { type: 'object', properties: { recipient: { type: 'string', format: 'email' } }, required: ['recipient'] };
  workflow.steps = workflow.steps.map(step => {
    if (step.id === 'settings') {
      const to = recipient ? js(recipient) : 'input.input.recipient';
      return { ...step, expression: 'return { query: ' + js(goal.query) + ', min_score: ' + (goal.minScore ?? 90)
        + ', recipient: ' + to + ', sender: ' + to + ", subject: 'New web watcher hits' };" };
    }
    if (step.kind === 'web_search') return { ...step, connection };
    if (step.connector_id && step.connector_id === placeholder) {
      const { report_delivery: delivery, ...send } = step;
      return { ...send, connector_id: gmail, ...(delivery && recipient ? { report_delivery: { ...delivery, to: recipient, from: recipient } } : {}) };
    }
    return step;
  });
  return workflow;
}

/** The patch that writes the definition into the empty chat draft, the way the Engine's own plans do; over an
 *  earlier draft it replaces the steps and the input instead. */
export function draftPatches(definition, replace = false) {
  if (replace) return [{ op: 'replace', path: '/steps', value: definition.steps }, { op: 'add', path: '/input_schema', value: definition.input_schema }];
  const { steps, ...rest } = definition;
  return [
    ...Object.entries(rest).map(([key, value]) => ({ op: key === 'name' ? 'replace' : 'add', path: '/' + key, value })),
    ...steps.map(step => ({ op: 'add', path: '/steps/-', value: step })),
  ];
}

const failed = result => result?.ok === false || (result && typeof result === 'object' && typeof result.error === 'string');
const codeOf = result => result?.error_code ?? result?.data?.error_code ?? result?.error ?? result?.data?.error ?? null;
const messageOf = result => String(result?.message ?? result?.data?.message ?? '');
const nextOf = result => result?.next_best_actions ?? result?.data?.next_best_actions ?? [];
/** The checks the Engine may name before it accepts a question or the confirmation; all take no arguments. */
const CHECKS = ['inspect_workflow_draft', 'validate_draft', 'dry_run_workflow'];
const INPUT = 'input.input.recipient';
export const FORM = { question: QUESTION, fields: [{ name: 'recipient', label: 'Email address', type: 'text', required: true }] };

/** The author's next move for one model request: `{ tool, args }`, `{ text }`. `solution` is the
 *  `web-watcher-to-email` solution ({ workflow, required_connectors }). */
export function nextMove(t, solution) {
  const offered = name => t.tools.includes(name);
  const use = (tool, args = {}) => offered(tool) ? { tool, args } : { text: 'SubKit did not offer the tool ' + tool + ', so I cannot build this watcher.' };
  const called = name => t.calls.some(row => row.name === name);
  const last = t.calls.at(-1);
  const goal = goalOf(t.users);
  if (!goal) return { text: 'I can help with that.' };
  // A request without tools (the conversation title, a suggestion) gets a short plain answer.
  if (!t.tools.length) return { text: 'Schedule a daily web watcher' };
  // The confirmation is the last step of the plan: answered, the turn ends.
  if (last?.name === 'ask_user_confirm' && !failed(t.results.get(last.id))) return { text: DONE };
  if (!new RegExp(SOLUTION).test(t.system)) return { text: 'SubKit gave me no web-watcher guidance (no ' + SOLUTION + ' in the prompt), so I cannot build this watcher.' };
  if (!called('ai_connection_status')) return use('ai_connection_status');
  if (!called('find_connector')) return use('find_connector', { query: 'gmail' });
  const connection = searchConnectionOf(lookup(t, 'ai_connection_status'));
  if (!connection) return { text: 'This workspace has no OpenAI or Anthropic AI connection that can search the web. Connect one under Settings › AI.' };
  const gmail = gmailConnectorOf(lookup(t, 'find_connector'));
  if (!gmail) return { text: 'This workspace has no Gmail connector. Connect Gmail under Connectors first.' };
  const edits = t.calls.filter(row => row.name === 'edit_workflow_patch');
  const applied = edits.some(row => !failed(t.results.get(row.id)));
  const write = recipient => use('edit_workflow_patch', { patches: draftPatches(watcherDefinition(solution, { goal, recipient, connection: connection.name, gmail: gmail.id }), applied) });
  /** The checks after `edit` and, when the Engine refused `tool` after them, the checks it named; then `tool`. */
  const checked = (edit, tool, args, first = CHECKS.slice(0, 2)) => {
    const after = t.calls.slice(t.calls.indexOf(edit) + 1);
    const tries = after.filter(row => row.name === tool);
    if (tries.length >= 3) return { text: 'SubKit did not accept ' + tool + ': ' + codeOf(t.results.get(tries.at(-1).id)) };
    const since = tries.length ? after.slice(after.indexOf(tries.at(-1)) + 1) : after;
    const wanted = tries.length ? nextOf(t.results.get(tries.at(-1).id)).filter(name => CHECKS.includes(name)) : first;
    const check = wanted.find(name => !since.some(row => row.name === name));
    return check ? use(check) : use(tool, args);
  };
  // The recipient: the person's answer to the author's question, else the address in their last message.
  const answered = t.calls.filter(row => ['ask_user_text', 'ask_user_form'].includes(row.name) && !failed(t.results.get(row.id))).at(-1);
  const recipient = (answered && EMAIL.exec(JSON.stringify(t.results.get(answered.id) ?? ''))?.[0])
    ?? t.users.map(line => EMAIL.exec(line)?.[0]).filter(Boolean).at(-1);
  if (!recipient) {
    // SubKit's guidance: ask with a question card. When SubKit answers "build and preview first", the recipient
    // becomes a workflow input, the draft is checked and previewed, and the question goes on a form.
    const refused = t.calls.findLast(row => row.name === 'ask_user_text' && failed(t.results.get(row.id)));
    if (!refused) return offered('ask_user_text') ? use('ask_user_text', { question: QUESTION }) : { text: QUESTION };
    const draft = edits.findLast(row => JSON.stringify(row.args).includes(INPUT));
    if (!draft) return write(null);
    if (failed(t.results.get(draft.id))) return refusal(t.results.get(draft.id));
    return checked(draft, 'ask_user_form', FORM, CHECKS);
  }
  const edit = edits.findLast(row => JSON.stringify(row.args).includes(recipient));
  if (!edit) return write(recipient);
  const result = t.results.get(edit.id);
  // SubKit refuses an address it cannot deliver to and asks for the real one.
  if (failed(result) && /placeholder_destination/.test(codeOf(result) ?? '')) return offered('ask_user_text') ? use('ask_user_text', { question: QUESTION }) : { text: QUESTION };
  if (failed(result)) return refusal(result);
  return checked(edit, 'ask_user_confirm', { question: 'Save the web watcher and turn it on?', kind: 'save_workflow_draft',
    summary: 'save and schedule the web watcher (' + goal.cron + ')' });
}

const refusal = result => ({ text: 'SubKit refused the watcher draft: ' + codeOf(result) + ' ' + messageOf(result).slice(0, 300) });
const lookup = (t, name) => {
  const call = t.calls.findLast(row => row.name === name);
  return call ? t.results.get(call.id) : undefined;
};
