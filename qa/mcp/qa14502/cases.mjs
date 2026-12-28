// QA-14502 mcp journeys. `exercise` does I/O only through injected ports and records what it saw; `judge` is
// the pure verdict against the catalog criteria.
//   ports.request(path, {as, method, body, headers})  Engine HTTP as "owner" or the separately invited administrator
//                                                     "reader"; throws on a non-2xx answer
//   ports.probe(path, {as})                           Engine HTTP GET that never throws: {status, body}
//   ports.session(path, {method, body})               the owner's signed-in Cockpit session (human approvals)
//   ports.cli(args)                                   the signed CLI as the owner, through the recording proxy:
//                                                     {exit, stdout, stderr}
//   ports.mcp(mode)                                   an initialized MCP client of the owner's personal key, mode
//                                                     "product" (no mcp:* scope) or "admin" (mcp:admin):
//                                                     {tools: [name], call(tool, args)} where call answers the tool
//                                                     payload plus protocol_error
//   ports.page(url, {method, form})                   the owner's signed-in Cockpit browser on an HTML page (GET, or
//                                                     POST of a form): {status, text}
//   ports.ledger(rows)                                writes synthetic llm_usage rows of the owner: {inserted}
//   ports.principals                                  {owner, reader, tenant}: user and tenant IDs
//   ports.execution(id)                               claims an execution started inside the case
//   ports.pause(ms)
export const ids = [
  'persona-cli-mcp-reader',
  'usage-reconcile-effective-cache-savings-across-mcp-http-cli',
  'chat-first-19-standalone-promote-outside-an-approval-asks',
];
export const expected = [
  'Both surfaces identify the same successful execution. Neither client returns a different execution or workflow.',
  'A 50,000-token cache read at 2 USD instead of 10 USD per million saves 0.40 USD. The uncached control saves zero. Formula, HTTP, MCP and CLI agree.',
  'The MCP response says that a confirmation is required and contains an approval link. Before the confirmation the connector exists only in test. After one confirmation in the Cockpit the connector exists in production, and the audit records the person who confirmed.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const unwrap = payload => payload?.execution ?? payload?.data?.execution ?? payload?.data ?? payload;
const identity = row => ({ id: row?.id ?? row?.execution_id ?? null, workflow_id: row?.workflow_id ?? null, status: row?.status ?? null });
const show = value => JSON.stringify(value);

// ---- 1. persona-cli-mcp-reader ----

export const WORKFLOW_SLUG = 'qa14502-handoff-subject';
export const NEIGHBOUR_SLUG = 'qa14502-handoff-neighbour';
const definition = (name, slug, marker) => ({
  name, slug, steps: [{ id: 'report', kind: 'transform', language: 'javascript', expression: `return { marker: ${JSON.stringify(marker)} };` }],
});

async function handoff(ports) {
  const seen = {};
  // Setup: the owner saves two workflows, approves both in the Cockpit and runs each once. The neighbour run is
  // the "different execution" neither client may return instead.
  const approveAndRun = async (name, slug) => {
    const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition(name, slug, slug) });
    const preview = await ports.request('/v1/workflows/' + created.id + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
    await ports.session('/v1/workflows/' + created.id + '/execution-authorities', { method: 'POST', body: {
      workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
      valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs: 1,
    } });
    const run = await ports.request('/v1/executions', { as: 'owner', method: 'POST', headers: { 'x-subkit-environment': 'dev' },
      body: { source: 'saved', workflow_id: created.id, input: {} } });
    if (run.execution_id) ports.execution(run.execution_id);
    return { workflow_id: created.id, execution_id: run.execution_id ?? null, status: run.status ?? null };
  };
  const subject = await approveAndRun('Synthetic handoff subject', WORKFLOW_SLUG);
  const neighbour = await approveAndRun('Synthetic handoff neighbour', NEIGHBOUR_SLUG);
  seen.setup = { subject, neighbour };
  // The setup run is finished before anyone reads it: the reader waits for a terminal state over HTTP.
  let truth;
  for (let attempt = 0; attempt < 60; attempt++) {
    const read = await ports.probe('/v1/executions/' + subject.execution_id, { as: 'reader' });
    truth = { http: read.status, ...identity(read.body) };
    if (read.status === 200 && !['queued', 'running', 'pending'].includes(truth.status)) break;
    await ports.pause(500);
  }
  seen.reader = truth;
  // The operator reads the known execution in the terminal ...
  const shown = await ports.cli(['executions', 'get', subject.execution_id, '--json']);
  seen.cli = { ...cliRow(shown), ...identity(parse(shown.stdout)) };
  // ... then initializes an MCP session, discovers get_execution and reads the same execution through the client.
  const client = await ports.mcp('product');
  seen.discovered = client.tools.includes('get_execution');
  if (seen.discovered) {
    const answer = await client.call('get_execution', { id: subject.execution_id });
    seen.mcp = { protocol_error: answer.protocol_error, ...identity(unwrap(answer)) };
  }
  return seen;
}

