// QA-14498 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as, input})                   the signed CLI as "owner" (an administrator, default), through the
//                                                  recording proxy; `input` is written to its stdin:
//                                                  {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as, method, body})        HTTP as "owner" or the separately invited administrator "reader";
//                                                  throws on a non-2xx answer
//   ports.probe(path, {as})                        HTTP GET that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.secret()                                 a fresh synthetic secret value, withheld from every receipt
//   ports.principals                               {owner, ownerKey, reader}: the owner's user ID and API-key ID
//   ports.now()                                    the current instant as an ISO string
//   ports.execution(id)                            claims an execution started inside the case
export const ids = [
  'cli-vault-reveal-requires-confirmation-and-audits',
  'cli-workflow-result-prefers-declared-markdown-over-fallback',
];
export const expected = [
  'A secret is masked in metadata, reveal without confirmation discloses nothing and adds no reveal event, and the confirmed reveal records exactly one correlated event.',
  'When a successful run emits both a declared text/markdown field and result_markdown, the stored report is the declared field.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const callsTo = (calls, method, path) => (calls ?? []).filter(call => call.method === method && call.path === path);

// ---- 1. Reveal a Vault value only after confirmation and audit that reveal ----

export const REVEALED = 'vault.item.revealed';
export const VAULT_NAME = 'qa14498-synthetic-token';

async function vaultReveal(ports) {
  const value = ports.secret();
  const discloses = text => String(text ?? '').includes(value);
  const addRun = await ports.cli(['vault', 'add', VAULT_NAME, '--json'], { input: value + '\n' });
  const id = parse(addRun.stdout)?.id ?? null;
  const add = { ...cliRow(addRun), id, discloses: discloses(addRun.stdout + addRun.stderr) };
  if (!id) return { add };
  const path = '/v1/vault/' + id;
  // Independent channel: the separately invited administrator reads metadata, item activity and the audit log.
  const meta = await ports.probe(path, { as: 'reader' });
  const metadata = { status: meta.status, id: meta.body?.id ?? null, fields: meta.body?.fields ?? null, discloses: discloses(JSON.stringify(meta.body)) };
  const activity = async () => {
    const { status, body } = await ports.probe(path + '/activity', { as: 'reader' });
    return { status, reveals: (body?.items ?? []).filter(item => item.action === REVEALED)
      .map(item => ({ id: item.id, at: item.at, actor_id: item.actor_id, result: item.result })) };
  };
  const audit = async () => {
    const { status, body } = await ports.probe('/v1/audit-log?' + new URLSearchParams({ action: REVEALED, resource_id: id, limit: '100' }), { as: 'reader' });
    return { status, entries: (body?.items ?? []).filter(entry => entry.action === REVEALED && entry.resource_id === id)
      .map(entry => ({ id: entry.id, ts: entry.ts, actor_id: entry.actor_id, api_key_id: entry.api_key_id, result: entry.result })) };
  };
  const before = { activity: await activity(), audit: await audit() };
  const refusedRun = await ports.cli(['vault', 'reveal', id]);
  const refused = { ...cliRow(refusedRun), discloses: discloses(refusedRun.stdout + refusedRun.stderr),
    revealCalls: callsTo(refusedRun.calls, 'POST', path + '/reveal').length };
  const afterRefusal = { activity: await activity(), audit: await audit() };
  const from = ports.now();
  const confirmedRun = await ports.cli(['vault', 'reveal', id, '--field', 'token', '--yes']);
  const until = ports.now();
  const confirmed = { ...cliRow(confirmedRun), matches: confirmedRun.stdout.trim() === value,
    revealCalls: callsTo(confirmedRun.calls, 'POST', path + '/reveal').map(call => call.status), from, until };
  const afterConfirmation = { activity: await activity(), audit: await audit() };
  return { add, metadata, before, refused, afterRefusal, confirmed, afterConfirmation, principals: ports.principals };
}

function verdictOfVaultReveal(seen) {
  const { add, metadata, before, refused, afterRefusal, confirmed, afterConfirmation, principals } = seen;
  if (add.exit !== 0 || !add.id) return [`vault add of the synthetic value failed (exit ${add.exit}: ${add.stderr})`];
  const problems = [];
  if (add.discloses) problems.push('vault add printed the secret value');
  if (metadata.status !== 200 || metadata.id !== add.id) problems.push(`the reader read the item metadata as HTTP ${metadata.status}`);
  else {
    if (metadata.discloses) problems.push('the item metadata over HTTP carries the secret value');
    if (!Array.isArray(metadata.fields) || !metadata.fields.includes('token')) problems.push(`the item metadata names the fields ${JSON.stringify(metadata.fields)} instead of the masked token field`);
  }
  for (const [label, state] of [['before any reveal', before], ['after the unconfirmed reveal', afterRefusal], ['after the confirmed reveal', afterConfirmation]]) {
    if (state.activity.status !== 200) problems.push(`the reader read the item activity ${label} as HTTP ${state.activity.status}`);
    if (state.audit.status !== 200) problems.push(`the reader read the audit log ${label} as HTTP ${state.audit.status}`);
  }
  if (before.activity.reveals.length || before.audit.entries.length)
    problems.push(`before any reveal the item already had ${before.activity.reveals.length} reveal activity entries and ${before.audit.entries.length} reveal audit entries`);
  if (refused.exit === 0) problems.push('vault reveal without --yes exited 0');
  if (refused.discloses) problems.push('vault reveal without --yes printed the secret value');
  if (refused.revealCalls) problems.push(`vault reveal without --yes sent ${refused.revealCalls} reveal requests to the Engine`);
  if (afterRefusal.activity.reveals.length || afterRefusal.audit.entries.length)
    problems.push(`the unconfirmed reveal added ${afterRefusal.activity.reveals.length} reveal activity entries and ${afterRefusal.audit.entries.length} reveal audit entries`);
  if (confirmed.exit !== 0 || !confirmed.matches)
    problems.push(`vault reveal --field token --yes ${confirmed.exit !== 0 ? `exited ${confirmed.exit}: ${confirmed.stderr}` : 'printed something other than the stored value'}`);
  if (confirmed.revealCalls.length !== 1 || confirmed.revealCalls[0] !== 200)
    problems.push(`the confirmed reveal sent reveal requests answered ${JSON.stringify(confirmed.revealCalls)} instead of one 200`);
  const reveals = afterConfirmation.activity.reveals, entries = afterConfirmation.audit.entries;
  if (reveals.length !== 1) problems.push(`after the confirmed reveal the item activity lists ${reveals.length} reveals instead of exactly one`);
  if (entries.length !== 1) problems.push(`after the confirmed reveal the audit log holds ${entries.length} reveal entries for the item instead of exactly one`);
  if (reveals.length === 1 && entries.length === 1) {
    const [event] = reveals, [entry] = entries;
    if (event.id !== entry.id) problems.push(`the item activity reveal ${event.id} and the audit entry ${entry.id} are not the same event`);
    if (entry.actor_id !== principals.owner || event.actor_id !== principals.owner)
      problems.push(`the reveal is recorded for actor ${entry.actor_id} (activity ${event.actor_id}) instead of the CLI caller ${principals.owner}`);
    if (entry.api_key_id !== principals.ownerKey) problems.push(`the reveal is recorded with API key ${entry.api_key_id} instead of the CLI caller's key ${principals.ownerKey}`);
    if (entry.result !== 'success' || event.result !== 'success') problems.push(`the reveal is recorded with result ${entry.result} (activity ${event.result}) instead of success`);
    const at = Date.parse(entry.ts);
    if (!(at >= Date.parse(confirmed.from) - 1000 && at <= Date.parse(confirmed.until) + 1000))
      problems.push(`the reveal audit entry is stamped ${entry.ts}, outside the confirmed reveal ${confirmed.from} .. ${confirmed.until}`);
  }
  return problems;
}

// ---- 2. Store the declared Markdown result when a fallback field is also present ----

export const SLUG = 'qa14498-declared-report';
export const REPORT = '## Handover QA14498\n\nÉquipe 東京 · naïve café ✓\n\n- declared field wins';
export const FALLBACK = '## Fallback receipt QA14498';
export const OUTPUT = { summary: REPORT, result_markdown: FALLBACK };
export const DEFINITION = {
  name: 'QA14498 declared report', slug: SLUG,
  steps: [{ id: 'transform', kind: 'transform', language: 'javascript', expression: 'return { status: "ready" };' }],
  output_transform: JSON.stringify(OUTPUT),
  output_schema: { type: 'object', properties: {
    summary: { type: 'string', contentMediaType: 'text/markdown' }, result_markdown: { type: 'string' },
  } },
};

async function declaredMarkdown(ports) {
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: DEFINITION });
  const workflowPath = '/v1/workflows/' + created.id;
  // An approval is a human act: it goes through the owner's Cockpit session.
  const preview = await ports.request(workflowPath + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
  await ports.session(workflowPath + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs: 2,
  } });
  const runRun = await ports.cli(['workflows', 'run', created.id, '--environment', 'dev']);
  const body = parse(runRun.stdout);
  const executionId = body?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  const run = { ...cliRow(runRun), executionId, output: body?.output ?? null };
  if (!executionId) return { run };
  const resultRun = await ports.cli(['executions', 'result', executionId, '--json']);
  const result = parse(resultRun.stdout);
  const cliResult = { ...cliRow(resultRun), result_markdown: result?.result_markdown ?? null, truncated: result?.result_markdown_truncated ?? null };
  // Independent channel: the separately invited administrator reopens the stored run.
  const detail = await ports.probe('/v1/executions/' + executionId, { as: 'reader' });
  const stored = { status: detail.status, execution: detail.body?.status ?? null,
    result_markdown: detail.body?.result_markdown ?? null, truncated: detail.body?.result_markdown_truncated ?? null };
  return { run, cliResult, stored };
}

