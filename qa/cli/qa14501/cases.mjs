// QA-14501 cli journey. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as})                          the signed CLI as "owner" (an administrator, default), through the
//                                                  recording proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as, method, body})        HTTP as "owner" or the separately invited administrator "reader";
//                                                  throws on a non-2xx answer
//   ports.probe(path, {as})                        HTTP GET that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.principals                               {owner, ownerKey, reader}: user and API-key IDs
//   ports.now()                                    the current instant as an ISO string
//   ports.execution(id)                            claims an execution started inside the case
export const ids = [
  'execution-history-search-reopens-run-after-workflow-display-rename',
];
export const expected = [
  'After renaming a workflow without changing its slug, its earlier runs can be found by the new display name with the same IDs.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const sorted = values => [...values].sort();
const same = (left, right) => JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));

// ---- 1. Find earlier runs under the workflow's renamed display name ----

// The search (`q`) matches a workflow's name and its slug, so neither display name is part of a slug and
// neither name contains the other: only the display name can make a run match.
export const SLUG = 'qa14501-history-subject';
export const OLD_NAME = 'Synthetic morning intake board';
export const NEW_NAME = 'Synthetic evening handover ledger';
export const NEIGHBOUR_SLUG = 'qa14501-neighbour-subject';
export const NEIGHBOUR_NAME = 'Synthetic unrelated routine';
export const definition = (name, slug) => ({
  name, slug,
  steps: [{ id: 'report', kind: 'transform', language: 'javascript', expression: 'return { marker: "qa14501 history fixture" };' }],
});

async function renamedHistory(ports) {
  // An approval is a human act: it goes through the owner's Cockpit session.
  const approve = async (created, max_runs) => {
    const preview = await ports.request('/v1/workflows/' + created.id + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
    await ports.session('/v1/workflows/' + created.id + '/execution-authorities', { method: 'POST', body: {
      workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
      valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs,
    } });
  };
  const subject = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition(OLD_NAME, SLUG) });
  const neighbour = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition(NEIGHBOUR_NAME, NEIGHBOUR_SLUG) });
  await approve(subject, 2);
  await approve(neighbour, 1);
  const start = async workflowId => {
    const started = await ports.cli(['workflows', 'run', workflowId, '--environment', 'dev']);
    const executionId = parse(started.stdout)?.execution_id ?? null;
    if (executionId) ports.execution(executionId);
    return { ...cliRow(started), workflowId, executionId };
  };
  // The earlier runs: two of the subject, one of a neighbouring workflow that no search below may return.
  const runs = [await start(subject.id), await start(subject.id), await start(neighbour.id)];
  const workflow = { id: subject.id, slug: subject.slug ?? null, neighbour: neighbour.id };
  if (runs.some(run => run.exit !== 0 || !run.executionId)) return { workflow, runs };
  // Independent channel: the separately invited administrator searches the run history over HTTP.
  const search = async q => {
    const { status, body } = await ports.probe('/v1/executions?' + new URLSearchParams({ q, limit: '100' }), { as: 'reader' });
    return { status, ids: sorted((body?.items ?? []).map(row => row.id)) };
  };
  const before = await search(OLD_NAME);
  const patchRun = await ports.cli(['workflows', 'patch', subject.id, '--name', NEW_NAME, '--json']);
  const patched = parse(patchRun.stdout);
  const rename = { ...cliRow(patchRun), name: patched?.name ?? null, slug: patched?.slug ?? null };
  const read = await ports.probe('/v1/workflows/' + subject.id, { as: 'reader' });
  const current = { status: read.status, name: read.body?.name ?? null, slug: read.body?.slug ?? null };
  const after = await search(NEW_NAME);
  const obsolete = await search(OLD_NAME);
  // Reopen every run the new name found, over HTTP by the reader and through the CLI.
  const reopened = [];
  for (const id of after.ids) {
    const detail = await ports.probe('/v1/executions/' + id, { as: 'reader' });
    const shown = await ports.cli(['executions', 'get', id, '--json']);
    const cliBody = parse(shown.stdout);
    reopened.push({ id,
      http: { status: detail.status, id: detail.body?.id ?? null, workflow_id: detail.body?.workflow_id ?? null },
      cli: { ...cliRow(shown), id: cliBody?.id ?? null, workflow_id: cliBody?.workflow_id ?? null } });
  }
  return { workflow, runs, before, rename, current, after, obsolete, reopened };
}

function verdictOfRenamedHistory(seen) {
  const { workflow, runs, before, rename, current, after, obsolete, reopened } = seen;
  const failedRun = runs.find(run => run.exit !== 0 || !run.executionId);
  if (failedRun) return [`workflows run ${failedRun.workflowId} failed (exit ${failedRun.exit}: ${failedRun.stderr})`];
  const earlier = sorted(runs.slice(0, 2).map(run => run.executionId));
  const problems = [];
  if (new Set(runs.map(run => run.executionId)).size !== runs.length) problems.push(`the three CLI runs share execution IDs ${JSON.stringify(runs.map(run => run.executionId))}`);
  for (const [label, result] of [['the old display name before the rename', before], ['the new display name', after], ['the old display name after the rename', obsolete]])
    if (result.status !== 200) problems.push(`the reader searched the run history for ${label} as HTTP ${result.status}`);
  if (before.status === 200 && !same(before.ids, earlier))
    problems.push(`before the rename the old display name found ${JSON.stringify(before.ids)} instead of the earlier runs ${JSON.stringify(earlier)}`);
  if (rename.exit !== 0) problems.push(`workflows patch --name exited ${rename.exit}: ${rename.stderr}`);
  else if (rename.name !== NEW_NAME || rename.slug !== SLUG)
    problems.push(`workflows patch --name answered name ${JSON.stringify(rename.name)} and slug ${JSON.stringify(rename.slug)} instead of ${JSON.stringify(NEW_NAME)} and ${JSON.stringify(SLUG)}`);
  if (current.status !== 200) problems.push(`the reader read the workflow as HTTP ${current.status}`);
  else {
    if (current.name !== NEW_NAME) problems.push(`the reader reads the workflow name ${JSON.stringify(current.name)} instead of ${JSON.stringify(NEW_NAME)}`);
    if (current.slug !== SLUG) problems.push(`the rename changed the slug to ${JSON.stringify(current.slug)} instead of keeping ${JSON.stringify(SLUG)}`);
  }
  if (after.status === 200 && !same(after.ids, earlier))
    problems.push(`after the rename the new display name found ${JSON.stringify(after.ids)} instead of the earlier runs ${JSON.stringify(earlier)}`);
  if (obsolete.status === 200 && obsolete.ids.length)
    problems.push(`after the rename the old display name still found ${JSON.stringify(obsolete.ids)}`);
  for (const row of reopened) {
    if (row.http.status !== 200 || row.http.id !== row.id || row.http.workflow_id !== workflow.id)
      problems.push(`the reader reopened run ${row.id} as HTTP ${row.http.status} with ID ${row.http.id} and workflow ${row.http.workflow_id} instead of the same run of ${workflow.id}`);
    if (row.cli.exit !== 0) problems.push(`executions get ${row.id} --json exited ${row.cli.exit}: ${row.cli.stderr}`);
    else if (row.cli.id !== row.id || row.cli.workflow_id !== workflow.id)
      problems.push(`executions get ${row.id} --json showed ID ${row.cli.id} and workflow ${row.cli.workflow_id} instead of the same run of ${workflow.id}`);
  }
  return problems;
}

export async function exercise(index, ports) {
  return [renamedHistory][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfRenamedHistory][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
