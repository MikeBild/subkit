// QA-14483 audit journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.request(path, {as | key, method, body})  HTTP as a named principal ("owner" or "auditor")
//                                                   or with a credential issued inside the case; throws
//                                                   on a non-2xx answer
//   ports.session(path, {method, body})             HTTP from the owner's signed-in browser session
//                                                   (cookie and CSRF token); throws on a non-2xx answer
//   ports.wait(ms)                                  delay between readback polls
export const ids = [
  'auditor-scopes-mixed-resource-category-to-selected-types',
  'auditor-traces-api-origin-through-queue-execution',
];
export const expected = [
  'A multi-type audit query returns the union of task and API key changes, excluding the control user record written by the same actor.',
  'The asynchronous API run retains API origin and records queue as its immediate terminal execution source. The synchronous control has API as its immediate source.',
];

export const selectedTypes = ['task', 'api_key'];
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
async function until(ports, read, done, attempts = 40) {
  let value;
  for (let attempt = 0; attempt < attempts; attempt++) {
    value = await read();
    if (done(value)) return value;
    await ports.wait(250);
  }
  return value;
}

const row = entry => entry && ({
  id: entry.id, action: entry.action, resource_type: entry.resource_type,
  resource_id: entry.resource_id, actor_id: entry.actor_id, ts: entry.ts,
});
const sources = entry => entry && ({
  id: entry.id, resource_id: entry.resource_id,
  origin_source: entry.origin_source ?? null, execution_source: entry.execution_source ?? null,
});

async function mixedTypes(ports) {
  const { request } = ports;
  // A fresh administrator is the actor, so the actor filter isolates this case's own records.
  const actor = await request('/v1/identity/users', { as: 'owner', method: 'POST', body: {
    email: 'qa14483-mixed-actor@example.test', display_name: 'Synthetic mixed-type actor', role: 'admin',
  } });
  const original = await request('/v1/identity/api-keys', { as: 'owner', method: 'POST', body: {
    owner_kind: 'user', owner_id: actor.id, name: 'Synthetic mixed-type key',
  } });
  const first = await request('/v1/tasks', { key: original.plaintext_key, method: 'POST', body: task('Synthetic first mixed-type task') });
  const second = await request('/v1/tasks', { key: original.plaintext_key, method: 'POST', body: task('Synthetic second mixed-type task') });
  const rotated = await request('/v1/identity/api-keys/' + original.id + '/rotate', {
    key: original.plaintext_key, method: 'POST', body: { overlap_minutes: 1 },
  });
  // The control: a user record written by the same actor in the same window.
  const control = await request('/v1/identity/users', { key: rotated.new.plaintext_key, method: 'POST', body: {
    email: 'qa14483-control-user@example.test', display_name: 'Synthetic control user', role: 'member',
  } });
  const byActor = filters => request(query('/v1/audit-log', { actor_id: actor.id, limit: '500', ...filters }), { as: 'auditor' });
  const fixtures = { task: [first.id, second.id], api_key: [original.id], user: [control.id] };
  const of = (rows, type, action) => rows.find(entry => entry.resource_type === type && entry.action === action
    && fixtures[type].includes(entry.resource_id));
  const recorded = rows => rows.filter(entry => entry.action === 'task.created' && fixtures.task.includes(entry.resource_id)).length === 2
    && of(rows, 'api_key', 'api_key.rotated') && of(rows, 'user', 'user.created');
  const listed = (await until(ports, async () => (await byActor({})).items, recorded)).filter(Boolean);
  const anchors = [...listed.filter(entry => entry.action === 'task.created' && fixtures.task.includes(entry.resource_id)),
    of(listed, 'api_key', 'api_key.rotated'), of(listed, 'user', 'user.created')].filter(Boolean);
  // Independent channel: every anchor entry is reopened as its own detail by the auditor.
  const details = [];
  for (const entry of anchors) details.push(row(await request('/v1/audit-log/' + entry.id, { as: 'auditor' })));
  const instants = details.map(entry => Date.parse(entry.ts)).filter(Number.isFinite);
  const window = instants.length ? {
    ts_from: new Date(Math.min(...instants)).toISOString(),
    ts_to: new Date(Math.max(...instants) + 1).toISOString(),
  } : {};
  const unfiltered = (await byActor(window)).items.map(row);
  const selected = (await byActor({ ...window, resource_types: selectedTypes.join(',') })).items.map(row);
  return {
    actor: actor.id, fixtures, window, details, unfiltered, selected,
    control: details.find(entry => entry.resource_type === 'user')?.id ?? null,
  };
}

