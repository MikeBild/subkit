import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openRunStep } from '../../lib/cockpit-screens.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_POSTGRES_SOURCE: source,
  QA_MERCHANT_CONTAINER: database, QA_WRITER_DSN: writer, QA_READER_DSN: reader } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.equal(new URL(writer).hostname, '127.0.0.1');
assert.equal(new URL(writer).pathname, '/merchant_qa');
const released = JSON.parse(readFileSync(source, 'utf8')).find(row => row.slug === 'postgres');
const SEARCH_TOOL = 'search_available_tools';
const report = { release: process.env.QA_RELEASE_TAG, started: new Date().toISOString(), inventory: [], cases: [] };
let key, current, browser, session, model;
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const started = performance.now();
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  if (current) current.http.push({ method, route: path, expected: status, actual: result.status, elapsedMs: Math.round(performance.now() - started), code: result.data?.code });
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(15000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return { page, csrf };
}

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const psql = query => {
  const parsed = new URL(reader);
  return execFileSync('docker', ['exec', '-e', 'PGPASSWORD', database, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1',
    '-h', '127.0.0.1', '-U', parsed.username, '-d', 'merchant_qa', '-c', query],
  { encoding: 'utf8', env: { ...process.env, PGPASSWORD: parsed.password }, timeout: 15000 }).trim();
};
const snapshot = () => JSON.parse(psql("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT jsonb_agg(a ORDER BY physical_id) FROM accounts a; COMMIT;")
  .split('\n').find(line => line.startsWith('[')));
let connector;
const catalog = new Map();

async function run(slug, input, changes = {}, expected = 'succeeded') {
  const original = catalog.get(slug);
  const step = structuredClone(original.steps[0]);
  step.connector_id = connector.id;
  const definition = { ...original, slug: 'qa-pg-' + slug + '-' + randomUUID().slice(0, 8), steps: [step] };
  const { stepRowCount, ...sqlChanges } = changes;
  Object.assign(step.sql, sqlChanges);
  if (stepRowCount !== undefined) step.expected_row_count = stepRowCount;
  const entry = { slug, draftSlug: definition.slug, input, configuredSql: changes, expected };
  current.attempts.push(entry);
  const started = performance.now();
  try {
    const draft = await api('/v1/workflows/drafts', { method: 'POST', status: 201, body: { definition } });
    const path = '/v1/workflows/' + draft.workflow_id;
    const review = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
    entry.review = { workflow: draft.workflow_id, version: draft.version_id, digest: review.digest, refusals: review.request_refusals };
    const approval = { workflow_version_id: draft.version_id, expected_manifest_digest: review.digest, execution_environment: 'dev' };
    let authority;
    if (step.method === 'UPDATE') {
      try {
        authority = await api(path + '/execution-authorities', { ...session, method: 'POST', status: 201, body: {
          ...approval, ...review.suggested_bounds, max_runs: 1, activation: { expected_current_version_id: null },
        } });
      } catch (error) {
        const last = current.http.at(-1);
        if (last.code !== 'authority_effect_unbound') throw error;
        entry.authorityRefused = { status: last.actual, code: last.code };
        await api(path + '/activate-draft', { ...session, method: 'POST', body: { ...approval, expected_current_version_id: null } });
      }
    } else {
      await api(path + '/activate-draft', { ...session, method: 'POST', body: { ...approval, expected_current_version_id: null } });
    }
    const result = await api('/v1/executions', { method: 'POST', body: { source: 'saved', workflow_id: draft.workflow_id,
      input, idempotency_key: definition.slug, ...(authority && { execution_authority_id: authority.id }) } });
    const detail = await api('/v1/executions/' + result.execution_id);
    const steps = await api('/v1/executions/' + result.execution_id + '/steps');
    const observedStep = (steps.items ?? steps)[0];
    const output = result.output;
    entry.execution = { id: result.execution_id, status: result.status, persisted: detail.status, held: result.hold_writes, heldStep: Boolean(result.steps?.[0]?.held), outcome: detail.outcome,
      error: observedStep?.error, stepStatus: observedStep?.status, request: observedStep?.request_meta,
      output: Array.isArray(output) && output.length > 50 ? { count: output.length, sha256: hash(output) } : output,
      persistedOutputCount: Array.isArray(observedStep?.output_preview) ? observedStep.output_preview.length : null };
    if (entry.execution.held) throw new Error('SQL step held before database dispatch');
    if (expected === 'guard-failure') {
      assert.equal(result.status, 'failed');
      assert.equal(observedStep.error?.code ?? result.error?.code, 'expected_row_count_mismatch');
    } else assert.equal(result.status, expected);
    assert.equal(detail.status, result.status);
    return { output, execution: entry.execution };
  } catch (error) {
    entry.error = String(error.message).split('\n').slice(0, 4).join('\n');
    throw error;
  } finally {
    entry.elapsedMs = Math.round(performance.now() - started);
  }
}

