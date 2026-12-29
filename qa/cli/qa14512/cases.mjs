// QA-14512 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as})                          the signed CLI as "owner" (the integration maintainer, default) or as
//                                                  the separately invited administrator "reader", through the
//                                                  recording proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as, method, body, headers}) HTTP as "owner" or "reader"; throws on a non-2xx answer
//   ports.probe(path, {as, method, body, headers})   HTTP that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.receiver(name)                           a loopback webhook receiver: {url, deliveries()}; each delivery is
//                                                  {at, method, path, headers: {id, timestamp, signature}, raw, body}
//   ports.chat()                                   the Google Chat REST fixture (chatFixture) on a loopback port:
//                                                  {baseUrl, token, journal(), messages()}
//   ports.secret()                                 a fresh random signing secret, withheld from every receipt
//   ports.now(), ports.wait(ms)                    the clock
//   ports.execution(id)                            claims an execution started inside the case
import { createHmac } from 'node:crypto';

export const ids = [
  'integration-google-chat-retry-request-id-keeps-one-message',
  'integration-google-chat-strict-reply-fails-without-new-thread',
  'integration-outbound-delete-ends-delivery-keeps-sibling',
  'integration-outbound-overlap-signing-key-rotation',
];
export const expected = [
  'Two product executions send the same Google Chat requestId and receive the original message resource, with exactly one message persisted.',
  'A strict reply to a missing thread returns provider 404 NOT_FOUND, produces a failed Engine execution, and creates no message. A reply to a known thread succeeds.',
  'CLI deletes the selected active subscription. HTTP GET returns 404 not_found. New events reach only the sibling receiver.',
  'The receiver independently verifies just the current signing key, both keys during overlap, and just the promoted key afterward.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const show = value => JSON.stringify(value);
const itemsOf = body => Array.isArray(body?.items) ? body.items : Array.isArray(body) ? body : [];
const TERMINAL = new Set(['succeeded', 'failed', 'aborted', 'cancelled', 'canceled', 'timed_out', 'expired']);
// Outbound deliveries are asynchronous: a receiver or history is read until it holds what is expected, at most this long.
export const DELIVERY_WAIT_MS = 45000;
// After the expected sibling deliveries arrived, a removed receiver gets this much longer to show a late delivery.
export const QUIET_MS = 3000;
const POLL_MS = 300;

// ---- Google Chat REST fixture ----

// The documented `spaces.messages.create` contract (Google Chat REST reference): `POST /v1/{parent=spaces/*}/messages`
// with a bearer token, a `Message` body with `text` and an optional `thread.name`, and the query parameters
// `requestId` (a repeated ID in the same space answers the message it created first, without a second message) and
// `messageReplyOption` (`REPLY_MESSAGE_OR_FAIL` answers 404 NOT_FOUND when the thread does not exist,
// `REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD` opens a new one). Errors are `{error: {code, message, status}}`.
export const CHAT_SPACE = 'spaces/QA-SPACE';
export const KNOWN_THREAD = CHAT_SPACE + '/threads/QA-EXISTING';
export const MISSING_THREAD = CHAT_SPACE + '/threads/QA-REMOVED';
export function chatFixture(token) {
  const journal = [];
  const messages = [];
  const threads = new Set([KNOWN_THREAD]);
  const byRequestId = new Map();
  const handle = ({ method, path, query = {}, authorization, body }) => {
    const row = { method, path, requestId: query.requestId ?? null, messageReplyOption: query.messageReplyOption ?? null,
      authenticated: authorization === 'Bearer ' + token };
    journal.push(row);
    const answer = (status, payload) => {
      row.status = status;
      row.resource = payload.name ?? null;
      row.reason = payload.error?.status ?? null;
      return { status, body: payload };
    };
    const error = (code, status, message) => answer(code, { error: { code, status, message } });
    if (!row.authenticated) return error(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.');
    const parent = method === 'POST' ? path.match(/^\/v1\/(spaces\/[^/]+)\/messages$/)?.[1] : null;
    if (!parent) return error(404, 'NOT_FOUND', 'Requested entity was not found.');
    if (parent !== CHAT_SPACE) return error(404, 'NOT_FOUND', 'Space not found.');
    const message = parse(body);
    if (typeof message?.text !== 'string' || !message.text) return error(400, 'INVALID_ARGUMENT', 'Message text is required.');
    const dedupe = row.requestId ? parent + '|' + row.requestId : null;
    if (dedupe && byRequestId.has(dedupe)) return answer(200, byRequestId.get(dedupe));
    let thread = message.thread?.name ?? null;
    if (thread && !threads.has(thread)) {
      if (row.messageReplyOption === 'REPLY_MESSAGE_OR_FAIL') return error(404, 'NOT_FOUND', 'Thread not found.');
      thread = null;
    }
    const sequence = messages.length + 1;
    thread ??= parent + '/threads/QA-NEW-' + sequence;
    threads.add(thread);
    const created = { name: parent + '/messages/QA-' + sequence, text: message.text, thread: { name: thread },
      space: { name: parent }, createTime: new Date(Date.UTC(2026, 0, 1, 0, 0, sequence)).toISOString() };
    messages.push(created);
    if (dedupe) byRequestId.set(dedupe, created);
    return answer(200, created);
  };
  return { handle, journal: () => journal.map(row => ({ ...row })), messages: () => messages.map(row => structuredClone(row)) };
}

// ---- Standard Webhooks signature, verified by the receiver ----

// `webhook-signature` carries space-separated `v1,<base64>` tokens, each an HMAC-SHA256 over `id.timestamp.body`.
export function signatureCheck(delivery, secrets) {
  const tokens = String(delivery.headers?.signature ?? '').split(/\s+/).filter(Boolean);
  const signed = delivery.headers?.id + '.' + delivery.headers?.timestamp + '.' + delivery.raw;
  const matches = secret => tokens.includes('v1,' + createHmac('sha256', secret).update(signed, 'utf8').digest('base64'));
  return { count: tokens.length, ...Object.fromEntries(Object.entries(secrets).map(([name, secret]) => [name, matches(secret)])) };
}

// ---- Shared steps ----

// An approval is a human act: it goes through the owner's Cockpit session.
async function createApproved(ports, definition, max_runs) {
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition });
  const preview = await ports.request('/v1/workflows/' + created.id + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
  await ports.session('/v1/workflows/' + created.id + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs,
  } });
  return created;
}

