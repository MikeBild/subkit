// QA-14507 cli journeys. `exercise` does I/O only through injected ports and records what it saw in each of the
// two workspaces; `judge` is the pure verdict against the catalog criterion.
//   ports.workspaces                                 the workspace names, ['primary', 'comparison']
//   ports.cli(args, {on, as})                        the signed CLI of member "collector" or "peer" in workspace
//                                                    `on`, each with their own key and CLI home, through the
//                                                    recording proxy: {exit, stdout, stderr, calls}
//   ports.request(path, {on, as, method, body})      HTTP as "owner" (the independent reader), "collector" or
//                                                    "peer"; throws on a non-2xx answer
//   ports.probe(path, {on, as, method, body})        HTTP that never throws: {status, body}
export const ids = [
  'intake-cli-default-selects-personal-category',
  'intake-cli-move-preserves-original-item',
];
export const expected = [
  "The changed personal default category determines the unfiltered intake CLI list. A second person's setting stays intact.",
  'The selected item appears in the target category under the same ID with its title and original unchanged. The neighbouring item stays where it was.',
];

// The same category names in both workspaces, so a leak between them would show up in a read.
export const CHOSEN = 'release-research';
export const OTHER = 'release-operations';
export const FROM = 'untriaged-project';
export const TO = 'reviewed-project';

const DEFAULT_PATH = '/v1/intake/default-category';
const ITEMS_PATH = '/v1/intake/items';

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const sorted = values => [...values].sort();
const same = (left, right) => JSON.stringify(sorted(left ?? [])) === JSON.stringify(sorted(right ?? []));
const show = value => JSON.stringify(value);
const itemsOf = body => Array.isArray(body?.items) ? body.items : [];
const idsOf = body => sorted(itemsOf(body).map(row => row.id));

// What a person compares on an item: identity, place, title and the immutable original.
export const view = item => item ? ({ id: item.id ?? null, category: item.category ?? null, title: item.title ?? null,
  original: item.original_snapshot ?? null, state: item.state ?? null, version: item.version ?? null }) : null;

// One CLI run as evidence: exit, the first stderr characters and the parsed JSON answer.
async function cliRun(ports, args, on, as) {
  const run = await ports.cli([...args, '--json'], { on, as });
  return { exit: run.exit, stderr: String(run.stderr ?? '').slice(0, 400), json: parse(run.stdout) };
}
const listed = run => ({ exit: run.exit, stderr: run.stderr, category: run.json?.category ?? null,
  ids: idsOf(run.json), titles: Object.fromEntries(itemsOf(run.json).map(row => [row.id, row.title ?? null])) });

// A member collects a synthetic note over HTTP (`POST /v1/intake/items`).
async function collect(ports, on, as, title, category) {
  const created = await ports.request(ITEMS_PATH, { on, as, method: 'POST', body: {
    title, body: 'Synthetic original ' + title, category, captured_at: new Date().toISOString(),
    client_request_id: crypto.randomUUID() } });
  return created.id;
}
const collection = async (ports, on, category) => {
  const { status, body } = await ports.probe(ITEMS_PATH + '?' + new URLSearchParams({ category, state: 'collected' }), { on, as: 'owner' });
  return { status, ids: idsOf(body) };
};
const detail = async (ports, on, id) => {
  const { status, body } = await ports.probe(ITEMS_PATH + '/' + id, { on, as: 'owner' });
  return { status, item: status === 200 ? view(body) : null };
};
const personalDefault = async (ports, on, as) => {
  const { status, body } = await ports.probe(DEFAULT_PATH, { on, as });
  return { status, category: body?.category ?? null };
};

async function exerciseDefault(ports, on) {
  // The starting default holds an item too: a list that ignored the change would show it.
  const baseline = await personalDefault(ports, on, 'collector');
  const decoyId = baseline.category && ![CHOSEN, OTHER].includes(baseline.category)
    ? await collect(ports, on, 'collector', 'Starting default note ' + on, baseline.category) : null;
  const chosenId = await collect(ports, on, 'collector', 'Chosen project note ' + on, CHOSEN);
  const peerId = await collect(ports, on, 'peer', 'Peer project note ' + on, OTHER);
  const peerSet = await cliRun(ports, ['intake', 'default', '--category', OTHER], on, 'peer');
  const collectorSet = await cliRun(ports, ['intake', 'default', '--category', CHOSEN], on, 'collector');
  const collectorList = listed(await cliRun(ports, ['intake', 'list'], on, 'collector'));
  const peerList = listed(await cliRun(ports, ['intake', 'list'], on, 'peer'));
  return {
    on, baseline, decoyId, chosenId, peerId,
    peerSet: { exit: peerSet.exit, stderr: peerSet.stderr, category: peerSet.json?.category ?? null },
    collectorSet: { exit: collectorSet.exit, stderr: collectorSet.stderr, category: collectorSet.json?.category ?? null },
    collectorList, peerList,
    collectorDefault: await personalDefault(ports, on, 'collector'),
    peerDefault: await personalDefault(ports, on, 'peer'),
    chosenHttp: await collection(ports, on, CHOSEN),
    otherHttp: await collection(ports, on, OTHER),
  };
}