function verdictOfDeclaredMarkdown(seen) {
  const { run, cliResult, stored } = seen;
  if (run.exit !== 0 || !run.executionId) return [`workflows run failed (exit ${run.exit}: ${run.stderr})`];
  const problems = [];
  if (run.output?.summary !== REPORT || run.output?.result_markdown !== FALLBACK)
    problems.push(`the CLI run output was ${JSON.stringify(run.output)} instead of both the declared summary and result_markdown`);
  if (stored.status !== 200) return [...problems, `the reader reopened the run as HTTP ${stored.status}`];
  if (stored.execution !== 'succeeded') problems.push(`the reader reads the run as ${stored.execution}, not succeeded`);
  if (stored.result_markdown !== REPORT)
    problems.push(`the stored report is ${stored.result_markdown === FALLBACK ? 'the result_markdown fallback' : JSON.stringify(stored.result_markdown)} instead of the declared summary field`);
  if (stored.truncated !== false) problems.push(`the stored report carries result_markdown_truncated ${JSON.stringify(stored.truncated)} instead of false`);
  if (cliResult.exit !== 0) problems.push(`executions result --json failed (exit ${cliResult.exit}: ${cliResult.stderr})`);
  else if (cliResult.result_markdown !== REPORT)
    problems.push(`executions result --json shows ${cliResult.result_markdown === FALLBACK ? 'the result_markdown fallback' : JSON.stringify(cliResult.result_markdown)} instead of the declared summary field`);
  return problems;
}

export async function exercise(index, ports) {
  return [vaultReveal, declaredMarkdown][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfVaultReveal, verdictOfDeclaredMarkdown][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
