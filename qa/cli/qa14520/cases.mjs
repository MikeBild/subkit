// QA-14520 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as, home})                    the signed CLI as "owner" (integration maintainer and on-call
//                                                  operator, default) or "member", through the recording proxy:
//                                                  {exit, stdout, stderr, calls}; `home` names a CLI home of its own
//   ports.request(path, {as, method, body, headers}) HTTP as "owner", "reader" (a separately invited administrator),
//                                                  "member" or "memberReader" (a second key of the member); throws on
//                                                  a non-2xx answer
//   ports.probe(path, {as, method, body, headers})   HTTP that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.receiver(name)                           a loopback webhook receiver: {url, answer(status), deliveries()};
//                                                  it answers 204 until `answer` switches it; each delivery is
//                                                  {at, status, body}
//   ports.secret()                                 a fresh random signing secret, withheld from every receipt
//   ports.now(), ports.wait(ms)                    the clock
//   ports.execution(id)                            claims an execution started inside the case

export const ids = [
  'maintainer-route-future-events-after-active-subscription-retarget',
  'member-manage-notification-inbox',
  'on-call-replay-selected-failed-outbound-delivery',
];
export const expected = [
  'The active subscription sends new matching events only to its new target. The independent subscription and the stored targets of earlier deliveries remain unchanged.',
  'Entries stay visible; the pause state and the read markers can be retrieved independently.',
  'After the receiver is restored, the CLI command replays the selected delivery attempt with the original event. An attempt that already succeeded remains unchanged.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const show = value => JSON.stringify(value);
const same = (left, right) => show(left) === show(right);
const itemsOf = body => Array.isArray(body?.items) ? body.items : [];
const TERMINAL = new Set(['succeeded', 'failed', 'aborted', 'cancelled', 'canceled', 'timed_out', 'expired']);
// Outbound deliveries and inbox entries are asynchronous: a channel is read until it holds what is expected, at most this long.
export const DELIVERY_WAIT_MS = 45000;
// After an expected delivery arrived, a receiver gets this much longer to show a delivery it must not get.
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

// One deterministic transform step: a run is one `execution.succeeded` or one `execution.failed` event.
const workflow = (slug, expression) => ({ name: slug, slug, steps: [{ id: 'report', kind: 'transform', language: 'javascript', expression }] });
export const succeedingSource = slug => workflow(slug, 'return { marker: "qa14520 outbound fixture" };');
export const failingSource = slug => workflow(slug, 'throw new Error("qa14520 inbox fixture");');

async function startEvent(ports, workflowId, wanted) {
  const { status, body } = await ports.probe('/v1/executions', { as: 'owner', method: 'POST', headers: { 'x-subkit-environment': 'dev' },
    body: { source: 'saved', workflow_id: workflowId, input: {} } });
  const id = body?.execution_id ?? null;
  if (!id) throw new Error(`starting the event source answered HTTP ${status} ${body?.code ?? ''} without an execution`);
  ports.execution(id);
  let run = null;
  for (let attempt = 0; attempt < 120; attempt++) {
    run = await ports.probe('/v1/executions/' + id, { as: 'reader' });
    if (run.status === 200 && TERMINAL.has(run.body?.status)) break;
    await ports.wait(500);
  }
  if (run.body?.status !== wanted) throw new Error(`the event source run ${id} ended ${run.body?.status ?? null} instead of ${wanted}`);
  return id;
}

async function until(ports, read, done) {
  const deadline = Date.parse(ports.now()) + DELIVERY_WAIT_MS;
  for (;;) {
    const value = await read();
    if (done(value) || Date.parse(ports.now()) >= deadline) return value;
    await ports.wait(POLL_MS);
  }
}

const eventOf = delivery => delivery.body?.data?.execution_id ?? null;
const receivedFor = (receiver, event) => receiver.deliveries().filter(row => eventOf(row) === event);
// How often each of the case's own events reached a receiver. A receiver may also get events of runs that finished
// before its subscription existed; the criteria speak about the events the case produces.
const countsOf = (receiver, events) => events.map(event => receivedFor(receiver, event).length);

const subscriptionPath = id => '/v1/subscriptions/' + id;
const subscriptionView = body => ({ id: body?.id ?? null, active: body?.active ?? null, event_pattern: body?.event_pattern ?? null, target_url: body?.target_url ?? null });
async function readSubscription(ports, id) {
  const { status, body } = await ports.probe(subscriptionPath(id), { as: 'reader' });
  return { status, ...subscriptionView(body) };
}
const DELIVERY_FIELDS = ['id', 'event_id', 'event_type', 'status', 'attempt_number', 'response_code', 'target_url', 'created_at'];
const deliveryRow = row => Object.fromEntries(DELIVERY_FIELDS.map(field => [field, row?.[field] ?? null]));
// The reader's independent HTTP delivery history.
async function history(ports, id) {
  const { status, body } = await ports.probe(subscriptionPath(id) + '/deliveries?limit=200', { as: 'reader' });
  return { status, items: itemsOf(body).map(deliveryRow) };
}
async function cliHistory(ports, id) {
  const run = await ports.cli(['subscriptions', 'deliveries', id, '--json']);
  const rows = parse(run.stdout);
  return { ...cliRow(run), items: Array.isArray(rows) ? rows.map(deliveryRow) : null };
}
async function createThroughCli(ports, url) {
  const run = await ports.cli(['subscriptions', 'create', '--event-pattern', 'execution.succeeded', '--target-url', url, '--secret', ports.secret()]);
  return { ...cliRow(run), id: parse(run.stdout)?.id ?? null };
}
// The fixture subscriptions stop after the case, so later cases' events do not reach a closed receiver.
async function stop(ports, id) {
  if (id) await ports.probe(subscriptionPath(id), { as: 'owner', method: 'PATCH', body: { active: false } });
}
const added = (before, after) => after.items.filter(row => !before.items.some(old => old.id === row.id));
// Every earlier row the later history no longer holds exactly as it was.
const altered = (before, after) => before.items.filter(old => !after.items.some(row => same(row, old)));

// ---- 1. Retarget an active subscription ----

async function retargetActive(ports) {
  const receivers = {};
  for (const name of ['previous', 'replacement', 'independent']) receivers[name] = await ports.receiver(name);
  const { previous, replacement, independent } = receivers;
  const created = { selected: await createThroughCli(ports, previous.url), independent: await createThroughCli(ports, independent.url) };
  const seen = { created, urls: { previous: previous.url, replacement: replacement.url, independent: independent.url } };
  try {
    if (!created.selected.id || !created.independent.id) return seen;
    const { selected: { id }, independent: { id: other } } = created;
    const source = await createApproved(ports, succeedingSource('qa14520-retarget-event-source'), 2);
    const histories = async () => ({ selected: await history(ports, id), independent: await history(ports, other) });
    // Every delivery a receiver got has its row in the history, so the snapshot is complete.
    const complete = read => read.selected.items.length === previous.deliveries().length + replacement.deliveries().length
      && read.independent.items.length === independent.deliveries().length;
    seen.events = [await startEvent(ports, source.id, 'succeeded')];
    seen.before = await until(ports, histories, read => receivedFor(previous, seen.events[0]).length && receivedFor(independent, seen.events[0]).length && complete(read));
    seen.subscriptionsBefore = { selected: await readSubscription(ports, id), independent: await readSubscription(ports, other) };
    const patched = await ports.cli(['subscriptions', 'patch', id, '--target-url', replacement.url]);
    seen.patch = { ...cliRow(patched), printed: subscriptionView(parse(patched.stdout)) };
    seen.subscriptionsAfter = { selected: await readSubscription(ports, id), independent: await readSubscription(ports, other) };
    seen.events.push(await startEvent(ports, source.id, 'succeeded'));
    await until(ports, () => null, () => receivedFor(independent, seen.events[1]).length && (receivedFor(replacement, seen.events[1]).length || receivedFor(previous, seen.events[1]).length));
    // A late copy to the previous target shows inside the quiet window.
    await ports.wait(QUIET_MS);
    seen.after = await until(ports, histories, complete);
    seen.cliAfter = await cliHistory(ports, id);
    seen.received = Object.fromEntries(Object.entries(receivers).map(([name, receiver]) => [name, countsOf(receiver, seen.events)]));
    return seen;
  } finally {
    await stop(ports, created.selected.id);
    await stop(ports, created.independent.id);
  }
}

function verdictOfRetarget({ created, urls, before, patch, subscriptionsBefore, subscriptionsAfter, after, cliAfter, received }) {
  for (const name of ['selected', 'independent'])
    if (!created[name].id) return [`subscriptions create for the ${name} subscription exited ${created[name].exit} without a subscription: ${created[name].stderr}`];
  const problems = [];
  const want = { previous: [1, 0], replacement: [0, 1], independent: [1, 1] };
  for (const [name, counts] of Object.entries(want))
    if (!same(received[name], counts)) problems.push(`the ${name} target got the events before and after the change ${show(received[name])} times instead of ${show(counts)}`);
  if (patch.exit !== 0) problems.push(`subscriptions patch --target-url exited ${patch.exit}: ${patch.stderr}`);
  else if (patch.printed.target_url !== urls.replacement) problems.push(`subscriptions patch printed the target ${show(patch.printed.target_url)} instead of the new one`);
  const wanted = { ...subscriptionsBefore.selected, target_url: urls.replacement };
  if (subscriptionsBefore.selected.active !== true) problems.push(`before the change the selected subscription read as ${show(subscriptionsBefore.selected)} over HTTP instead of active`);
  if (!same(subscriptionsAfter.selected, wanted)) problems.push(`after the change the selected subscription read as ${show(subscriptionsAfter.selected)} over HTTP instead of ${show(wanted)}`);
  if (!same(subscriptionsAfter.independent, subscriptionsBefore.independent)) problems.push(`the independent subscription changed from ${show(subscriptionsBefore.independent)} to ${show(subscriptionsAfter.independent)}`);
  const targets = { selected: [urls.previous, urls.replacement], independent: [urls.independent, urls.independent] };
  for (const [name, [oldTarget, newTarget]] of Object.entries(targets)) {
    if (before[name].status !== 200 || after[name].status !== 200) { problems.push(`the HTTP delivery history of the ${name} subscription read as HTTP ${before[name].status} and ${after[name].status}`); continue; }
    if (!before[name].items.length || before[name].items.some(row => row.target_url !== oldTarget)) problems.push(`before the change the ${name} history stored the targets ${show(before[name].items.map(row => row.target_url))} instead of ${show(oldTarget)}`);
    const changed = altered(before[name], after[name]);
    if (changed.length) problems.push(`the ${name} history changed the stored earlier deliveries ${show(changed.map(row => row.id))}: now ${show(changed.map(old => after[name].items.find(row => row.id === old.id) ?? null))}`);
    const fresh = added(before[name], after[name]);
    if (fresh.length !== 1 || fresh[0].target_url !== newTarget || fresh[0].status !== 'success')
      problems.push(`after the change the ${name} history gained ${show(fresh.map(row => [row.status, row.target_url]))} instead of one success to ${show(newTarget)}`);
  }
  if (cliAfter.exit !== 0 || !cliAfter.items) problems.push(`subscriptions deliveries --json exited ${cliAfter.exit} without a JSON list: ${cliAfter.stderr}`);
  else if (!same(cliAfter.items, after.selected.items)) problems.push('the CLI delivery history of the selected subscription differs from the HTTP history');
  return problems;
}

// ---- 2. Manage the notification inbox ----

const INBOX = '/v1/notifications/inbox';
const PAUSE = '/v1/identity/me/notification-pause';
export const PAUSE_MINUTES = 10;

async function manageInbox(ports) {
  const source = await createApproved(ports, failingSource('qa14520-inbox-event-source'), 3);
  const seen = { events: [], entries: [] };
  const inbox = async (query = '') => {
    const { status, body } = await ports.probe(INBOX + query, { as: 'memberReader' });
    return { status, unread_count: body?.unread_count ?? null, items: itemsOf(body).map(({ id, resource_id, read }) => ({ id, event: resource_id, read })) };
  };
  const pause = async () => {
    const { status, body } = await ports.probe(PAUSE, { as: 'memberReader' });
    return { status, paused: body?.paused ?? null, seconds: body?.until ? Math.round((Date.parse(body.until) - Date.parse(body.paused_at)) / 1000) : null };
  };
  // The case's own entries, as a list of event numbers (1, 2, 3), so other entries never change the verdict.
  const own = rows => rows.map(row => seen.entries.indexOf(row.id) + 1).filter(Boolean);
  const list = async (args, home) => {
    const run = await ports.cli(['notifications', 'inbox', 'list', ...args, '--json'], { as: 'member', home });
    const rows = parse(run.stdout);
    return { ...cliRow(run), own: Array.isArray(rows) ? own(rows) : null, total: Array.isArray(rows) ? rows.length : null };
  };
  const notify = async () => {
    const event = await startEvent(ports, source.id, 'failed');
    seen.events.push(event);
    const read = await until(ports, inbox, value => value.items.some(row => row.event === event));
    seen.entries.push(read.items.find(row => row.event === event)?.id ?? null);
  };
  let paused = false;
  try {
    seen.pauseBefore = await pause();
    await notify();
    seen.first = await list([]);
    paused = true;
    seen.pauseAnswer = (await ports.probe(PAUSE, { as: 'member', method: 'PUT', body: { mode: 'for', minutes: PAUSE_MINUTES } })).status;
    seen.pauseDuring = await pause();
    seen.existingDuringPause = await list(['--all']);
    await notify();
    seen.newDuringPause = await list([]);
    seen.resumeAnswer = (await ports.probe(PAUSE, { as: 'member', method: 'DELETE' })).status;
    paused = false;
    seen.pauseAfter = await pause();
    await notify();
    seen.newAfterResume = await list([]);
    const markers = async () => { const read = await inbox(); return { status: read.status, unread_count: read.unread_count, entries: seen.entries.map(id => read.items.find(row => row.id === id)?.read ?? null) }; };
    seen.unreadMarkers = await markers();
    const ack = await ports.cli(['notifications', 'inbox', 'ack', '--json'], { as: 'member' });
    seen.ack = { ...cliRow(ack), acked: parse(ack.stdout)?.acked ?? null };
    seen.readMarkers = await markers();
    seen.allAfterAck = await list(['--all']);
    seen.unreadAfterAck = await list(['--all', '--unread']);
    seen.unmark = await ports.probe(INBOX + '/unread', { as: 'member', method: 'POST', body: { ids: [seen.entries[1]] } }).then(({ status, body }) => ({ status, unmarked: body?.unmarked ?? null }));
    // A CLI home without a stored cursor shows that the marker lives in the workspace, not in the CLI.
    seen.unreadFresh = await list(['--all', '--unread'], 'member-fresh');
    seen.unreadHttp = own((await inbox('?unread_only=true')).items);
    seen.finalMarkers = await markers();
    return seen;
  } finally {
    if (paused) await ports.probe(PAUSE, { as: 'member', method: 'DELETE' });
  }
}

function verdictOfInbox(seen) {
  const problems = [];
  const missing = seen.entries.flatMap((id, index) => id === null ? [index + 1] : []);
  if (missing.length) problems.push(`the inbox never showed an entry for the events ${show(missing)} over HTTP`);
  const state = (label, read, paused) => {
    if (read.status !== 200 || read.paused !== paused) problems.push(`${label} the pause read as HTTP ${read.status} paused ${show(read.paused)} instead of ${paused}`);
  };
  state('before the pause', seen.pauseBefore, false);
  if (seen.pauseAnswer !== 200) problems.push(`pausing answered HTTP ${seen.pauseAnswer}`);
  state('during the pause', seen.pauseDuring, true);
  if (seen.pauseDuring.seconds !== PAUSE_MINUTES * 60) problems.push(`the pause lasts ${show(seen.pauseDuring.seconds)} seconds instead of ${PAUSE_MINUTES * 60}`);
  if (seen.resumeAnswer !== 200) problems.push(`resuming answered HTTP ${seen.resumeAnswer}`);
  state('after resuming', seen.pauseAfter, false);
  const lists = [
    ['first', 'the new entries before the pause', [1]],
    ['existingDuringPause', 'all entries during the pause', [1]],
    ['newDuringPause', 'the new entries during the pause', [2]],
    ['newAfterResume', 'the new entries after resuming', [3]],
    ['allAfterAck', 'all entries after the acknowledgement', [1, 2, 3]],
    ['unreadAfterAck', 'the unread entries after the acknowledgement', []],
    ['unreadFresh', 'the unread entries after marking entry 2 unread', [2]],
  ];
  for (const [field, label, want] of lists) {
    const got = seen[field];
    if (got.exit !== 0 || !got.own) problems.push(`the CLI list of ${label} exited ${got.exit} without a JSON list: ${got.stderr}`);
    else if (!same(got.own, want)) problems.push(`the CLI listed the entries ${show(got.own)} as ${label} instead of ${show(want)}`);
  }
  const markers = (label, read, want) => {
    if (read.status !== 200 || !same(read.entries, want)) problems.push(`${label} the read markers over HTTP were ${show(read.entries)} (HTTP ${read.status}) instead of ${show(want)}`);
  };
  markers('before the acknowledgement', seen.unreadMarkers, [false, false, false]);
  if (seen.ack.exit !== 0 || !(seen.ack.acked >= 3)) problems.push(`notifications inbox ack exited ${seen.ack.exit} with ${show(seen.ack.acked)} acknowledged entries instead of at least 3: ${seen.ack.stderr}`);
  markers('after the acknowledgement', seen.readMarkers, [true, true, true]);
  if (seen.readMarkers.unread_count !== 0) problems.push(`after the acknowledgement the HTTP unread count was ${show(seen.readMarkers.unread_count)} instead of 0`);
  if (seen.unmark.status !== 200 || seen.unmark.unmarked !== 1) problems.push(`marking entry 2 unread answered HTTP ${seen.unmark.status} with ${show(seen.unmark.unmarked)} entries instead of one`);
  markers('after marking entry 2 unread', seen.finalMarkers, [true, false, true]);
  if (!same(seen.unreadHttp, [2])) problems.push(`the HTTP unread filter listed the entries ${show(seen.unreadHttp)} instead of [2]`);
  return problems;
}

// ---- 3. Replay a selected failed delivery ----

async function replaySelected(ports) {
  const receiver = await ports.receiver('on-call');
  const created = await createThroughCli(ports, receiver.url);
  const seen = { created };
  if (!created.id) return seen;
  try {
    const source = await createApproved(ports, succeedingSource('qa14520-replay-event-source'), 2);
    const read = () => history(ports, created.id);
    const recorded = value => value.items.length === receiver.deliveries().length;
    const healthy = await startEvent(ports, source.id, 'succeeded');
    seen.healthy = await until(ports, read, value => receivedFor(receiver, healthy).length && recorded(value));
    receiver.answer(503);
    const failing = await startEvent(ports, source.id, 'succeeded');
    seen.outage = await until(ports, read, value => receivedFor(receiver, failing).length && recorded(value));
    seen.events = { healthy, failing };
    // The operator picks the failed attempt from the CLI history.
    seen.cliOutage = await cliHistory(ports, created.id);
    seen.selected = seen.cliOutage.items?.find(row => row.response_code === 503) ?? null;
    receiver.answer(204);
    if (!seen.selected) return seen;
    seen.replay = cliRow(await ports.cli(['subscriptions', 'replay', created.id, seen.selected.id]));
    const replays = () => receiver.deliveries().filter(row => row.body?.replay === true);
    await until(ports, read, value => replays().length && recorded(value));
    // A second replay shows inside the quiet window.
    await ports.wait(QUIET_MS);
    seen.after = await until(ports, read, recorded);
    const received = ({ status, body }) => ({ status, type: body?.type ?? null, data: body?.data ?? null, original_delivery_id: body?.original_delivery_id ?? null });
    seen.original = receivedFor(receiver, failing).filter(row => row.body?.replay !== true).map(received)[0] ?? null;
    seen.replayed = replays().map(received);
    seen.healthyDeliveries = receivedFor(receiver, healthy).length;
    return seen;
  } finally {
    await stop(ports, created.id);
  }
}

function verdictOfReplay({ created, events, healthy, outage, cliOutage, selected, replay, after, original, replayed, healthyDeliveries }) {
  if (!created.id) return [`subscriptions create exited ${created.exit} without a subscription: ${created.stderr}`];
  if (!cliOutage.items) return [`subscriptions deliveries --json exited ${cliOutage.exit} without a JSON list: ${cliOutage.stderr}`];
  const failed = added(healthy, outage);
  if (!selected) return [`the CLI delivery history shows no HTTP 503 attempt: ${show(cliOutage.items.map(row => row.response_code))}`];
  const problems = [];
  if (!healthy.items.length || healthy.items.some(row => row.status !== 'success')) problems.push(`before the outage the HTTP history held ${show(healthy.items.map(row => row.status))} instead of successes`);
  if (failed.length !== 1 || !same(failed[0], selected)) problems.push(`the CLI selected ${show(selected)} but the HTTP history recorded ${show(failed)} for the outage`);
  if (original?.status !== 503 || original.data?.execution_id !== events.failing) problems.push(`the receiver recorded ${show(original)} instead of the event answered with HTTP 503`);
  if (replay.exit !== 0) problems.push(`subscriptions replay exited ${replay.exit}: ${replay.stderr}`);
  if (replayed.length !== 1) problems.push(`the restored receiver got ${replayed.length} replays instead of one`);
  for (const row of replayed) {
    if (row.status !== 204) problems.push(`the replay was answered with HTTP ${row.status} instead of 204`);
    if (row.original_delivery_id !== selected.id) problems.push(`the replay names the delivery ${show(row.original_delivery_id)} instead of the selected ${show(selected.id)}`);
    if (row.type !== original?.type || !same(row.data, original?.data)) problems.push(`the replay carried ${show([row.type, row.data])} instead of the original event ${show([original?.type, original?.data])}`);
  }
  if (after.status !== 200) return [...problems, `after the replay the HTTP delivery history read as HTTP ${after.status}`];
  if (!added(outage, after).some(row => row.event_id === selected.event_id && row.status === 'success' && row.response_code === 204))
    problems.push(`after the replay the HTTP history gained ${show(added(outage, after))} instead of a success for the selected event`);
  const changed = altered(outage, after);
  if (changed.length) problems.push(`the replay changed the stored attempts ${show(changed.map(row => row.id))}: now ${show(changed.map(old => after.items.find(row => row.id === old.id) ?? null))}`);
  if (healthyDeliveries !== 1) problems.push(`the receiver got the already delivered event ${healthyDeliveries} times instead of once`);
  return problems;
}

const steps = [retargetActive, manageInbox, replaySelected];
const verdicts = [verdictOfRetarget, verdictOfInbox, verdictOfReplay];

export const exercise = (index, ports) => steps[index](ports);

export function judge(index, seen) {
  const problems = verdicts[index](seen);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), seen }
    : { status: 'passed', expected: expected[index], actual: expected[index], seen };
}