function verdictOfHandoff(seen) {
  const { setup, reader, cli, discovered, mcp } = seen;
  const want = { id: setup.subject.execution_id, workflow_id: setup.subject.workflow_id, status: 'succeeded' };
  const problems = [];
  if (!want.id) return [`the setup run of the saved workflow answered no execution ID (status ${show(setup.subject.status)})`];
  if (reader.http !== 200 || reader.status !== 'succeeded') problems.push(`the setup execution is not a successful execution for the independent reader (HTTP ${reader.http}, status ${show(reader.status)})`);
  if (cli.exit !== 0) problems.push(`executions get ${want.id} --json exited ${cli.exit}: ${cli.stderr}`);
  else if (show(identity(cli)) !== show(want)) problems.push(`the CLI identified ${show(identity(cli))} instead of ${show(want)}`);
  if (!discovered) problems.push('the MCP session does not list get_execution');
  else if (mcp.protocol_error) problems.push(`get_execution answered a protocol error for ${want.id}`);
  else if (show(identity(mcp)) !== show(want)) problems.push(`get_execution identified ${show(identity(mcp))} instead of ${show(want)}`);
  for (const [label, row] of [['the CLI', cli], ['get_execution', mcp]])
    if (row && (row.id === setup.neighbour.execution_id || row.workflow_id === setup.neighbour.workflow_id))
      problems.push(`${label} returned the neighbouring execution or workflow`);
  return problems;
}

// ---- 2. usage-reconcile-effective-cache-savings-across-mcp-http-cli ----

// Prices per million tokens. The cached call reads 50,000 of its 100,000 input tokens from the cache.
export const CACHE_MODEL = 'qa14502-discounted-cache';
export const PRICES = [{ model: CACHE_MODEL, input_per_mtok: 10, output_per_mtok: 20, cache_read_per_mtok: 2 }];
export const CACHED_DAY = { from: '2026-11-03T00:00:00.000Z', to: '2026-11-04T00:00:00.000Z' };
export const CONTROL_DAY = { from: '2026-11-04T00:00:00.000Z', to: '2026-11-05T00:00:00.000Z' };
export const LEDGER = [
  { created_at: '2026-11-03T10:00:00.000Z', model: CACHE_MODEL, prompt_tokens: 100000, completion_tokens: 20000, cache_read_tokens: 50000 },
  { created_at: '2026-11-04T10:00:00.000Z', model: CACHE_MODEL, prompt_tokens: 100000, completion_tokens: 20000, cache_read_tokens: 0 },
];
// The documented formula (usage-and-costs.en.md, status-and-capabilities.md "cache_savings: what cache reads saved
// against the full input price"), in whole micro-dollars so the arithmetic is exact.
export function formula({ prompt_tokens, completion_tokens, cache_read_tokens }, price) {
  const micro = (tokens, perMillion) => tokens * perMillion;
  const cost = micro(prompt_tokens - cache_read_tokens, price.input_per_mtok) + micro(cache_read_tokens, price.cache_read_per_mtok) + micro(completion_tokens, price.output_per_mtok);
  const savings = micro(cache_read_tokens, price.input_per_mtok - price.cache_read_per_mtok);
  return { amount: cost / 1e6, cache_savings: savings / 1e6 };
}
const money = cost => cost ? { amount: cost.amount ?? null, cache_savings: cost.cache_savings ?? null, currency: cost.currency ?? null } : null;