async function goal(id, expected, execute) {
  if (process.env.QA_PG_OPERATIONS_ONLY) return;
  if (process.env.QA_PG_EXPORT_ONLY && id !== 'postgres-export-ordered-ledger') return;
  current = { id, expected, attempts: [], http: [], checks: [] };
  report.cases.push(current);
  try {
    await execute(current);
    current.status ??= 'passed';
  } catch (error) {
    current.status ??= current.attempts.some(a => a.execution?.held || a.authorityRefused) ? 'failed' : 'inconclusive';
    current.error = String(error.message).split('\n').slice(0, 9).join('\n');
  } finally {
    current = undefined;
  }
}
function check(label, action) {
  try { action(); current.checks.push({ label, passed: true }); }
  catch (error) { current.checks.push({ label, passed: false, actual: String(error.message).split('\n').slice(0, 12).join('\n') }); current.status = 'failed'; }
}
const balances = rows => rows.map(row => [row.physical_id, row.balance_cents]);

try {
  report.postgres = psql("SELECT version(), current_database(), current_user, pg_is_in_recovery();");
  const boot = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'ledger-admin@example.test',
    tenant_name: 'Synthetic Ledger QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  key = boot.api_key;
  key = (await api('/v1/identity/api-keys', { method: 'POST', status: 201, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic ledger operator',
  } })).plaintext_key;
  await api('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } });
  session = await signIn();
  connector = await api('/v1/connectors', { method: 'POST', status: 201, body: {
    name: 'Owned merchant datastore', slug: 'merchant-datastore', template_slug: 'postgres', template_source: 'builtin',
    driver: 'postgres', auth_type: 'none', environment: 'dev', dsn: writer,
  } });
  for (const recipe of released.recipes) {
    const observed = await api('/v1/connector-templates/postgres/recipes/' + recipe.slug);
    assert.deepEqual(observed.workflow, recipe.workflow);
    catalog.set(recipe.slug, observed.workflow);
    report.inventory.push({ slug: recipe.slug, definition: observed.workflow });
  }
  assert.equal(catalog.size, 11);

  await goal('postgres-finance-atomic-debit-credit', 'Move 125 cents from account 1 to 2, keep account 3 unchanged, and roll back when either leg misses.', async row => {
    const before = snapshot();
    const valid = await run('atomic-debit-credit-double-entry', { from_id: 1, to_id: 2, amount_cents: 125 }).catch(() => null);
    const after = snapshot();
    row.valid = { before, after };
    check('valid transfer changes both legs only', () => {
      assert.ok(valid);
      assert.deepEqual(balances(after), [[1,1075],[2,525],[3,770],[4,100],[5,200]]);
    });
    row.rejected = [];
    for (const [from_id, to_id] of [[1,99],[99,2],[4,2]]) {
      const prior = snapshot();
      const result = await run('atomic-debit-credit-double-entry', { from_id, to_id, amount_cents: 20 }, {}, 'guard-failure').catch(() => null);
      const final = snapshot();
      row.rejected.push({ from_id, to_id, before: prior, after: final });
      check('guard and rollback for ' + from_id + ' -> ' + to_id, () => { assert.ok(result); assert.deepEqual(final, prior); });
    }
  });

  await goal('postgres-correct-exactly-one-order', 'Update one matching row and retain every prior row when zero or multiple rows match.', async row => {
    row.observations = [];
    for (const [id, expected] of [[1,'succeeded'],[99,'guard-failure'],[4,'guard-failure']]) {
      const before = snapshot();
      const runResult = await run('update-must-affect-exactly-one-row', { id, status: 'corrected' }, {}, expected).catch(() => null);
      const after = snapshot();
      row.observations.push({ id, before, after });
      const desired = id === 1 ? before.map(r => r.id === 1 ? { ...r, status: 'corrected' } : r) : before;
      check('shipped exact-one for ' + id, () => { assert.ok(runResult); assert.deepEqual(after, desired); });
    }
    const before = snapshot();
    const result = await run('update-must-affect-exactly-one-row', { id: 4, status: 'must-rollback' },
      { transaction: true }, 'guard-failure').catch(() => null);
    const after = snapshot();
    row.configured = { before, after, passed: Boolean(result) && hash(before) === hash(after) };
  });

  await goal('postgres-export-ordered-ledger', 'Stream the events table across more than two fetch batches and return one exact ordered array.', async row => {
    const since = '2026-01-01T00:00:01';
    const oracle = JSON.parse(psql("SELECT json_agg(json_build_array(id,to_char(created_at,'YYYY-MM-DD\"T\"HH24:MI:SS'),amount_cents) ORDER BY created_at) FROM events WHERE created_at >= timestamp '2026-01-01 00:00:01'"));
    const result = await run('export-large-table-stream', { table_name: 'events', since });
    if (result.output === null && result.execution.held) { row.status = 'failed'; row.actual = { returnedRows: null, expectedRows: oracle.length, expectedHash: hash(oracle), held: true }; return; }
    const tuples = result.output.map(r => [r.id, r.created_at.slice(0,19), r.amount_cents]);
    row.comparison = { expectedCount: oracle.length, observedCount: tuples.length, expectedHash: hash(oracle), actualHash: hash(tuples),
      expectedFirst: oracle[0], expectedLast: oracle.at(-1), observedFirst: tuples[0], observedLast: tuples.at(-1) };
    check('exact canonical row content and order', () => assert.deepEqual(tuples, oracle));
  });

  const table = { schema_name: 'public', table_name: 'events' };
  await goal('postgres-verify-ledger-table-and-index', 'Find the ledger, inspect its schema/index and obtain activity/storage context.', async () => {
    for (const slug of ['list-tables','list-schemas','describe-table','list-indexes','active-connections','table-bytes']) {
      const result = await run(slug, ['describe-table','list-indexes'].includes(slug) ? table : {});
      check('metadata ' + slug, () => {
        assert.ok(Array.isArray(result.output) && result.output.length);
        if (slug === 'list-tables') assert.ok(result.output.some(r => r.table_name === 'events'));
        if (slug === 'list-schemas') assert.ok(result.output.some(r => r.schema_name === 'public'));
        if (slug === 'describe-table') assert.deepEqual(result.output.map(r => r.column_name), ['id','created_at','amount_cents']);
        if (slug === 'list-indexes') assert.ok(result.output.some(r => r.index_name === 'events_pkey' && r.is_unique));
      });
    }
  });
  await goal('postgres-count-ledger-rows', 'Return an exact ledger row count independently verified with psql.', async row => {
    const expected = Number(psql('SELECT COUNT(*) FROM events'));
    const result = await run('row-count', table);
    row.actual = { expected, observed: result.output ? Number(result.output[0]?.n) : null };
    check('exact count', () => assert.equal(row.actual.observed, expected));
    const configured = await run('row-count', table, { query: 'SELECT COUNT(*) AS n FROM public.events', params: [] });
    row.configured = { observed: configured.output ? Number(configured.output[0]?.n) : null, expected };
  });
  await goal('postgres-find-latest-ledger-entries', 'Read exactly the newest three business events in descending timestamp order.', async row => {
    const expected = psql('SELECT id FROM events ORDER BY created_at DESC LIMIT 3').split('\n').map(Number);
    const result = await run('recent-rows', { ...table, limit: 3 });
    row.actual = { expected, output: result.output };
    check('latest IDs', () => assert.deepEqual(result.output?.map(r => r.id), expected));
    const configured = await run('recent-rows', { ...table, limit: 3 },
      { query: 'SELECT * FROM public.events ORDER BY created_at DESC LIMIT $1', params: ['${input.limit}'] });
    row.configured = { expected, observed: configured.output?.map(r => r.id) ?? null };
  });
  try { report.directControls = await directControls(boot.tenant_id); }
  catch (error) { report.directControlBlocker = String(error.message).split('\n')[0]; }
} catch (error) {
  report.fixtureError = String(error.message).split('\n')[0];
  process.exitCode = 1;
} finally {
  report.finished = new Date().toISOString();
  writeFileSync(join(evidence, 'business-receipt.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  if (model) await new Promise(resolve => model.close(resolve));
}

async function directControls(tenant) {
  const controls = [];
  report.directControls = controls;
  let invocation;
  const modelCredential = randomUUID();
  model = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' ||
      req.headers.authorization !== 'Bearer ' + modelCredential) {
      res.writeHead(404).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const toolName = invocation?.tool ?? 'call_connector';
    const prior = body.messages.some(message => message.tool_calls?.some(call => call.function.name === toolName));
    const user = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content);
    const allowed = body.tools?.some(tool => tool.function.name === toolName);
    // Beyond the provider's tool limit the engine offers a search that loads the workflow tool for the next step.
    const searched = body.messages.some(message => message.tool_calls?.some(call => call.function.name === SEARCH_TOOL));
    const searchable = !allowed && !searched && body.tools?.some(tool => tool.function.name === SEARCH_TOOL);
    const call = invocation && user?.includes(invocation.marker) && !prior && (allowed || searchable) ? {
      index: 0, id: 'call_' + invocation.marker + (allowed ? '' : '_search'), type: 'function',
      function: allowed ? { name: toolName, arguments: JSON.stringify(invocation.args) }
        : { name: SEARCH_TOOL, arguments: JSON.stringify({ query: toolName }) },
    } : null;
    if (invocation && user?.includes(invocation.marker)) invocation.modelEvents.push({ offered: allowed, requested: Boolean(call), prior });
    const meta = { id: 'postgres-control-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic PostgreSQL control finished.';
    const finish = call ? 'tool_calls' : 'stop';
    const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...meta, usage,
        object: 'chat.completion', choices: [{ index: 0, finish_reason: finish,
          message: { role: 'assistant', content, ...(call && { tool_calls: [call] }) } }] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frame = (choices, extra) => res.write('data: ' + JSON.stringify({ ...meta,
      object: 'chat.completion.chunk', choices, ...extra }) + '\n\n');
    frame([{ index: 0, delta: { role: 'assistant', ...(call ? { tool_calls: [call] } : { content }) }, finish_reason: null }]);
    frame([{ index: 0, delta: {}, finish_reason: finish }]);
    frame([], { usage });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const set = (path, value, workspace = false) => api('/v1/settings/' + path + (workspace ? '?tenant=' + tenant : ''),
    { method: 'PUT', body: { value } });
  await set('llm.providers.openai.base_url', 'http://127.0.0.1:' + model.address().port + '/v1');
  await set('llm.providers.openai.api_key', modelCredential);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', true);
  await set('llm.provider', 'openai', true);
  await set('llm.api_key', modelCredential, true);
  const revision = (await api('/v1/settings')).active_revision;
  for (let i = 0; i < 35; i++) {
    if (readFileSync('engine.private.log', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) break;
    await pause(250);
  }
  const page = session.page;
  const member = await api('/v1/identity/users', { method: 'POST', status: 201, body: {
    email: 'ledger-clerk@example.test', display_name: 'Synthetic ledger clerk', role: 'member', invite: {},
  } });
  const priorKey = key;
  key = undefined;
  try {
    key = (await api('/v1/identity/invites/redeem', { method: 'POST', body: { token: member.invite.plaintext_token } })).api_key;
    const memberSession = await signIn();
    await page.close();
    session = memberSession;
  } finally { key = priorKey; }

  async function approved(id, sql, parameters, expected, workflow, expectedRun = 'succeeded', expectedCode) {
    const before = snapshot();
    const marker = 'ledger-' + randomUUID().slice(0, 8);
    const row = { id, sql, parameters, expected, before, modelEvents: [] };
    controls.push(row);
    invocation = { marker, tool: workflow ? 'wf_' + workflow.draftSlug : 'call_connector',
      args: workflow ? workflow.input : { connector_id: connector.id, sql, parameters, allow_writes: true }, modelEvents: row.modelEvents };
    row.tool = invocation.tool;
    const page = session.page;
    const started = performance.now();
    try {
      await page.goto(base + '/cockpit/chat/new');
      await page.getByTestId('chat-composer-input').fill('Run the reviewed synthetic merchant operation ' +
        (workflow ? workflow.draftSlug + ' ' : '') + 'using Owned merchant datastore. Reference ' + marker);
      await page.getByTestId('chat-composer-submit').click();
      const allow = page.getByRole('button', { name: 'Allow once', exact: true }).first();
      await allow.waitFor({ timeout: 14000 });
      row.approvalText = workflow ? (await page.getByTestId('chat-workspace').innerText()).slice(-2400)
        : await page.getByTestId(/^chat-(message-[0-9]+-)?approval$/).filter({ visible: true }).first().innerText();
      assert.deepEqual(snapshot(), before);
      await page.screenshot({ path: join(evidence, id + '-approval.png') });
      const captures = [];
      const listener = response => {
        if (response.request().method() === 'POST' && new URL(response.url()).pathname.includes('conversations')) {
          captures.push({ path: new URL(response.url()).pathname, status: response.status() });
        }
      };
      page.on('response', listener);
      const [decision] = await Promise.all([
        page.waitForResponse(response => response.request().method() === 'POST' &&
          /\/cards\/[^/]+\/act$/.test(new URL(response.url()).pathname)),
        allow.click(),
      ]);
      row.decisionStatus = decision.status();
      if (workflow) {
        let fetchedArtifact;
        for (let i = 0; i < 35; i++) {
          const list = await api('/v1/executions?workflow_id=' + workflow.review.workflow);
          const candidate = (list.items ?? list).find(run => run.request_source === 'chat' &&
            run.hold_writes !== true && ['succeeded', 'failed', 'timed_out'].includes(run.status));
          if (candidate) {
            const path = '/v1/executions/' + (candidate.execution_id ?? candidate.id);
            const detail = await api(path);
            const steps = await api(path + '/steps');
            const step = (steps.items ?? steps)[0];
            const preview = step?.output_preview;
            row.liveRun = { id: candidate.execution_id ?? candidate.id, outcome: detail.outcome, status: detail.status,
              stepError: step?.error, resultSha256: step?.result_sha256, rowCount: step?.request_meta?.row_count,
              ...((id.startsWith('count') || id.startsWith('recent')) && { output: preview }),
              offloaded: Boolean(step?.result_storage_uri), previewCount: Array.isArray(preview) ? preview.length : null,
              ...(Array.isArray(preview) && { previewHash: hash(preview) }) };
            if (id.startsWith('export') && step?.result_storage_uri) {
              const artifact = new URL(step.result_storage_uri);
              const localStore = new URL(process.env.QA_PG_ARTIFACT_ORIGIN);
              assert.equal(artifact.protocol, 's3:');
              assert.equal(artifact.hostname, 'subkit');
              assert.equal(localStore.hostname, '127.0.0.1');
              const content = execFileSync('curl', ['--noproxy', '*', '-fsS', '--max-time', '15',
                '--aws-sigv4', 'aws:amz:us-east-1:s3', '--user', 'subkit:' + process.env.QA_OBJECT_STORAGE_SECRET_ACCESS_KEY,
                localStore.origin + '/subkit' + artifact.pathname], { maxBuffer: 4 * 1024 * 1024 });
              row.artifact = { bytes: content.length, actualSha256: createHash('sha256').update(content).digest('hex') };
              assert.equal(row.artifact.actualSha256, row.liveRun.resultSha256);
              fetchedArtifact = JSON.parse(content.toString('utf8'));
            }
            break;
          }
          await pause(300);
        }
        if (!row.liveRun) {
          const runs = await api('/v1/executions?workflow_id=' + workflow.review.workflow);
          row.runs = (runs.items ?? runs).map(run => ({ status: run.status, source: run.request_source, held: run.hold_writes }));
        }
        assert.equal(row.liveRun?.status, expectedRun, 'one-shot SQL outcome');
        if (expectedCode) assert.equal(row.liveRun.stepError?.code, expectedCode);
        if (id.startsWith('export')) {
          const conversation = new URL(page.url()).pathname.split('/').at(-1);
          const oracle = JSON.parse(psql("SELECT json_agg(json_build_array(id,to_char(created_at,'YYYY-MM-DD\"T\"HH24:MI:SS'),amount_cents) ORDER BY created_at) FROM events"));
          const findRows = value => {
            if (Array.isArray(value) && value.length && value.every(r => r && Number.isInteger(r.id) &&
              typeof r.created_at === 'string' && typeof r.amount_cents === 'number')) return value;
            if (value && typeof value === 'object') return Object.values(value).map(findRows).find(Boolean);
          };
          row.export = { expectedCount: oracle.length, expectedHash: hash(oracle), observedCount: null };
          if (fetchedArtifact) {
            const rows = findRows(fetchedArtifact);
            const tuples = rows?.map(r => [r.id,r.created_at.slice(0,19),r.amount_cents]);
            row.export = { ...row.export, observedCount: tuples?.length ?? null, observedHash: hash(tuples ?? null),
              first: tuples?.[0], last: tuples?.at(-1), source: 'signed engine step artifact in disposable object store' };
            assert.deepEqual(tuples, oracle);
          }
          for (let i = 0; !fetchedArtifact && i < 15; i++) {
            const conversationData = await api('/v1/conversations/' + conversation, { page });
            const rows = findRows(conversationData.tool_calls) ?? findRows(conversationData.messages);
            if (rows) {
              const tuples = rows.map(r => [r.id,r.created_at.slice(0,19),r.amount_cents]);
              row.export = { ...row.export, observedCount: tuples.length, observedHash: hash(tuples),
                first: tuples[0], last: tuples.at(-1) };
              assert.deepEqual(tuples, oracle);
              break;
            }
            await pause(300);
          }
          assert.equal(row.export.observedCount, oracle.length, 'full cursor result readable from conversation');
        }
      } else {
        await page.getByText('Synthetic PostgreSQL control finished.', { exact: true }).last().waitFor({ timeout: 14000 });
      }
      page.off('response', listener);
      row.approvalHttp = captures;
      row.after = snapshot();
      row.chat = new URL(page.url()).pathname;
      row.renderedPostApproval = (await page.getByTestId('chat-workspace').innerText()).slice(-2400);
      const actual = id.startsWith('transfer') ? balances(row.after) : row.after.map(item => [item.physical_id, item.status]);
      assert.deepEqual(actual, expected);
      if (workflow && /^(count|recent|export)/.test(id)) {
        await page.goto(base + '/cockpit/runs/' + row.liveRun.id);
        await openRunStep(page, 0);
        const technical = page.getByTestId('run-step-technical');
        await technical.getByTestId('run-step-technical-toggle').click();
        const output = technical.getByTestId('run-step-output');
        await output.waitFor({ timeout: 5000 });
        const rendered = await output.innerText();
        if (id.startsWith('export')) {
          row.visibleOutput = { chars: rendered.length, start: rendered.slice(0, 350),
            end: rendered.slice(-350), fullLastTimestampPresent: rendered.includes('2026-01-01T00:37:30') };
          row.visibleActions = await page.getByTestId('run-step-sheet').getByRole('button').allTextContents();
        } else {
          row.visibleOutput = rendered;
        }
        await output.scrollIntoViewIfNeeded();
        await output.screenshot({ path: join(evidence, id + '-result.png'), animations: 'disabled' });
      }
      row.status = 'passed';
    } catch (error) {
      row.after = snapshot();
      row.renderedAfterRefusal = await page.getByTestId('chat-workspace').innerText({ timeout: 2000 })
        .then(text => text.slice(-2400), () => null);
      row.status = id.startsWith('export') && row.liveRun?.status === 'succeeded' ? 'output-unverified'
        : workflow && row.decisionStatus === 200 ? 'failed' : 'inconclusive';
      row.error = String(error.message).split('\n').slice(0, 4).join('\n');
    } finally {
      row.elapsedMs = Math.round(performance.now() - started);
      writeFileSync(join(evidence, 'control-progress.json'), JSON.stringify(controls, null, 2) + '\n');
    }
  }
  if (process.env.QA_PG_OPERATIONS_ONLY) {
    current = { attempts: [], http: [] };
    report.operations = current;
    const baseline = snapshot().map(row => [row.physical_id, row.status]);
    for (const table_name of process.env.QA_PG_RECENT_ONLY ? [] : ['events','empty_events']) {
      const oracle = JSON.parse(psql("SELECT json_build_object('schema','public','table','" + table_name +
        "','oid','public." + table_name + "'::regclass::oid,'rows',count(*)) FROM public." + table_name));
      const input = { schema_name: 'public', table_name };
      for (const configured of [false, true]) {
        await run('row-count', input, configured ? { query: 'SELECT COUNT(*) AS n FROM public.' + table_name, params: [] } : {}).catch(() => null);
        await approved('count-' + table_name + (configured ? '-configured' : '-shipped'), null, null, baseline, current.attempts.at(-1));
        const row = controls.at(-1);
        row.count = { oracle, output: row.liveRun?.output, observed: row.liveRun?.output?.length === 1 ? Number(row.liveRun.output[0].n) : null };
        row.businessStatus = row.count.observed === oracle.rows ? 'passed' : 'failed';
      }
    }
    const input = { schema_name: 'public', table_name: 'events', limit: 3 };
    const oracle = psql('SELECT id FROM events ORDER BY created_at DESC LIMIT 3').split('\n').map(Number);
    for (const configured of [false, true]) {
      await run('recent-rows', input, configured ? {
        query: 'SELECT * FROM public.events ORDER BY created_at DESC LIMIT $1', params: ['${input.limit}'],
      } : {}).catch(() => null);
      await approved('recent-' + (configured ? 'configured' : 'shipped'), null, null, baseline, current.attempts.at(-1));
      const row = controls.at(-1);
      row.recent = { oracle, observed: row.liveRun?.output?.map(item => item.id ?? item.column_name) };
      row.businessStatus = JSON.stringify(row.recent.observed) === JSON.stringify(oracle) ? 'passed' : 'failed';
    }
    if (!process.env.QA_PG_RECENT_ONLY) {
      await run('export-large-table-stream', { table_name: 'events', since: '2026-01-01T00:00:01' }).catch(() => null);
      await approved('export-shipped-one-shot', null, null, baseline, current.attempts.at(-1));
    }
    current = undefined;
    return controls;
  }
  if (!process.env.QA_PG_EXPORT_ONLY) {
    const stockTransfer = report.cases[0].attempts[0];
    if (stockTransfer?.execution?.held) {
      await approved('transfer-shipped-one-shot', null, null, [[1,1075],[2,525],[3,770],[4,100],[5,200]], stockTransfer);
    }
    const transfer = "WITH matched AS MATERIALIZED (SELECT id FROM accounts WHERE id IN ($1,$2) FOR UPDATE), ok AS (SELECT COUNT(*)=2 AND COUNT(DISTINCT id)=2 AS valid FROM matched) UPDATE accounts SET balance_cents=balance_cents+CASE WHEN id=$1 THEN -$3::integer ELSE $3::integer END WHERE id IN ($1,$2) AND (SELECT valid FROM ok) RETURNING id,balance_cents";
    if (snapshot()[0].balance_cents === 1200)
      await approved('transfer-valid', transfer, [1,2,125], [[1,1075],[2,525],[3,770],[4,100],[5,200]]);
    await approved('transfer-missing-credit', transfer, [1,99,20], balances(snapshot()));
    const correct = "WITH matched AS MATERIALIZED (SELECT physical_id FROM accounts WHERE id=$2 FOR UPDATE), exactly_one AS (SELECT MIN(physical_id) AS target FROM matched HAVING COUNT(*)=1) UPDATE accounts SET status=$1 WHERE physical_id=(SELECT target FROM exactly_one) RETURNING physical_id,status";
    for (const id of [1,99,4]) {
      const desired = snapshot().map(r => [r.physical_id, id === 1 && r.id === 1 ? 'corrected' : r.status]);
      await approved('order-correction-' + id, correct, ['corrected',id], desired);
    }
    const stockCorrection = report.cases.find(row => row.id === 'postgres-correct-exactly-one-order')?.attempts[2];
    if (stockCorrection?.execution?.held) {
      await approved('order-shipped-duplicate-one-shot', null, null, snapshot().map(row => [row.physical_id, row.status]), stockCorrection);
    }
    const priorCase = current;
    current = { attempts: [], http: [] };
    report.configuredWorkflowSetup = current;
    for (const [name, from_id, to_id, expectedRun] of [['valid',1,2,'succeeded'],['missing-credit',1,99,'failed'],['missing-debit',99,2,'failed']]) {
      const baseline = snapshot();
      const input = { from_id, to_id, amount_cents: 20 };
      const sql = catalog.get('atomic-debit-credit-double-entry').steps[0].sql;
      await run('atomic-debit-credit-double-entry', input, {
        stepRowCount: 1,
        also: sql.also.map(statement => ({ ...statement, params: [20,to_id] })),
      }).catch(() => null);
      const attempt = current.attempts.at(-1);
      const expected = balances(baseline).map(([id, amount]) => [id, name !== 'valid' ? amount : id === 1 ? amount - 20 : id === 2 ? amount + 20 : amount]);
      if (attempt.execution?.held) await approved('transfer-configured-workflow-' + name, null, null, expected, attempt, expectedRun,
        expectedRun === 'failed' ? 'expected_row_count_mismatch' : undefined);
    }
    const baseline = snapshot().map(row => [row.physical_id, row.status]);
    await run('update-must-affect-exactly-one-row', { id: 4, status: 'must-not-commit' }, { transaction: true }).catch(() => null);
    const guarded = current.attempts.at(-1);
    if (guarded.execution?.held)
      await approved('order-configured-workflow-duplicate', null, null, baseline, guarded, 'failed', 'expected_row_count_mismatch');
    current = priorCase;
  }
  const stockExport = report.cases.find(row => row.id === 'postgres-export-ordered-ledger')?.attempts[0];
  if (stockExport?.execution?.held) {
    await approved('export-shipped-one-shot', null, null, snapshot().map(row => [row.physical_id, row.status]), stockExport);
  }
  return controls;
}