async function exerciseMove(ports, on) {
  const itemId = await collect(ports, on, 'collector', 'Move original ' + on, FROM);
  const siblingId = await collect(ports, on, 'peer', 'Retain sibling ' + on, FROM);
  const before = await detail(ports, on, itemId);
  const siblingBefore = await detail(ports, on, siblingId);
  const move = await cliRun(ports, ['intake', 'move', '--item', itemId, '--category', TO], on, 'collector');
  // Read back from other sessions: the peer's own signed CLI and the owner over HTTP.
  return {
    on, itemId, siblingId, before, siblingBefore,
    move: { exit: move.exit, stderr: move.stderr, id: move.json?.id ?? null, category: move.json?.category ?? null },
    after: await detail(ports, on, itemId),
    siblingAfter: await detail(ports, on, siblingId),
    peerTarget: listed(await cliRun(ports, ['intake', 'list', '--category', TO], on, 'peer')),
    peerSource: listed(await cliRun(ports, ['intake', 'list', '--category', FROM], on, 'peer')),
    targetHttp: await collection(ports, on, TO),
    sourceHttp: await collection(ports, on, FROM),
  };
}

export async function exercise(index, ports) {
  const run = [exerciseDefault, exerciseMove][index];
  const workspaces = [];
  for (const on of ports.workspaces) workspaces.push(await run(ports, on));
  return { workspaces };
}

const cliFailure = (label, run) => run.exit !== 0 ? [`${label} exited ${run.exit}: ${run.stderr}`.trim()] : [];

function verdictOfDefault(row) {
  const problems = [];
  const at = text => `${row.on}: ${text}`;
  const dropped = row.decoyId ? ` (the item ${row.decoyId} in the starting default ${show(row.baseline.category)} must not appear)` : '';
  problems.push(...cliFailure(at('the peer’s `intake default --category ' + OTHER + '`'), row.peerSet));
  problems.push(...cliFailure(at('the collector’s `intake default --category ' + CHOSEN + '`'), row.collectorSet));
  problems.push(...cliFailure(at('the collector’s unfiltered `intake list`'), row.collectorList));
  problems.push(...cliFailure(at('the peer’s unfiltered `intake list`'), row.peerList));
  if (row.collectorList.exit === 0 && row.collectorList.category !== CHOSEN)
    problems.push(at(`the collector’s unfiltered intake list used category ${show(row.collectorList.category)} after they changed their default to ${show(CHOSEN)}`));
  if (row.collectorList.exit === 0 && !same(row.collectorList.ids, [row.chosenId]))
    problems.push(at(`the collector’s unfiltered intake list held ${show(row.collectorList.ids)}, expected only their item ${show([row.chosenId])}${dropped}`));
  if (row.peerList.exit === 0 && row.peerList.category !== OTHER)
    problems.push(at(`the peer’s unfiltered intake list used category ${show(row.peerList.category)} after the collector changed their own default, expected the peer’s ${show(OTHER)}`));
  if (row.peerList.exit === 0 && !same(row.peerList.ids, [row.peerId]))
    problems.push(at(`the peer’s unfiltered intake list held ${show(row.peerList.ids)}, expected only their item ${show([row.peerId])}`));
  if (row.collectorDefault.status !== 200 || row.collectorDefault.category !== CHOSEN)
    problems.push(at(`HTTP read the collector’s default as ${show(row.collectorDefault.category)} (HTTP ${row.collectorDefault.status}), expected ${show(CHOSEN)}`));
  if (row.peerDefault.status !== 200 || row.peerDefault.category !== OTHER)
    problems.push(at(`HTTP read the peer’s default as ${show(row.peerDefault.category)} (HTTP ${row.peerDefault.status}) after the collector’s change, expected ${show(OTHER)}`));
  if (row.chosenHttp.status !== 200 || !same(row.chosenHttp.ids, [row.chosenId]))
    problems.push(at(`the owner’s HTTP read of ${show(CHOSEN)} held ${show(row.chosenHttp.ids)} (HTTP ${row.chosenHttp.status}), expected ${show([row.chosenId])}`));
  if (row.otherHttp.status !== 200 || !same(row.otherHttp.ids, [row.peerId]))
    problems.push(at(`the owner’s HTTP read of ${show(OTHER)} held ${show(row.otherHttp.ids)} (HTTP ${row.otherHttp.status}), expected ${show([row.peerId])}`));
  return problems;
}

