// The scripted chat model of the final-run journeys (UI-24). It stands in for a model that follows the guidance
// SubKit sends: find the connectors, write the workflow into the draft, check it, try it out and ask to run it.
// Every move is a pure function of the request the Engine sends. It uses only tools the Engine offers, takes the
// connector ids from the Engine's own results, never confirms anything and closes a turn only with what the Engine
// answered, so a journey reports SubKit's behaviour and not the script's.
import { transcriptOf } from '../../cockpit/qa14516-web-watcher/author.mjs';

const parse = value => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
};
/** Every object inside a tool result (the Engine wraps results in envelopes and text parts). */
export function objectsIn(value, out = []) {
  const parsed = parse(value);
  if (Array.isArray(parsed)) for (const entry of parsed) objectsIn(entry, out);
  else if (parsed && typeof parsed === 'object') {
    out.push(parsed);
    for (const entry of Object.values(parsed)) objectsIn(entry, out);
  }
  return out;
}

/** The two sentences the journeys use, with the workflow's name in quotes. */
export const createRequest = (name, what) => 'Create a workflow named "' + name + '" that ' + what;
export const runRequest = name => 'Run the workflow "' + name + '" now.';
/** What the person asked for: the last of the two sentences in the message that names a known plan. */
export function requestOf(text, plans) {
  const asked = [...String(text).matchAll(/\b(create a workflow named|run the workflow) "([^"]+)"/gi)].at(-1);
  const plan = asked && plans.find(row => row.name === asked[2]);
  return plan ? { kind: /^run/i.test(asked[1]) ? 'run' : 'create', plan } : null;
}

/** The current turn: the last user message that names a plan and the author's own calls after it. */
export function turnOf(body, wire, plans) {
  const key = wire === 'responses' ? 'input' : 'messages';
  const rows = Array.isArray(body[key]) ? body[key] : [{ role: 'user', content: body[key] ?? '' }];
  const textAt = index => transcriptOf({ ...body, [key]: [rows[index]] }, wire).users.join('\n');
  const start = rows.findLastIndex((row, index) => row.role === 'user' && requestOf(textAt(index), plans));
  const { tools } = transcriptOf({ ...body, [key]: [] }, wire);
  const prompt = rows.map((row, index) => row.role === 'user' ? textAt(index) : '').filter(Boolean).at(-1) ?? '';
  if (start < 0) return { request: null, calls: [], tools, prompt };
  const { calls, results } = transcriptOf({ ...body, [key]: rows.slice(start) }, wire);
  return { request: requestOf(textAt(start), plans), tools, prompt, calls: calls.map(call => ({ ...call, result: results.get(call.id) })) };
}

/** The workflow draft of a plan: read the users, summarize them and, when the plan writes, post the summary. */
export function draftPatches(plan, connectors) {
  const steps = [
    { kind: 'request', id: 'users', method: 'GET', connector_id: connectors.reads, path: plan.readPath },
    { kind: 'transform', id: 'summary', language: 'javascript',
      expression: 'const rows = input.scope.users.data || []; return { count: rows.length, text: rows.length + " users" };' },
    ...(plan.writePath ? [{ kind: 'request', id: 'post_summary', method: 'POST', connector_id: connectors.writes, path: plan.writePath,
      headers: { 'Content-Type': 'application/json' }, body: { text: '${scope.summary.data.text}' }, max_retries: 0,
      // The documented limit of a write whose body varies (workflow-authoring-boundaries.md).
      boundary: { variables: {}, max_body_bytes: 2000, max_calls: 1 } }] : []),
  ];
  return [
    { op: 'replace', path: '/name', value: plan.name },
    { op: 'add', path: '/slug', value: plan.slug },
    { op: 'add', path: '/description', value: plan.description },
    { op: 'add', path: '/goal', value: plan.goal },
    ...(plan.cron ? [{ op: 'add', path: '/trigger', value: { kind: 'schedule', cron: plan.cron, tz: 'UTC' } }] : []),
    ...steps.map(value => ({ op: 'add', path: '/steps/-', value })),
  ];
}

/** The refusal of a tool call: only the call's own envelope counts, not a hint nested in a successful result. */
export function refused(result) {
  const [envelope] = objectsIn(result);
  if (!envelope) return null;
  return envelope.ok === false || typeof (envelope.error_code ?? envelope.data?.error_code) === 'string' ? envelope : null;
}
const connectorId = (calls, slug) => calls.filter(call => call.name === 'find_connector')
  .flatMap(call => objectsIn(call.result)).find(row => row.slug === slug && typeof row.id === 'string')?.id ?? null;
/** The author's closing words. For `final_run_card_follows` the Engine tells the model to say that the card
 *  finishes the run; that status alone makes the author point to the card. Any other answer is quoted. */
export function relay(result) {
  const row = objectsIn(result).find(entry => typeof entry.message === 'string' || typeof entry.status === 'string');
  if (row?.status === 'final_run_card_follows') return 'It has not run. The final-run card in this chat finishes it.';
  return 'SubKit answered: ' + String(row?.message ?? row?.status ?? JSON.stringify(result ?? null)).slice(0, 600);
}

const STEPS = [
  (plan) => ['find_connector', { query: plan.reads }],
  (plan) => plan.writePath ? ['find_connector', { query: plan.writes }] : null,
  (plan, calls) => ['edit_workflow_patch', { patches: draftPatches(plan, { reads: connectorId(calls, plan.reads), writes: connectorId(calls, plan.writes) }) }],
  () => ['inspect_workflow_draft', {}],
  () => ['validate_draft', {}],
  () => ['dry_run_workflow', { input: {} }],
  (plan) => ['run_workflow', { workflow: plan.slug, input: {} }],
];

/** SubKit asks the model to judge a trial run against the goal: it passes when the trial produced the summary. */
export function judgement(prompt) {
  if (!/^Judge whether a workflow's previewed output/.test(prompt)) return null;
  const passes = /\b\d+ users\b/.test(prompt);
  return JSON.stringify(passes ? { reason: 'The trial run counted the users and shows the summary.', missing: [], verdict: 'passes' }
    : { reason: 'The trial run shows no summary of the users.', missing: ['summary of the users'], verdict: 'failed' });
}

/** The next move for one model request: `{ tool, args }` or `{ text }`. */
export function nextMove(turn, plans) {
  const { request, calls, tools } = turn;
  // Requests without tools: the judge of a trial run, or a title or suggestion for the chat.
  const verdict = judgement(turn.prompt);
  if (verdict) return { text: verdict };
  if (!tools.length) return { text: 'Synthetic workflow' };
  if (!request) return { text: 'I can help with that.' };
  const use = (tool, args) => tools.includes(tool) ? { tool, args } : { text: 'SubKit did not offer the tool ' + tool + '.' };
  const plan = plans.find(row => row.slug === request.plan.slug);
  if (request.kind === 'run') return calls.length ? { text: relay(calls.at(-1).result) } : use('run_workflow', { workflow: plan.slug, input: {} });
  const moves = STEPS.map(step => step(plan, calls)).filter(Boolean);
  if (calls.length >= moves.length) return { text: relay(calls.at(-1).result) };
  const last = calls.at(-1);
  if (last && refused(last.result)) return { text: 'SubKit refused ' + last.name + ': ' + JSON.stringify(refused(last.result)).slice(0, 600) };
  const [tool, args] = moves[calls.length];
  if (tool === 'edit_workflow_patch' && (!connectorId(calls, plan.reads) || (plan.writePath && !connectorId(calls, plan.writes))))
    return { text: 'SubKit did not list the connectors this workflow needs.' };
  return use(tool, args);
}