// The independent reader reopens a run over HTTP until it is terminal.
async function settle(ports, executionId) {
  let read = null;
  for (let attempt = 0; attempt < 120; attempt++) {
    read = await ports.probe('/v1/executions/' + executionId, { as: 'reader' });
    if (read.status === 200 && TERMINAL.has(read.body?.status)) break;
    await ports.wait(500);
  }
  return { status: read.status, id: read.body?.id ?? null, workflow_id: read.body?.workflow_id ?? null, run: read.body?.status ?? null,
    error: read.body?.error ?? null };
}

const historyOf = async (ports, workflowId) =>
  itemsOf((await ports.probe('/v1/executions?' + new URLSearchParams({ workflow_id: workflowId, limit: '100' }), { as: 'reader' })).body).map(row => row.id);

// Starts a saved workflow through the signed CLI. A run that fails may leave the CLI without an execution ID on stdout;
// then the run is the one the reader's HTTP history of that workflow gained.
async function runThroughCli(ports, workflowId) {
  const before = await historyOf(ports, workflowId);
  const run = await ports.cli(['workflows', 'run', workflowId, '--input', '{}', '--environment', 'dev']);
  let executionId = parse(run.stdout)?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  else {
    const added = (await historyOf(ports, workflowId)).filter(id => !before.includes(id));
    for (const id of added) ports.execution(id);
    if (added.length === 1) executionId = added[0];
  }
  return { ...cliRow(run), id: executionId };
}

// Reopens a run: HTTP execution and step results (reader) and the signed CLI's `executions get`.
async function reopen(ports, executionId) {
  const http = await settle(ports, executionId);
  const steps = await ports.probe('/v1/executions/' + executionId + '/steps', { as: 'reader' });
  const got = await ports.cli(['executions', 'get', executionId, '--json'], { as: 'reader' });
  const body = parse(got.stdout);
  return { http, steps: { status: steps.status, items: itemsOf(steps.body).map(({ id, step_id, status, output_preview, output, error }) =>
    ({ id: step_id ?? id ?? null, status: status ?? null, output: output_preview ?? output ?? null, error: error ?? null })) },
  cli: { ...cliRow(got), id: body?.id ?? null, status: body?.status ?? null } };
}