async function cacheSavings(ports) {
  const seen = {};
  await ports.request('/v1/settings/tokens.prices', { as: 'owner', method: 'PUT', body: { value: PRICES } });
  // Settings apply on the Engine's config tick: wait until the reader sees the configured rate.
  for (let attempt = 0; attempt < 40; attempt++) {
    const read = await ports.probe('/v1/settings/tokens.prices', { as: 'reader' });
    seen.prices = (Array.isArray(read.body?.value) ? read.body.value : []).filter(row => row.model === CACHE_MODEL);
    if (seen.prices.some(row => row.cache_read_per_mtok === 2 && row.input_per_mtok === 10)) break;
    await ports.pause(250);
  }
  seen.ledger = await ports.ledger(LEDGER);
  const owner = ports.principals.owner;
  const query = day => ({ bucket: 'day', tz: 'UTC', from: day.from, to: day.to, user_id: owner });
  const http = async day => {
    const read = await ports.probe('/v1/stats/llm?' + new URLSearchParams(query(day)), { as: 'reader' });
    return { status: read.status, ...money(read.body?.cost), code: read.body?.code ?? null };
  };
  const cli = async day => {
    const run = await ports.cli(['stats', 'llm', '--json', ...Object.entries(query(day)).flatMap(([name, value]) => ['--' + name.replaceAll('_', '-'), value])]);
    return { ...cliRow(run), ...money(parse(run.stdout)?.cost) };
  };
  const client = await ports.mcp('product');
  seen.discovered = client.tools.includes('get_llm_usage');
  const mcp = async day => {
    if (!seen.discovered) return null;
    const answer = await client.call('get_llm_usage', { from: day.from, to: day.to, user_id: owner });
    return { protocol_error: answer.protocol_error, ...money((answer.data ?? answer).cost) };
  };
  for (const [name, day] of [['cached', CACHED_DAY], ['control', CONTROL_DAY]])
    seen[name] = { http: await http(day), cli: await cli(day), mcp: await mcp(day) };
  return seen;
}

function verdictOfCacheSavings(seen) {
  const problems = [];
  if (seen.ledger?.inserted !== LEDGER.length) return [`the synthetic ledger holds ${show(seen.ledger)} instead of ${LEDGER.length} rows`];
  if (!seen.prices.length) return [`the reader never saw the configured price of ${CACHE_MODEL} in tokens.prices`];
  const [cachedRow, controlRow] = LEDGER;
  const want = { cached: formula(cachedRow, PRICES[0]), control: formula(controlRow, PRICES[0]) };
  // The formula itself: 0.40 USD saved, 1.00 USD outlay; the control saves nothing at 1.40 USD.
  if (show(want) !== show({ cached: { amount: 1, cache_savings: 0.4 }, control: { amount: 1.4, cache_savings: 0 } }))
    problems.push(`the formula gives ${show(want)}`);
  if (!seen.discovered) problems.push('the MCP session does not list get_llm_usage');
  const near = (left, right) => typeof left === 'number' && Math.abs(left - right) < 1e-9;
  for (const name of ['cached', 'control']) {
    for (const surface of ['http', 'cli', 'mcp']) {
      const row = seen[name][surface];
      if (!row) continue;
      if (surface === 'http' && row.status !== 200) { problems.push(`the ${name} HTTP report answered ${row.status} ${row.code ?? ''}`.trim()); continue; }
      if (surface === 'cli' && row.exit !== 0) { problems.push(`stats llm --json for the ${name} call exited ${row.exit}: ${row.stderr}`); continue; }
      if (surface === 'mcp' && row.protocol_error) { problems.push(`get_llm_usage answered a protocol error for the ${name} call`); continue; }
      if (!near(row.cache_savings, want[name].cache_savings) || !near(row.amount, want[name].amount))
        problems.push(`${surface.toUpperCase()} reports the ${name} call at cost ${show(row.amount)} with savings ${show(row.cache_savings)} instead of ${want[name].amount} and ${want[name].cache_savings}`);
      if (row.currency !== 'USD') problems.push(`${surface.toUpperCase()} reports the ${name} call in ${show(row.currency)} instead of USD`);
    }
  }
  return problems;
}

