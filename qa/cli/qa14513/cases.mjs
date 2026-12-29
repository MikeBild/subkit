// QA-14513 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as})                          the signed CLI as "owner" (the integration maintainer, default) or as
//                                                  the separately invited administrator "reader", through the
//                                                  recording proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as, method, body, headers}) HTTP as "owner" or "reader"; throws on a non-2xx answer
//   ports.probe(path, {as, method, body, headers})   HTTP that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.receiver(name)                           a loopback webhook receiver: {url, deliveries()}; each delivery is
//                                                  {at, method, path, headers: {id, timestamp, signature}, raw, body}
//   ports.secret()                                 a fresh random signing secret, withheld from every receipt
//   ports.now(), ports.wait(ms)                    the clock
//   ports.execution(id)                            claims an execution started inside the case

export const ids = [
  'integration-outbound-page-newest-deliveries-without-gaps',
  'integration-outbound-pause-and-resume-without-backfill',
];
export const expected = [
  'The signed CLI lists delivery history newest first. Pages of size two cover three deliveries exactly once, and the page after the end is empty.',
  'CLI pause suppresses new deliveries for that subscription. Resuming restores future delivery without replaying the paused event.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const show = value => JSON.stringify(value);
const itemsOf = body => Array.isArray(body?.items) ? body.items : Array.isArray(body) ? body : [];
const TERMINAL = new Set(['succeeded', 'failed', 'aborted', 'cancelled', 'canceled', 'timed_out', 'expired']);
// Outbound deliveries are asynchronous: a receiver or history is read until it holds what is expected, at most this long.
export const DELIVERY_WAIT_MS = 45000;
// After an expected delivery arrived (or while a subscription is paused), a receiver gets this much longer to show a
// delivery it must not get.
export const QUIET_MS = 3000;
const POLL_MS = 300;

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
  return read.body?.status ?? null;
}

// One deterministic transform step: every run is one `execution.succeeded` event.
export const MARKER = 'qa14513 outbound fixture';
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
  const run = await settle(ports, executionId);
  if (run !== 'succeeded') throw new Error(`the event source run ${executionId} ended ${run} instead of succeeded`);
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
// The reader's independent HTTP delivery history (`GET /v1/subscriptions/{id}/deliveries`, newest first).
const deliveryRow = row => ({ id: row?.id ?? null, status: row?.status ?? null, response_code: row?.response_code ?? null, created_at: row?.created_at ?? null });
async function deliveries(ports, id) {
  const { status, body } = await ports.probe(subscriptionPath(id) + '/deliveries?limit=200', { as: 'reader' });
  return { status, items: itemsOf(body).map(deliveryRow) };
}
async function createThroughCli(ports, url, secret) {
  const run = await ports.cli(['subscriptions', 'create', '--event-pattern', 'execution.succeeded', '--target-url', url, '--secret', secret]);
  return { ...cliRow(run), id: parse(run.stdout)?.id ?? null };
}
// The fixture subscriptions stop after the case, so later cases' events do not reach a closed receiver.
async function stop(ports, id) {
  if (id) await ports.probe(subscriptionPath(id), { as: 'owner', method: 'PATCH', body: { active: false } });
}
const confirmed = (history, count) => history.status === 200 && history.items.length >= count && history.items.every(row => row.status === 'success');

// ---- 1. The signed CLI pages delivery history newest first without gaps ----

export const PAGE_SIZE = 2;
export const PAGE_EVENTS = 3;
// Offsets of pages of size two until the end, then the offset right after the end: 0, 2, 3 for three deliveries.
export const offsetsFor = total => [...Array.from({ length: Math.ceil(total / PAGE_SIZE) }, (_, page) => page * PAGE_SIZE), total];

async function pageNewestFirst(ports) {
  const receiver = await ports.receiver('history');
  const created = await createThroughCli(ports, receiver.url, ports.secret());
  const seen = { created };
  if (!created.id) return seen;
  try {
    const source = await createApproved(ports, eventSource('qa14513-page-event-source'), PAGE_EVENTS);
    seen.events = [];
    seen.produced = [];
    for (let index = 0; index < PAGE_EVENTS; index++) {
      const before = (await deliveries(ports, created.id)).items.map(row => row.id);
      const id = await startEvent(ports, source.id);
      seen.events.push(id);
      // A delivery is confirmed when the receiver got the event and the reader's history holds it as a success.
      const history = await until(ports, async () => {
        const read = await deliveries(ports, created.id);
        return receivedFor(receiver, id).length && confirmed(read, before.length + 1) && read;
      }) || await deliveries(ports, created.id);
      seen.produced.push({ event: id, added: history.items.filter(row => !before.includes(row.id)).map(row => row.id) });
    }
    await ports.wait(QUIET_MS);
    seen.history = await deliveries(ports, created.id);
    seen.pages = [];
    for (const offset of offsetsFor(seen.history.items.length)) {
      const run = await ports.cli(['subscriptions', 'deliveries', created.id, '--limit', String(PAGE_SIZE), '--offset', String(offset), '--json']);
      const rows = parse(run.stdout);
      seen.pages.push({ offset, ...cliRow(run), rows: Array.isArray(rows) ? rows.map(deliveryRow) : null });
    }
    seen.received = receiver.deliveries().map(arrival);
    return seen;
  } finally {
    await stop(ports, created.id);
  }
}

