// QA-14474 audit journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.request(path, {as, method, body})   HTTP as a named principal: "writer" or "auditor"
//   ports.wait(ms)                             delay between readback polls
export const ids = [
  'auditor-distinguishes-failed-and-successful-execution-completions',
  'auditor-finds-renamed-task-by-historical-unicode-name',
];
export const expected = [
  'The error audit filter selects the failed completion and excludes the successful control, and independent run details retain both terminal verdicts.',
  'A search for the recorded former name, containing Unicode, a percent sign and an underscore, still finds exactly the same task.',
];
// The former name carries LIKE metacharacters; the control differs only where `%` and `_` would match anything.
export const formerName = 'Révision 東京 100%_Nord';
export const controlName = 'Révision 東京 100XXNord';
export const renamedTo = 'Synthetic renamed review';

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const query = (path, filters) => path + '?' + new URLSearchParams(filters);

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

async function completions(ports) {
  const { request } = ports;
  const launch = (name, expression) => request('/v1/executions', { as: 'writer', method: 'POST', body: {
    source: 'draft', input: {},
    definition: { name, steps: [{ id: 'calculate', kind: 'transform', language: 'javascript', expression }] },
  } });
  const success = (await launch('Successful completion control', 'return { total: 5 };')).execution_id;
  const failure = (await launch('Failed completion target', "throw new Error('synthetic calculation failure');")).execution_id;
  const mine = rows => rows.filter(row => row.resource_id === success || row.resource_id === failure);
  const scope = { action: 'execution.completed', resource_type: 'execution', limit: '100' };
  const audit = async filters => (await request(query('/v1/audit-log', { ...scope, ...filters }), { as: 'auditor' })).items;
  const all = await until(ports, () => audit({}), rows => mine(rows).length === 2);
  const errors = mine(await audit({ result: 'error' })).map(row => row.resource_id);
  const successes = mine(await audit({ result: 'success' })).map(row => row.resource_id);
  // Independent channel: the execution detail, opened by the auditor after the audit queries.
  const details = {};
  for (const id of [success, failure]) details[id] = (await request('/v1/executions/' + id, { as: 'auditor' })).status;
  return {
    executions: { success, failure }, details, errors, successes,
    completions: mine(all).map(row => ({ id: row.id, execution: row.resource_id, result: row.result })),
  };
}

async function renamed(ports) {
  const { request } = ports;
  const create = async name => request('/v1/tasks', { as: 'writer', method: 'POST', body: task(name) });
  const target = await create(formerName);
  const control = await create(controlName);
  const entries = async action => (await request(query('/v1/audit-log', {
    resource_type: 'task', resource_id: target.id, action,
  }), { as: 'auditor' })).items;
  const search = async label => (await request(query('/v1/audit-log/resources', {
    search: label, resource_type: 'task',
  }), { as: 'auditor' })).items.map(row => row.resource_id);
  const created = (await until(ports, () => entries('task.created'), rows => rows.length > 0))[0];
  const byOldNameBefore = await search(formerName);
  const edited = await request('/v1/tasks/' + target.id, { as: 'writer', method: 'PUT', body: {
    ...task(renamedTo), expected_revision: target.revision,
  } });
  const updated = (await until(ports, () => entries('task.updated'), rows => rows.length > 0))[0];
  const entry = created && await request('/v1/audit-log/' + created.id, { as: 'auditor' });
  return {
    task: target.id, decoy: control.id, renamedTo: edited.name,
    created: created?.id ?? null, updated: updated?.id ?? null,
    entry: entry ? { id: entry.id, resource_id: entry.resource_id } : null,
    byOldNameBefore, byOldName: await search(formerName), byNewName: await search(renamedTo),
    byId: await search(target.id), byDecoy: await search(controlName),
  };
}

export async function exercise(index, ports) {
  return [completions, renamed][index](ports);
}

function verdictOfCompletions(seen) {
  const { success, failure } = seen.executions;
  const problems = [];
  if (seen.details[failure] !== 'failed') problems.push(`run detail of the failure is ${seen.details[failure]}, not failed`);
  if (seen.details[success] !== 'succeeded') problems.push(`run detail of the control is ${seen.details[success]}, not succeeded`);
  if (seen.completions.length !== 2) problems.push(`${seen.completions.length} of 2 completions in the audit log`);
  if (!same(seen.errors, [failure])) problems.push(`result=error returned [${seen.errors}] instead of [${failure}]`);
  if (!same(seen.successes, [success])) problems.push(`result=success returned [${seen.successes}] instead of [${success}]`);
  return problems;
}

function verdictOfRenamed(seen) {
  const problems = [];
  if (seen.renamedTo !== renamedTo) problems.push(`the rename returned the name ${JSON.stringify(seen.renamedTo)}`);
  if (!seen.created || !seen.updated) problems.push('the audit log lacks the creation or update entry of the task');
  if (!seen.entry || seen.entry.id !== seen.created || seen.entry.resource_id !== seen.task)
    problems.push(`the creation entry detail names ${seen.entry?.resource_id ?? 'nothing'} instead of ${seen.task}`);
  if (!same(seen.byOldNameBefore, [seen.task])) problems.push(`former name before the rename found [${seen.byOldNameBefore}]`);
  if (!same(seen.byOldName, [seen.task])) problems.push(`former name after the rename found [${seen.byOldName}] instead of [${seen.task}]`);
  if (!same(seen.byNewName, [seen.task])) problems.push(`new name found [${seen.byNewName}]`);
  if (!same(seen.byId, [seen.task])) problems.push(`stable ID found [${seen.byId}]`);
  if (!same(seen.byDecoy, [seen.decoy])) problems.push(`the control name found [${seen.byDecoy}] instead of [${seen.decoy}]`);
  return problems;
}

export function judge(index, observation) {
  const problems = [verdictOfCompletions, verdictOfRenamed][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