// ---- 3. chat-first-19-standalone-promote-outside-an-approval-asks ----

// A public connector (no credentials) in test. The product names the test environment `dev` and production `prod`.
export const CONNECTOR = { name: 'Synthetic public weather feed', slug: 'qa14502-public-weather', driver: 'http', base_url: 'https://weather.example.test', environment: 'dev', auth_type: 'none' };
const where = async (ports, slug) => {
  const read = async environment => {
    const answer = await ports.probe('/v1/connectors?' + new URLSearchParams({ environment, q: slug }), { as: 'reader' });
    return { status: answer.status, ids: (answer.body?.items ?? []).filter(row => row.slug === slug).map(row => row.id) };
  };
  return { test: await read('dev'), production: await read('prod') };
};
const hiddenField = (html, name) => (new RegExp('name="' + name + '"[^>]*value="([^"]*)"').exec(html)?.[1]
  ?? new RegExp('value="([^"]*)"[^>]*name="' + name + '"').exec(html)?.[1] ?? null)?.replaceAll('&amp;', '&') ?? null;

async function standalonePromote(ports) {
  const seen = { principals: { owner: ports.principals.owner } };
  const connector = await ports.request('/v1/connectors', { as: 'owner', method: 'POST', body: CONNECTOR });
  seen.connector = { id: connector.id ?? null, slug: connector.slug ?? null, environment: connector.environment ?? null };
  seen.before = await where(ports, CONNECTOR.slug);
  // The owner's MCP client with a personal key in the documented admin mode, outside any final run.
  const client = await ports.mcp('admin');
  seen.discovered = client.tools.includes('promote_connector') && client.tools.includes('confirm_tool_call');
  if (!seen.discovered || !connector.id) return seen;
  // No open final-run card: the workspace is fresh and the call comes from a plain MCP session, not from a final run.
  const answer = await client.call('promote_connector', { connector_id: connector.id, target_environment: 'prod', strategy: 'copy' });
  const approval = answer.approval_url ?? null;
  seen.envelope = { protocol_error: answer.protocol_error, status: answer.status ?? (answer.ok ? 'ok' : null), tool: answer.tool ?? null,
    tool_call_id: answer.tool_call_id ?? null, approval_url: approval ? '[present]' : null,
    approval_path: approval ? new URL(approval, 'http://origin.invalid').pathname : null, error: answer.error_code ?? answer.data?.error ?? null };
  // Read back before anyone confirms.
  seen.pending = await where(ports, CONNECTOR.slug);
  if (seen.envelope.status !== 'needs_confirm' || !approval || !seen.envelope.tool_call_id) return seen;
  // One confirmation in the Cockpit: the signed-in owner opens the approval link and selects "Allow once".
  const page = await ports.page(approval);
  const grant = hiddenField(page.text, 'grant'), csrf = hiddenField(page.text, 'csrf_token');
  seen.page = { status: page.status, form: Boolean(grant && csrf) && /name="decision"[^>]*value="approve"/.test(page.text) };
  if (!seen.page.form) return seen;
  const decided = await ports.page(approval, { method: 'POST', form: { grant, csrf_token: csrf, decision: 'approve', language: 'en' } });
  seen.decision = { status: decided.status };
  // The client resumes the confirmed call exactly as the envelope documents (confirm_tool_call with the tool_call_id).
  const resumed = await client.call('confirm_tool_call', { tool: 'promote_connector', confirm_id: seen.envelope.tool_call_id });
  seen.resumed = { protocol_error: resumed.protocol_error, status: resumed.status ?? (resumed.ok === false ? 'error' : 'ok'), error: resumed.error_code ?? resumed.data?.error ?? resumed.error ?? null };
  seen.after = await where(ports, CONNECTOR.slug);
  // The audit, read by the independent administrator: who granted the approval of this tool call.
  const audit = await ports.probe('/v1/audit-log?' + new URLSearchParams({ resource_id: seen.envelope.tool_call_id, limit: '50' }), { as: 'reader' });
  seen.audit = { status: audit.status, entries: (audit.body?.items ?? []).map(row => ({ action: row.action, actor_type: row.actor_type ?? null, actor_id: row.actor_id ?? null })) };
  const promoted = await ports.probe('/v1/audit-log?' + new URLSearchParams({ action: 'connector.environment_promoted', limit: '50' }), { as: 'reader' });
  seen.promotions = { status: promoted.status, count: (promoted.body?.items ?? []).length };
  return seen;
}