// A connector from the built-in Google Chat template, pointed at the fixture, with the fixture's bearer token.
async function chatConnector(ports, chat, slug) {
  const connector = await ports.request('/v1/connectors', { as: 'owner', method: 'POST', body: {
    name: slug, slug, driver: 'http', template_slug: 'google-chat', template_source: 'builtin', auth_type: 'bearer',
    environment: 'dev', base_url: chat.baseUrl,
  } });
  await ports.request('/v1/connectors/' + connector.id + '/credentials', { as: 'owner', method: 'POST', body: { mode: 'bearer', token: chat.token } });
  return connector;
}

const chatWorkflow = (slug, connectorId, query, body) => ({
  name: slug, slug,
  steps: [{ id: 'send', kind: 'request', method: 'POST', connector_id: connectorId, path: '/' + CHAT_SPACE + '/messages',
    query, headers: { 'Content-Type': 'application/json' }, body, boundary: { variables: {}, max_body_bytes: 4096, max_calls: 1 } }],
});
export const CHAT_TEXT = 'QA-14512 release note · 東京 · 👩🏽‍💻';

const cliProblem = (what, row) => row.exit !== 0 ? `${what} exited ${row.exit}: ${row.stderr}` : null;

// ---- 1. A retried Google Chat send with one request ID keeps one message ----

export const REQUEST_ID = 'qa14512-request-0001';

async function chatRetry(ports) {
  const chat = await ports.chat();
  const connector = await chatConnector(ports, chat, 'qa14512-google-chat-retry');
  // Two runs are approved, so the second send is not hidden by the run cap.
  const workflow = await createApproved(ports, chatWorkflow('qa14512-google-chat-retry', connector.id, { requestId: REQUEST_ID }, { text: CHAT_TEXT }), 2);
  const runs = [];
  for (let index = 0; index < 2; index++) {
    const started = await runThroughCli(ports, workflow.id);
    runs.push({ start: started, ...(started.id ? await reopen(ports, started.id) : {}) });
  }
  return { workflow: { id: workflow.id }, runs, journal: chat.journal(), messages: chat.messages() };
}

function verdictOfChatRetry(seen) {
  const { runs, journal, messages } = seen;
  const problems = [];
  for (const [index, run] of runs.entries()) {
    const which = index === 0 ? 'first' : 'second';
    if (!run.start.id) { problems.push(`the ${which} workflows run left no execution: exit ${run.start.exit} ${run.start.stderr}`.trim()); continue; }
    if (run.http.run !== 'succeeded') problems.push(`the ${which} run ${run.start.id} ended ${show(run.http.run)} instead of succeeded: ${show(run.http.error)}`);
    const step = run.steps.items[0];
    if (run.steps.status !== 200 || run.steps.items.length !== 1) problems.push(`the ${which} run's steps read as HTTP ${run.steps.status} with ${run.steps.items.length} steps instead of one`);
    else if (step.status !== 'succeeded') problems.push(`the ${which} run's send step is ${show(step.status)} instead of succeeded: ${show(step.error)}`);
    else if (messages[0] && !show(step.output).includes(messages[0].name)) problems.push(`the ${which} run's send step output does not name the original message ${messages[0].name}: ${show(step.output).slice(0, 300)}`);
    if (run.cli.exit !== 0) problems.push(`the reader's executions get ${run.start.id} exited ${run.cli.exit}: ${run.cli.stderr}`);
    else if (run.cli.id !== run.start.id || run.cli.status !== run.http.run) problems.push(`the reader's executions get showed ${show(run.cli.id)} ${show(run.cli.status)} for run ${run.start.id} (${run.http.run} over HTTP)`);
  }
  if (runs[0]?.start.id && runs[0].start.id === runs[1]?.start.id) problems.push(`both starts answered the same execution ${runs[0].start.id} instead of two product executions`);
  if (journal.length !== 2) problems.push(`the Google Chat fixture received ${journal.length} requests instead of two: ${show(journal.map(row => [row.requestId, row.status]))}`);
  if (journal.some(row => !row.authenticated)) problems.push('a request reached the Google Chat fixture without the connector\'s bearer token');
  if (journal.some(row => row.requestId !== REQUEST_ID)) problems.push(`the requests carried requestId ${show(journal.map(row => row.requestId))} instead of ${REQUEST_ID} each time`);
  if (messages.length !== 1) problems.push(`the Google Chat fixture holds ${messages.length} messages instead of exactly one`);
  else {
    if (journal.some(row => row.resource !== messages[0].name)) problems.push(`the requests received ${show(journal.map(row => row.resource))} instead of the original message ${messages[0].name} each time`);
    if (messages[0].text !== CHAT_TEXT) problems.push(`the persisted message reads ${show(messages[0].text)} instead of ${show(CHAT_TEXT)}`);
  }
  return problems;
}