function verdictOfPageNewestFirst(seen) {
  const { created, events, produced, history, pages, received } = seen;
  if (!created.id) return [`subscriptions create exited ${created.exit} without a subscription: ${created.stderr}`];
  const problems = [];
  const counts = countsOf(received, events);
  if (counts.some(count => count !== 1)) problems.push(`the receiver got the three events ${show(counts)} times instead of once each`);
  for (const [index, step] of produced.entries())
    if (step.added.length !== 1) problems.push(`the HTTP delivery history gained ${step.added.length} confirmed rows for event ${index + 1} instead of one`);
  if (history.status !== 200) return [...problems, `the reader's HTTP delivery history read as HTTP ${history.status}`];
  const own = produced.map(step => step.added[0]).filter(Boolean);
  // Newest first, independent of the CLI: the reader's HTTP history lists event 3, 2, 1 in that order.
  const order = own.map(id => history.items.findIndex(row => row.id === id));
  if (order.some(position => position < 0) || order.some((position, index) => index && position >= order[index - 1]))
    problems.push(`the reader's HTTP delivery history does not list the three deliveries newest first: positions ${show(order)} for events 1, 2, 3`);
  for (const page of pages) {
    if (page.exit !== 0 || !page.rows) { problems.push(`subscriptions deliveries --limit ${PAGE_SIZE} --offset ${page.offset} --json exited ${page.exit} without a JSON list: ${page.stderr}`); continue; }
    if (page.rows.length > PAGE_SIZE) problems.push(`the page at offset ${page.offset} holds ${page.rows.length} deliveries instead of at most ${PAGE_SIZE}`);
  }
  if (problems.some(problem => problem.startsWith('subscriptions deliveries'))) return problems;
  const listed = pages.flatMap(page => page.rows);
  const last = pages.at(-1);
  if (last.rows.length) problems.push(`the page after the end (offset ${last.offset}) lists ${show(last.rows.map(row => row.id))} instead of nothing`);
  const sizes = pages.map(page => page.rows.length);
  const want = offsetsFor(history.items.length).map(offset => Math.min(PAGE_SIZE, Math.max(0, history.items.length - offset)));
  if (show(sizes) !== show(want)) problems.push(`the CLI pages at offsets ${show(pages.map(page => page.offset))} hold ${show(sizes)} deliveries instead of ${show(want)}`);
  for (const [index, id] of own.entries()) {
    const times = listed.filter(row => row.id === id).length;
    if (times !== 1) problems.push(`the CLI pages list the delivery of event ${index + 1} ${times} times instead of exactly once`);
  }
  if (show(listed.map(row => row.id)) !== show(history.items.map(row => row.id)))
    problems.push(`the CLI pages list ${show(listed.map(row => row.id))} instead of the HTTP history ${show(history.items.map(row => row.id))}`);
  const dates = listed.map(row => row.created_at);
  if (dates.some((at, index) => index && !(at <= dates[index - 1]))) problems.push(`the CLI pages are not newest first: created_at ${show(dates)}`);
  if (listed.some(row => row.status !== 'success')) problems.push(`the CLI pages show the statuses ${show(listed.map(row => row.status))} instead of success for each confirmed delivery`);
  return problems;
}

// ---- 2. Pause and resume without backfill ----