function verdictOfStandalonePromote(seen) {
  const { connector, before } = seen;
  if (!connector.id || connector.environment !== 'dev') return [`the public test connector could not be set up (${show(connector)})`];
  if (before.test.ids.length !== 1 || before.production.ids.length !== 0) return [`before the call the reader sees the connector in test ${show(before.test)} and production ${show(before.production)}`];
  if (!seen.discovered) return ['the admin-mode MCP session does not list promote_connector and confirm_tool_call'];
  const problems = [];
  const { envelope, pending } = seen;
  if (envelope.protocol_error) problems.push(`promote_connector answered a protocol error (${show(envelope.error)})`);
  if (envelope.status !== 'needs_confirm') problems.push(`promote_connector answered ${show(envelope.status)} instead of asking for a confirmation`);
  else {
    if (envelope.tool !== 'promote_connector') problems.push(`the confirmation names the tool ${show(envelope.tool)}`);
    if (!envelope.approval_url) problems.push('the confirmation carries no approval link');
    if (!envelope.tool_call_id) problems.push('the confirmation carries no tool_call_id');
  }
  if (pending.production.ids.length !== 0 || pending.test.ids.length !== 1)
    problems.push(`before the confirmation the reader sees the connector in test ${show(pending.test.ids)} and production ${show(pending.production.ids)}`);
  if (problems.length) return problems;
  if (!seen.page.form) return [`the approval link opened HTTP ${seen.page.status} without the Allow once form for the signed-in owner`];
  if (seen.decision.status !== 200) problems.push(`Allow once in the Cockpit answered HTTP ${seen.decision.status}`);
  if (seen.resumed.protocol_error || seen.resumed.status === 'error' || seen.resumed.status === 'needs_confirm')
    problems.push(`confirm_tool_call after the confirmation answered ${show(seen.resumed)}`);
  if (seen.after.production.ids.length !== 1) problems.push(`after one confirmation the reader sees ${seen.after.production.ids.length} production connectors with the slug instead of 1`);
  if (seen.audit.status !== 200) problems.push(`the reader read the audit as HTTP ${seen.audit.status}`);
  else {
    const granted = seen.audit.entries.filter(row => row.action === 'approval.granted');
    if (granted.length !== 1 || granted[0].actor_id !== seen.principals?.owner)
      problems.push(`the audit of the tool call records the confirmation as ${show(granted)} instead of one approval.granted by the owner`);
  }
  if (seen.promotions.status === 200 && seen.promotions.count !== 1) problems.push(`the audit holds ${seen.promotions.count} connector.environment_promoted entries instead of 1`);
  return problems;
}

export async function exercise(index, ports) {
  return [handoff, cacheSavings, standalonePromote][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfHandoff, verdictOfCacheSavings, verdictOfStandalonePromote][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
