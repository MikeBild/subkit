// QA-14479 audit journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.request(path, {as | key, method, body})  HTTP as a named principal ("owner" or "auditor")
//                                                   or with a credential issued inside the case; throws
//                                                   on a non-2xx answer
//   ports.probe(path, {as | key, method, body})    the same call, answering {status, code} instead of throwing
//   ports.wait(ms)                                 delay between readback polls
export const ids = [
  'auditor-identifies-used-api-key-after-rotation',
  'auditor-partitions-events-at-exact-utc-cutoff',
  'auditor-reopens-original-execution-caller-after-member-deactivation',
];
export const expected = [
  'After rotation, filters by the original and replacement key distinguish the two events and entry details identify the verified key and same user.',
  'An audit row at the exposed timestamp is excluded by ts_to at that exact UTC instant and appears only in the following window.',
  'Deactivating an active member preserves the successful execution and its stored caller when a different administrator reopens it.',
];

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const query = (path, filters) => path + '?' + new URLSearchParams(filters);
const sorted = values => [...values].sort();

function task(name) {
  const goal = 'Review a synthetic inventory tally.';
  return {
    name, goal, done_when: 'Report the tally', environment: 'dev',
    plan: { title: 'Review', goal, cancelled: false, completion_step_id: null, steps: [{
      id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null,
      criterion: { kind: 'assessment', description: 'Tally reviewed', result: null },
    }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
  };
}

// Polls a readback until it holds; audit entries may be written after the response.
async function until(ports, read, done, attempts = 20) {
  let value;
  for (let attempt = 0; attempt < attempts; attempt++) {
    value = await read();
    if (done(value)) return value;
    await ports.wait(250);
  }
  return value;
}

// An active person created by the owner, with a key the owner issues for them.
async function person(ports, name, role) {
  const user = await ports.request('/v1/identity/users', { as: 'owner', method: 'POST', body: {
    email: name + '@example.test', display_name: 'Synthetic ' + name, role,
  } });
  const key = await ports.request('/v1/identity/api-keys', { as: 'owner', method: 'POST', body: {
    owner_kind: 'user', owner_id: user.id, name: 'Synthetic ' + name + ' key',
  } });
  return { user, key };
}

const createdTasks = async (ports, taskIds) => {
  const rows = (await ports.request(query('/v1/audit-log', {
    action: 'task.created', resource_type: 'task', limit: '100',
  }), { as: 'auditor' })).items;
  return rows.filter(row => taskIds.includes(row.resource_id));
};
const stamp = entry => entry && ({ id: entry.id, ts: entry.ts, resource_id: entry.resource_id });
const attribution = entry => entry && ({
  id: entry.id, resource_id: entry.resource_id, actor_id: entry.actor_id,
  api_key_id: entry.api_key_id, access_type: entry.access_type,
});

async function rotation(ports) {
  const { request } = ports;
  const { user, key: original } = await person(ports, 'qa14479-key-holder', 'admin');
  const first = await request('/v1/tasks', { key: original.plaintext_key, method: 'POST', body: task('Synthetic task before rotation') });
  const rotated = await request('/v1/identity/api-keys/' + original.id + '/rotate', {
    key: original.plaintext_key, method: 'POST', body: { overlap_minutes: 1 },
  });
  await request('/v1/identity/api-keys/' + original.id, { as: 'owner', method: 'DELETE' });
  const revoked = await ports.probe('/v1/identity/whoami', { key: original.plaintext_key });
  const second = await request('/v1/tasks', { key: rotated.new.plaintext_key, method: 'POST', body: task('Synthetic task after rotation') });
  const taskIds = [first.id, second.id];
  const events = await until(ports, () => createdTasks(ports, taskIds), rows => rows.length >= 2);
  const scope = { action: 'task.created', resource_type: 'task', actor_id: user.id, limit: '100' };
  const byKey = async api_key_id => (await request(query('/v1/audit-log', { ...scope, api_key_id }), { as: 'auditor' }))
    .items.filter(row => taskIds.includes(row.resource_id)).map(row => row.resource_id);
  // Independent channel: each entry detail, opened by the auditor after the list queries.
  const details = [];
  for (const row of events) details.push(attribution(await request('/v1/audit-log/' + row.id, { as: 'auditor' })));
  return {
    user: user.id, keys: { original: original.id, replacement: rotated.new.id },
    tasks: { first: first.id, second: second.id }, revoked,
    byOriginal: await byKey(original.id), byReplacement: await byKey(rotated.new.id), details,
  };
}

async function cutoff(ports) {
  const { request } = ports;
  const earlier = await request('/v1/tasks', { as: 'owner', method: 'POST', body: task('Synthetic task in the earlier window') });
  // Keeps the two creation instants apart even at millisecond resolution.
  await ports.wait(50);
  const boundary = await request('/v1/tasks', { as: 'owner', method: 'POST', body: task('Synthetic boundary task') });
  const taskIds = [earlier.id, boundary.id];
  const events = await until(ports, () => createdTasks(ports, taskIds), rows => rows.length >= 2);
  const entryOf = id => events.find(row => row.resource_id === id);
  // The exposed timestamp comes from the independent entry detail, not from the list row.
  const detail = async id => entryOf(id) && stamp(await request('/v1/audit-log/' + entryOf(id).id, { as: 'auditor' }));
  const before = await detail(earlier.id), edge = await detail(boundary.id);
  const scope = { action: 'task.created', resource_type: 'task', limit: '100' };
  const window = async filters => (await request(query('/v1/audit-log', { ...scope, ...filters }), { as: 'auditor' }))
    .items.filter(row => taskIds.includes(row.resource_id)).map(row => row.id);
  const cut = edge?.ts;
  const afterCut = cut && new Date(Date.parse(cut) + 1).toISOString();
  return {
    tasks: { earlier: earlier.id, boundary: boundary.id },
    entries: { earlier: before ?? null, boundary: edge ?? null }, cutoff: cut ?? null,
    upTo: cut ? await window({ ts_to: cut }) : null,
    following: cut ? await window({ ts_from: cut }) : null,
    widened: afterCut ? await window({ ts_to: afterCut }) : null,
  };
}

async function deactivation(ports) {
  const { request } = ports;
  const { user: member, key: memberKey } = await person(ports, 'qa14479-original-caller', 'member');
  const created = { id: member.id, status: member.status };
  const started = await request('/v1/executions', { key: memberKey.plaintext_key, method: 'POST', body: {
    source: 'draft', name: 'Synthetic caller history', input: {},
    definition: { name: 'Synthetic caller history', steps: [
      { id: 'calculate', kind: 'transform', language: 'javascript', expression: 'return { total: 5 };' },
    ] },
  } });
  const path = '/v1/executions/' + started.execution_id;
  const summary = row => ({ id: row?.id ?? null, status: row?.status ?? null,
    principal_id: row?.caller?.principal_id ?? null, caller_kind: row?.caller?.kind ?? null });
  const before = summary(await request(path, { as: 'auditor' }));
  const accessBefore = await ports.probe('/v1/identity/whoami', { key: memberKey.plaintext_key });
  // The owner deactivates; the auditor, a different administrator, reopens the run afterwards.
  await request('/v1/identity/users/' + member.id, { as: 'owner', method: 'DELETE' });
  const accessAfter = await ports.probe('/v1/identity/whoami', { key: memberKey.plaintext_key });
  const after = summary(await request(path, { as: 'auditor' }));
  return {
    member: created, execution: started.execution_id,
    started: started.status, before, after, accessBefore, accessAfter,
  };
}

export async function exercise(index, ports) {
  return [rotation, cutoff, deactivation][index](ports);
}

function verdictOfRotation(seen) {
  const { original, replacement } = seen.keys;
  const { first, second } = seen.tasks;
  const problems = [];
  if (original === replacement) problems.push('the rotation returned the original key ID as the replacement');
  if (!same(seen.byOriginal, [first])) problems.push(`api_key_id=original returned [${seen.byOriginal}] instead of [${first}]`);
  if (!same(seen.byReplacement, [second])) problems.push(`api_key_id=replacement returned [${seen.byReplacement}] instead of [${second}]`);
  const detailOf = id => seen.details.find(row => row?.resource_id === id);
  for (const [label, id, key] of [['before rotation', first, original], ['after rotation', second, replacement]]) {
    const row = detailOf(id);
    if (!row) { problems.push(`no audit entry detail for the task ${label}`); continue; }
    if (row.api_key_id !== key) problems.push(`entry detail ${label} names key ${row.api_key_id} instead of ${key}`);
    if (row.actor_id !== seen.user) problems.push(`entry detail ${label} names actor ${row.actor_id} instead of ${seen.user}`);
    if (row.access_type !== 'api_key') problems.push(`entry detail ${label} has access type ${row.access_type}, not api_key`);
  }
  return problems;
}

function verdictOfCutoff(seen) {
  const { earlier, boundary } = seen.entries;
  if (!earlier || !boundary) return ['the audit log lacks the creation entry of one of the two tasks'];
  if (!seen.cutoff || Number.isNaN(Date.parse(seen.cutoff))) return [`the boundary entry exposes no UTC timestamp (${seen.cutoff})`];
  const problems = [];
  if (!(Date.parse(earlier.ts) < Date.parse(boundary.ts)))
    problems.push(`the earlier entry (${earlier.ts}) is not before the boundary entry (${boundary.ts})`);
  if (!same(seen.upTo, [earlier.id])) problems.push(`ts_to=${seen.cutoff} returned [${seen.upTo}] instead of only [${earlier.id}]`);
  if (!same(seen.following, [boundary.id])) problems.push(`ts_from=${seen.cutoff} returned [${seen.following}] instead of exactly [${boundary.id}] once`);
  if (!same(sorted(seen.widened ?? []), sorted([earlier.id, boundary.id])))
    problems.push(`ts_to one millisecond later returned [${seen.widened}] instead of both entries`);
  return problems;
}

function verdictOfDeactivation(seen) {
  const problems = [];
  if (seen.member.status !== 'active') problems.push(`the member started as ${seen.member.status}, not active`);
  if (seen.started !== 'succeeded') problems.push(`the run finished as ${seen.started}, not succeeded`);
  if (seen.before.status !== 'succeeded' || seen.before.principal_id !== seen.member.id)
    problems.push(`before deactivation the run reads ${JSON.stringify(seen.before)}, not a succeeded run of ${seen.member.id}`);
  if (seen.accessBefore.status !== 200) problems.push(`the member key answered ${seen.accessBefore.status} before deactivation`);
  if (seen.accessAfter.status !== 401) problems.push(`the deactivated member's key still answered ${seen.accessAfter.status}`);
  if (!same(seen.after, seen.before))
    problems.push(`the reopened run reads ${JSON.stringify(seen.after)} instead of ${JSON.stringify(seen.before)}`);
  return problems;
}

export function judge(index, observation) {
  const problems = [verdictOfRotation, verdictOfCutoff, verdictOfDeactivation][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