async function pauseAndResume(ports) {
  const paused = await ports.receiver('paused');
  const control = await ports.receiver('control');
  const created = { paused: await createThroughCli(ports, paused.url, ports.secret()), control: await createThroughCli(ports, control.url, ports.secret()) };
  const seen = { created };
  if (!created.paused.id || !created.control.id) return seen;
  try {
    const source = await createApproved(ports, eventSource('qa14513-pause-event-source'), 3);
    seen.events = [];
    seen.switches = [];
    const emit = async waitForPaused => {
      const id = await startEvent(ports, source.id);
      seen.events.push(id);
      // The control subscription shows that the event was fanned out; the paused one gets the same window.
      await until(ports, () => receivedFor(control, id).length && (!waitForPaused || receivedFor(paused, id).length));
      return id;
    };
    // Pause or resume through the signed CLI; the reader reads the state back over HTTP.
    const toggle = async active => {
      const run = await ports.cli(['subscriptions', 'patch', created.paused.id, '--active', String(active)]);
      seen.switches.push({ requested: active, ...cliRow(run), cli: parse(run.stdout)?.active ?? null, at: ports.now(), http: await readSubscription(ports, created.paused.id) });
    };
    await emit(true);
    seen.established = await until(ports, async () => { const read = await deliveries(ports, created.paused.id); return confirmed(read, 1) && read; }) || await deliveries(ports, created.paused.id);
    await toggle(false);
    await emit(false);
    await ports.wait(QUIET_MS);
    seen.whilePaused = await deliveries(ports, created.paused.id);
    await toggle(true);
    await emit(true);
    // The resumed subscription is judged after a quiet window, so a late replay of the paused event shows.
    await ports.wait(QUIET_MS);
    seen.afterResume = await until(ports, async () => {
      const read = await deliveries(ports, created.paused.id);
      return read.status === 200 && read.items.length === paused.deliveries().length && read.items.every(row => row.status === 'success') && read;
    }) || await deliveries(ports, created.paused.id);
    seen.controlHistory = await deliveries(ports, created.control.id);
    seen.received = { paused: paused.deliveries().map(arrival), control: control.deliveries().map(arrival) };
    return seen;
  } finally {
    await stop(ports, created.paused.id);
    await stop(ports, created.control.id);
  }
}

function verdictOfPauseAndResume(seen) {
  const { created, events, switches, established, whilePaused, afterResume, received } = seen;
  for (const name of ['paused', 'control']) {
    if (!created[name].id) return [`subscriptions create for the ${name} receiver exited ${created[name].exit} without a subscription: ${created[name].stderr}`];
  }
  const problems = [];
  const target = countsOf(received.paused, events), control = countsOf(received.control, events);
  if (show(control) !== show([1, 1, 1])) problems.push(`the control receiver got the three events ${show(control)} times instead of once each, so the events were not fanned out as expected`);
  if (target[0] !== 1) problems.push(`the established subscription got the event before the pause ${target[0]} times instead of once`);
  if (!confirmed(established, 1)) problems.push(`before the pause the reader's HTTP delivery history read as HTTP ${established.status} with ${show(established.items.map(row => row.status))}`);
  for (const row of switches) {
    const what = row.requested ? 'resume' : 'pause';
    if (row.exit !== 0) problems.push(`the CLI ${what} (subscriptions patch --active ${row.requested}) exited ${row.exit}: ${row.stderr}`);
    else if (row.cli !== row.requested) problems.push(`the CLI ${what} printed active ${show(row.cli)} instead of ${row.requested}`);
    if (row.http.status !== 200 || row.http.active !== row.requested) problems.push(`after the CLI ${what} the reader's HTTP GET showed HTTP ${row.http.status} active ${show(row.http.active)} instead of ${row.requested}`);
  }
  if (target[1] !== 0) problems.push(`the paused subscription received the control event ${target[1]} times instead of never`);
  const [pausedAt, resumedAt] = [switches[0]?.at, switches[1]?.at];
  const duringPause = received.paused.filter(row => pausedAt && row.at > pausedAt && (!resumedAt || row.at < resumedAt));
  if (duringPause.length) problems.push(`the paused receiver got ${duringPause.length} deliveries while the subscription was paused: ${show(duringPause.map(row => row.event))}`);
  if (whilePaused.status !== 200) problems.push(`while paused the reader's HTTP delivery history read as HTTP ${whilePaused.status}`);
  else if (established.status === 200 && whilePaused.items.length !== established.items.length)
    problems.push(`while paused the reader's HTTP delivery history grew from ${established.items.length} to ${whilePaused.items.length} rows`);
  if (target[2] !== 1) problems.push(`after resuming the subscription got the third event ${target[2]} times instead of once`);
  if (afterResume.status !== 200) problems.push(`after resuming the reader's HTTP delivery history read as HTTP ${afterResume.status}`);
  else {
    if (whilePaused.status === 200 && afterResume.items.length !== whilePaused.items.length + 1)
      problems.push(`after resuming the reader's HTTP delivery history grew from ${whilePaused.items.length} to ${afterResume.items.length} rows instead of by the one new delivery`);
    if (afterResume.items.length !== received.paused.length || afterResume.items.some(row => row.status !== 'success'))
      problems.push(`after resuming the HTTP delivery history holds ${show(afterResume.items.map(row => row.status))} for the ${received.paused.length} deliveries the receiver got`);
  }
  return problems;
}

const steps = [pageNewestFirst, pauseAndResume];
const verdicts = [verdictOfPageNewestFirst, verdictOfPauseAndResume];

export const exercise = (index, ports) => steps[index](ports);

export function judge(index, seen) {
  const problems = verdicts[index](seen);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), seen }
    : { status: 'passed', expected: expected[index], actual: expected[index], seen };
}