async function queueOrigin(ports) {
  const { request, session } = ports;
  const draft = await request('/v1/workflows/drafts', { as: 'owner', method: 'POST', body: { definition: {
    name: 'Synthetic queue attribution', slug: 'qa14483-queue-attribution',
    steps: [{ id: 'calculate', kind: 'transform', language: 'javascript', expression: 'return { total: 5 };' }],
  } } });
  const workflow = '/v1/workflows/' + draft.workflow_id;
  const preview = await request(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev', { as: 'owner' });
  // Granting an execution authority is a human-browser operation.
  const grant = await session(workflow + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: draft.version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    ...preview.suggested_bounds, max_runs: 4, activation: { expected_current_version_id: null },
  } });
  const launch = async => request('/v1/executions', { as: 'owner', method: 'POST', body: {
    source: 'saved', workflow_id: draft.workflow_id, execution_authority_id: grant.id, input: {}, async,
    idempotency_key: async ? 'qa14483-queue-target' : 'qa14483-sync-control',
  } });
  const control = await launch(false);
  const target = await launch(true);
  const run = id => request('/v1/executions/' + id, { as: 'auditor' });
  const terminal = value => !['queued', 'running', 'pending'].includes(value?.status);
  const targetRun = await until(ports, () => run(target.execution_id), terminal, 80);
  const controlRun = await run(control.execution_id);
  const runIds = [control.execution_id, target.execution_id];
  const scope = { action: 'execution.completed', workflow_id: draft.workflow_id, limit: '100' };
  const completions = (await until(ports,
    async () => (await request(query('/v1/audit-log', scope), { as: 'auditor' })).items,
    rows => runIds.every(id => rows.some(entry => entry.resource_id === id)))).filter(entry => runIds.includes(entry.resource_id));
  const entryOf = id => completions.find(entry => entry.resource_id === id);
  const detail = async id => entryOf(id) ? sources(await request('/v1/audit-log/' + entryOf(id).id, { as: 'auditor' })) : null;
  const combined = (await request(query('/v1/audit-log', { ...scope, origin_source: 'api', execution_source: 'queue' }), { as: 'auditor' }))
    .items.map(entry => entry.id);
  return {
    runs: { control: control.execution_id, target: target.execution_id },
    admitted: { control: control.status, target: target.status },
    statuses: { control: controlRun.status, target: targetRun.status },
    entries: { control: await detail(control.execution_id), target: await detail(target.execution_id) },
    listed: completions.map(sources), combined,
  };
}

export async function exercise(index, ports) {
  return [mixedTypes, queueOrigin][index](ports);
}

function verdictOfMixedTypes(seen) {
  const problems = [];
  const detail = (type, id) => seen.details.find(entry => entry.resource_type === type && entry.resource_id === id);
  for (const id of seen.fixtures.task) if (!detail('task', id)) problems.push(`no task.created entry for task ${id}`);
  if (!detail('api_key', seen.fixtures.api_key[0])) problems.push('no api_key.rotated entry for the rotated key');
  if (!seen.control) return [...problems, 'no user.created entry for the control user'];
  for (const entry of seen.details)
    if (entry.actor_id !== seen.actor) problems.push(`entry detail ${entry.id} names actor ${entry.actor_id} instead of ${seen.actor}`);
  const unfiltered = seen.unfiltered.map(entry => entry.id);
  if (!unfiltered.includes(seen.control)) problems.push('the control user entry is missing from the unfiltered list of the same actor and window');
  const union = seen.unfiltered.filter(entry => selectedTypes.includes(entry.resource_type)).map(entry => entry.id);
  for (const entry of seen.details.filter(entry => entry.resource_type !== 'user'))
    if (!union.includes(entry.id)) problems.push(`the ${entry.action} entry ${entry.id} is missing from the unfiltered list`);
  const selected = seen.selected.map(entry => entry.id);
  if (selected.includes(seen.control)) problems.push('resource_types=task,api_key returned the control user entry');
  const foreign = seen.selected.filter(entry => !selectedTypes.includes(entry.resource_type));
  if (foreign.length) problems.push(`resource_types=task,api_key returned types [${foreign.map(entry => entry.resource_type)}]`);
  if (!same(sorted(selected), sorted(union)))
    problems.push(`resource_types=task,api_key returned [${sorted(selected)}] instead of the task and API key union [${sorted(union)}]`);
  return problems;
}

function verdictOfQueueOrigin(seen) {
  const problems = [];
  if (seen.admitted.target !== 'queued') problems.push(`the asynchronous run was admitted as ${seen.admitted.target}, not queued`);
  if (seen.statuses.target !== 'succeeded') problems.push(`the asynchronous run finished as ${seen.statuses.target}, not succeeded`);
  if (seen.statuses.control !== 'succeeded') problems.push(`the synchronous control finished as ${seen.statuses.control}, not succeeded`);
  const { target, control } = seen.entries;
  if (!target) problems.push('no execution.completed entry for the asynchronous run');
  else {
    if (target.origin_source !== 'api') problems.push(`the asynchronous run's entry names origin ${target.origin_source}, not api`);
    if (target.execution_source !== 'queue') problems.push(`the asynchronous run's entry names immediate source ${target.execution_source}, not queue`);
  }
  if (!control) problems.push('no execution.completed entry for the synchronous control');
  else if (control.execution_source !== 'api') problems.push(`the synchronous control's entry names immediate source ${control.execution_source}, not api`);
  if (target && !same(seen.combined, [target.id]))
    problems.push(`origin_source=api&execution_source=queue returned [${seen.combined}] instead of only [${target.id}]`);
  return problems;
}

export function judge(index, observation) {
  const problems = [verdictOfMixedTypes, verdictOfQueueOrigin][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