const unchanged = (left, right) => show(left) === show(right);

function verdictOfMove(row) {
  const problems = [];
  const at = text => `${row.on}: ${text}`;
  const { before, after, siblingBefore, siblingAfter } = row;
  if (before.status !== 200 || siblingBefore.status !== 200)
    problems.push(at(`the owner could not read the items before the move (HTTP ${before.status}, ${siblingBefore.status})`));
  problems.push(...cliFailure(at('`intake move --item ' + row.itemId + ' --category ' + TO + '`'), row.move));
  if (after.status !== 200) problems.push(at(`the owner’s HTTP read of the moved item answered HTTP ${after.status}`));
  else if (before.item) {
    if (after.item.id !== before.item.id) problems.push(at(`the moved item came back under ID ${show(after.item.id)}, expected ${show(before.item.id)}`));
    if (after.item.category !== TO) problems.push(at(`the moved item is in category ${show(after.item.category)}, expected ${show(TO)}`));
    if (after.item.title !== before.item.title) problems.push(at(`the moved item’s title changed from ${show(before.item.title)} to ${show(after.item.title)}`));
    if (!unchanged(after.item.original, before.item.original)) problems.push(at(`the moved item’s original changed from ${show(before.item.original)} to ${show(after.item.original)}`));
  }
  if (siblingAfter.status !== 200) problems.push(at(`the owner’s HTTP read of the neighbouring item answered HTTP ${siblingAfter.status}`));
  else if (siblingBefore.item && !unchanged(siblingAfter.item, siblingBefore.item))
    problems.push(at(`the neighbouring item changed from ${show(siblingBefore.item)} to ${show(siblingAfter.item)}`));
  problems.push(...cliFailure(at('the peer’s `intake list --category ' + TO + '`'), row.peerTarget));
  problems.push(...cliFailure(at('the peer’s `intake list --category ' + FROM + '`'), row.peerSource));
  if (row.peerTarget.exit === 0 && !same(row.peerTarget.ids, [row.itemId]))
    problems.push(at(`the peer’s CLI list of ${show(TO)} held ${show(row.peerTarget.ids)}, expected the moved item ${show([row.itemId])}`));
  if (row.peerTarget.exit === 0 && row.peerTarget.ids.includes(row.itemId) && before.item && row.peerTarget.titles[row.itemId] !== before.item.title)
    problems.push(at(`the peer’s CLI list of ${show(TO)} titled the moved item ${show(row.peerTarget.titles[row.itemId])}, expected ${show(before.item.title)}`));
  if (row.peerSource.exit === 0 && !same(row.peerSource.ids, [row.siblingId]))
    problems.push(at(`the peer’s CLI list of ${show(FROM)} held ${show(row.peerSource.ids)}, expected only the neighbouring item ${show([row.siblingId])}`));
  if (row.targetHttp.status !== 200 || !same(row.targetHttp.ids, [row.itemId]))
    problems.push(at(`the owner’s HTTP read of ${show(TO)} held ${show(row.targetHttp.ids)} (HTTP ${row.targetHttp.status}), expected ${show([row.itemId])}`));
  if (row.sourceHttp.status !== 200 || !same(row.sourceHttp.ids, [row.siblingId]))
    problems.push(at(`the owner’s HTTP read of ${show(FROM)} held ${show(row.sourceHttp.ids)} (HTTP ${row.sourceHttp.status}), expected only ${show([row.siblingId])}`));
  return problems;
}

// Item IDs a workspace created, and the IDs it saw in any list read.
const createdIn = row => [row.decoyId, row.chosenId, row.peerId, row.itemId, row.siblingId].filter(Boolean);
const seenIn = row => [row.collectorList, row.peerList, row.chosenHttp, row.otherHttp, row.peerTarget, row.peerSource,
  row.targetHttp, row.sourceHttp].filter(Boolean).flatMap(read => read.ids ?? []);

function verdictOfIsolation(workspaces) {
  const problems = [];
  for (const row of workspaces) for (const other of workspaces) {
    if (row === other) continue;
    const leaked = seenIn(row).filter(id => createdIn(other).includes(id));
    if (leaked.length) problems.push(`${row.on}: reads showed ${show(sorted(new Set(leaked)))} from the ${other.on} workspace`);
  }
  return problems;
}

export function judge(index, observation) {
  const workspaces = observation?.workspaces ?? [];
  const verdict = [verdictOfDefault, verdictOfMove][index];
  const problems = workspaces.length < 2 ? [`the journey ran in ${workspaces.length} workspace(s), expected two separate workspaces`] : [];
  problems.push(...workspaces.flatMap(row => verdict(row)), ...verdictOfIsolation(workspaces));
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