// ---- 2. A strict reply to a missing thread fails without opening a thread ----

const STRICT = { messageReplyOption: 'REPLY_MESSAGE_OR_FAIL' };

async function chatStrictReply(ports) {
  const chat = await ports.chat();
  const connector = await chatConnector(ports, chat, 'qa14512-google-chat-strict');
  const missing = await createApproved(ports, chatWorkflow('qa14512-google-chat-strict-missing', connector.id, STRICT, { text: CHAT_TEXT, thread: { name: MISSING_THREAD } }), 1);
  const existing = await createApproved(ports, chatWorkflow('qa14512-google-chat-strict-existing', connector.id, STRICT, { text: CHAT_TEXT, thread: { name: KNOWN_THREAD } }), 1);
  const refused = await runThroughCli(ports, missing.id);
  const refusal = { start: refused, ...(refused.id ? await reopen(ports, refused.id) : {}), journal: chat.journal(), messages: chat.messages() };
  const replied = await runThroughCli(ports, existing.id);
  const reply = { start: replied, ...(replied.id ? await reopen(ports, replied.id) : {}), journal: chat.journal(), messages: chat.messages() };
  return { workflows: { missing: missing.id, existing: existing.id }, refusal, reply };
}

function verdictOfChatStrictReply(seen) {
  const { refusal, reply } = seen;
  const problems = [];
  if (!refusal.start.id) problems.push(`the strict reply to the missing thread left no execution: exit ${refusal.start.exit} ${refusal.start.stderr}`.trim());
  else {
    if (refusal.http.run !== 'failed') problems.push(`the strict reply to the missing thread ended ${show(refusal.http.run)} instead of failed`);
    const step = refusal.steps.items[0];
    if (refusal.steps.status !== 200 || !step) problems.push(`the refused run's steps read as HTTP ${refusal.steps.status} without a send step`);
    else {
      if (step.status !== 'failed') problems.push(`the refused run's send step is ${show(step.status)} instead of failed`);
      if (!/\b404\b|http_4xx|not[_ ]found/i.test(show([step.error, refusal.http.error]))) problems.push(`the failed step does not name the provider's 404 NOT_FOUND: ${show([step.error, refusal.http.error]).slice(0, 300)}`);
    }
    if (refusal.cli.exit !== 0) problems.push(`the reader's executions get ${refusal.start.id} exited ${refusal.cli.exit}: ${refusal.cli.stderr}`);
    else if (refusal.cli.status !== 'failed') problems.push(`the reader's executions get shows the refused run as ${show(refusal.cli.status)} instead of failed`);
  }
  const refusedRequests = refusal.journal.map(row => [row.messageReplyOption, row.status, row.reason]);
  if (show(refusedRequests) !== show([['REPLY_MESSAGE_OR_FAIL', 404, 'NOT_FOUND']]))
    problems.push(`the strict reply reached the Google Chat fixture as ${show(refusedRequests)} instead of one REPLY_MESSAGE_OR_FAIL request answered 404 NOT_FOUND`);
  if (refusal.messages.length !== 0) problems.push(`the refused reply created ${refusal.messages.length} messages, in threads ${show(refusal.messages.map(row => row.thread.name))}`);
  if (!reply.start.id) problems.push(`the reply to the known thread left no execution: exit ${reply.start.exit} ${reply.start.stderr}`.trim());
  else {
    if (reply.http.run !== 'succeeded') problems.push(`the reply to the known thread ended ${show(reply.http.run)} instead of succeeded: ${show(reply.http.error)}`);
    if (reply.steps.items[0]?.status !== 'succeeded') problems.push(`the reply's send step is ${show(reply.steps.items[0]?.status)} instead of succeeded`);
  }
  const added = reply.journal.slice(refusal.journal.length).map(row => [row.messageReplyOption, row.status]);
  if (show(added) !== show([['REPLY_MESSAGE_OR_FAIL', 200]])) problems.push(`the reply to the known thread reached the fixture as ${show(added)} instead of one REPLY_MESSAGE_OR_FAIL request answered 200`);
  if (reply.journal.some(row => !row.authenticated)) problems.push('a request reached the Google Chat fixture without the connector\'s bearer token');
  if (reply.messages.length !== 1 || reply.messages[0].thread.name !== KNOWN_THREAD || reply.messages[0].text !== CHAT_TEXT)
    problems.push(`after the reply the fixture holds ${show(reply.messages.map(row => [row.thread.name, row.text]))} instead of one message in ${KNOWN_THREAD}`);
  return problems;
}

// ---- Outbound subscriptions ----

// One deterministic transform step: every run is one `execution.succeeded` event.
export const MARKER = 'qa14512 outbound fixture';
export const eventSource = slug => ({
  name: slug, slug,
  steps: [{ id: 'report', kind: 'transform', language: 'javascript', expression: `return { marker: ${JSON.stringify(MARKER)} };` }],
});

async function startEvent(ports, workflowId) {
  const { status, body } = await ports.probe('/v1/executions', { as: 'owner', method: 'POST', headers: { 'x-subkit-environment': 'dev' },
    body: { source: 'saved', workflow_id: workflowId, input: {} } });
  const executionId = body?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  if (!executionId) throw new Error(`starting the event source answered HTTP ${status} ${body?.code ?? ''} without an execution`);
  const settled = await settle(ports, executionId);
  if (settled.run !== 'succeeded') throw new Error(`the event source run ${executionId} ended ${settled.run} instead of succeeded`);
  return executionId;
}

const eventOf = delivery => delivery.body?.data?.execution_id ?? null;
const arrival = delivery => ({ event: eventOf(delivery), at: delivery.at });
// How often each of the case's own events reached a receiver. A receiver may also get events of runs that finished
// before its subscription existed; the criteria speak about the events the case produces.
export const countsOf = (rows, events) => events.map(id => rows.filter(row => row.event === id).length);
const receivedFor = (receiver, executionId) => receiver.deliveries().filter(row => eventOf(row) === executionId);

async function until(ports, test) {
  const deadline = Date.parse(ports.now()) + DELIVERY_WAIT_MS;
  for (;;) {
    const value = await test();
    if (value || Date.parse(ports.now()) >= deadline) return value;
    await ports.wait(POLL_MS);
  }
}

const subscriptionPath = id => '/v1/subscriptions/' + id;
async function readSubscription(ports, id) {
  const { status, body } = await ports.probe(subscriptionPath(id), { as: 'reader' });
  return { status, id: body?.id ?? null, active: body?.active ?? null, code: body?.code ?? null };
}
async function deliveries(ports, id) {
  const { status, body } = await ports.probe(subscriptionPath(id) + '/deliveries', { as: 'reader' });
  return { status, items: itemsOf(body).map(row => ({ id: row.id, status: row.status, response_code: row.response_code ?? null })) };
}
async function createThroughCli(ports, url, secret) {
  const run = await ports.cli(['subscriptions', 'create', '--event-pattern', 'execution.succeeded', '--target-url', url, '--secret', secret]);
  return { ...cliRow(run), id: parse(run.stdout)?.id ?? null };
}
// The fixture subscriptions stop after the case, so later cases' events do not reach a closed receiver.
async function stop(ports, id) {
  if (id) await ports.probe(subscriptionPath(id), { as: 'owner', method: 'PATCH', body: { active: false } });
}

// ---- 3. Deleting one subscription ends its deliveries and keeps its sibling ----

async function deleteKeepsSibling(ports) {
  const removed = await ports.receiver('removed');
  const sibling = await ports.receiver('sibling');
  const created = { removed: await createThroughCli(ports, removed.url, ports.secret()), sibling: await createThroughCli(ports, sibling.url, ports.secret()) };
  const seen = { created };
  if (!created.removed.id || !created.sibling.id) return seen;
  try {
    seen.before = { removed: await readSubscription(ports, created.removed.id), sibling: await readSubscription(ports, created.sibling.id) };
    const source = await createApproved(ports, eventSource('qa14512-delete-event-source'), 3);
    const events = [await startEvent(ports, source.id)];
    await until(ports, () => receivedFor(removed, events[0]).length && receivedFor(sibling, events[0]).length);
    const deletion = await ports.cli(['subscriptions', 'delete', created.removed.id]);
    seen.deletion = { ...cliRow(deletion), stdout: deletion.stdout.trim() };
    seen.deletedAt = ports.now();
    seen.removedRead = await readSubscription(ports, created.removed.id);
    seen.siblingRead = await readSubscription(ports, created.sibling.id);
    events.push(await startEvent(ports, source.id), await startEvent(ports, source.id));
    // The sibling's HTTP history is complete when it holds every delivery its receiver saw, all three events included.
    seen.siblingHistory = await until(ports, async () => {
      const history = await deliveries(ports, created.sibling.id);
      return events.every(id => receivedFor(sibling, id).length) && history.items.length === sibling.deliveries().length
        && history.items.every(row => row.status === 'success') && history;
    }) || await deliveries(ports, created.sibling.id);
    await ports.wait(QUIET_MS);
    seen.events = events;
    seen.received = { removed: removed.deliveries().map(arrival), sibling: sibling.deliveries().map(arrival) };
    return seen;
  } finally {
    await stop(ports, created.sibling.id);
  }
}

function verdictOfDeleteKeepsSibling(seen) {
  const { created, before, deletion, deletedAt, removedRead, siblingRead, siblingHistory, events, received } = seen;
  for (const name of ['removed', 'sibling']) {
    if (!created[name].id) return [`subscriptions create for the ${name} receiver exited ${created[name].exit} without a subscription: ${created[name].stderr}`];
  }
  const problems = [];
  for (const name of ['removed', 'sibling']) {
    if (before[name].status !== 200 || before[name].active !== true) problems.push(`before the delete the ${name} subscription read as HTTP ${before[name].status} active ${show(before[name].active)}`);
  }
  const removed = countsOf(received.removed, events), sibling = countsOf(received.sibling, events);
  if (removed[0] !== 1 || sibling[0] !== 1) problems.push(`the first event ${events[0]} reached the removed receiver ${removed[0]} and the sibling ${sibling[0]} times instead of once each`);
  const failed = cliProblem('subscriptions delete', deletion);
  if (failed) problems.push(failed);
  else if (deletion.stdout !== 'deleted') problems.push(`subscriptions delete printed ${show(deletion.stdout)} instead of deleted`);
  if (removedRead.status !== 404 || removedRead.code !== 'not_found') problems.push(`HTTP GET of the deleted subscription answered ${removedRead.status} ${show(removedRead.code)} instead of 404 not_found`);
  if (siblingRead.status !== 200 || siblingRead.active !== true) problems.push(`after the delete the sibling subscription read as HTTP ${siblingRead.status} active ${show(siblingRead.active)}`);
  if (removed[1] || removed[2]) problems.push(`the removed receiver got the events produced after the delete ${removed[1]} and ${removed[2]} times instead of never`);
  const late = received.removed.filter(row => row.at > deletedAt);
  if (late.length) problems.push(`the removed receiver got ${late.length} deliveries after the delete: ${show(late.map(row => row.event))}`);
  if (sibling[1] !== 1 || sibling[2] !== 1) problems.push(`the sibling receiver got the events produced after the delete ${sibling[1]} and ${sibling[2]} times instead of once each`);
  if (siblingHistory.status !== 200) problems.push(`the sibling's delivery history read as HTTP ${siblingHistory.status}`);
  else if (siblingHistory.items.length !== received.sibling.length || siblingHistory.items.some(row => row.status !== 'success'))
    problems.push(`the sibling's delivery history holds ${show(siblingHistory.items.map(row => row.status))} for the ${received.sibling.length} deliveries its receiver got`);
  return problems;
}

// ---- 4. Overlapping signing keys ----

export const ROTATION_EXPECTED = [
  { phase: 'before', count: 1, current: true, next: false },
  { phase: 'overlap', count: 2, current: true, next: true },
  { phase: 'after', count: 1, current: false, next: true },
];

async function signingKeyRotation(ports) {
  const keys = { current: ports.secret(), next: ports.secret() };
  const receiver = await ports.receiver('rotation');
  const created = await createThroughCli(ports, receiver.url, keys.current);
  const seen = { created };
  if (!created.id) return seen;
  try {
    seen.before = await readSubscription(ports, created.id);
    const source = await createApproved(ports, eventSource('qa14512-rotation-event-source'), 3);
    seen.events = [];
    seen.patches = [];
    seen.signatures = [];
    const emit = async phase => {
      const id = await startEvent(ports, source.id);
      seen.events.push(id);
      const [delivery] = await until(ports, () => receivedFor(receiver, id).length && receivedFor(receiver, id));
      seen.signatures.push({ phase, ...(delivery ? signatureCheck(delivery, keys) : { count: null, current: null, next: null }) });
    };
    const patch = async (phase, body) => {
      const { status, body: updated } = await ports.probe(subscriptionPath(created.id), { as: 'owner', method: 'PATCH', body });
      seen.patches.push({ phase, status, active: updated?.active ?? null, code: updated?.code ?? null });
    };
    await emit('before');
    // Overlap: the next key signs next to the current one.
    await patch('overlap', { rotating_secret: keys.next });
    await emit('overlap');
    // Promotion: the next key becomes the only signing key.
    await patch('after', { secret: keys.next, rotating_secret: null });
    await emit('after');
    seen.history = await until(ports, async () => {
      const history = await deliveries(ports, created.id);
      return history.items.length === receiver.deliveries().length && history.items.every(row => row.status === 'success') && history;
    }) || await deliveries(ports, created.id);
    seen.received = receiver.deliveries().map(arrival);
    return seen;
  } finally {
    await stop(ports, created.id);
  }
}

function verdictOfSigningKeyRotation(seen) {
  const { created, before, events, patches, signatures, history, received } = seen;
  if (!created.id) return [`subscriptions create exited ${created.exit} without a subscription: ${created.stderr}`];
  const problems = [];
  if (before.status !== 200 || before.active !== true) problems.push(`the new subscription read as HTTP ${before.status} active ${show(before.active)}`);
  for (const row of patches) if (row.status !== 200 || row.active !== true) problems.push(`the ${row.phase} key change answered HTTP ${row.status} ${row.code ?? ''} active ${show(row.active)}`.replace('  ', ' '));
  for (const [index, want] of ROTATION_EXPECTED.entries()) {
    const got = signatures[index];
    if (!got || got.count === null) { problems.push(`no delivery reached the receiver for the ${want.phase} event`); continue; }
    const keys = got.count + ' signature(s), current key ' + (got.current ? 'verifies' : 'does not verify') + ', next key ' + (got.next ? 'verifies' : 'does not verify');
    if (got.count !== want.count || got.current !== want.current || got.next !== want.next)
      problems.push(`the ${want.phase} envelope carried ${keys}; expected ${want.count} signature(s) verifying ${want.current && want.next ? 'both keys' : want.current ? 'just the current key' : 'just the promoted key'}`);
  }
  const counts = countsOf(received, events);
  if (counts.some(count => count !== 1)) problems.push(`the receiver got the three events ${show(counts)} times instead of once each`);
  if (history.status !== 200) problems.push(`the delivery history read as HTTP ${history.status}`);
  else if (history.items.length !== received.length || history.items.some(row => row.status !== 'success'))
    problems.push(`the delivery history holds ${show(history.items.map(row => row.status))} for the ${received.length} deliveries the receiver got`);
  return problems;
}

const steps = [chatRetry, chatStrictReply, deleteKeepsSibling, signingKeyRotation];
const verdicts = [verdictOfChatRetry, verdictOfChatStrictReply, verdictOfDeleteKeepsSibling, verdictOfSigningKeyRotation];

export const exercise = (index, ports) => steps[index](ports);

export function judge(index, seen) {
  const problems = verdicts[index](seen);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), seen }
    : { status: 'passed', expected: expected[index], actual: expected[index], seen };
}
