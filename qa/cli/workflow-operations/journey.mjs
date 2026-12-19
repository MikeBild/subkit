import { abortCase, runRunningAbort, runTerminalAbort } from './abort.mjs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const env = process.env;
// Receipt scenarios write passed, failed or blocked verdicts for their catalog suite.
const receiptMode = ['abort', 'boundaries', 'documents'].includes(env.QA_CLI_OPERATIONS_SCENARIO);
const base = env.QA_BASE;
const root = '/v1/executions';
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [] };
const bytes = Buffer.from([0, 73, 78, 86, 61, 52, 51, 10, 255]);
const digest = value => createHash('sha256').update(value).digest('hex');
const calls = [];
let admin;
let reader;
let browser;
let page;
let fixtureUrl;
let connector;
let held;
const releaseHold = () => { held?.end('{"released":true}'); held = undefined; };
const save = () => writeFileSync(env.QA_FIRST_OUTPUT + '/result.json', JSON.stringify(report, null, 2) + '\n');
const safe = value => String(value).replace(/wf_live_[\w-]+/g, '[redacted]').replaceAll(env.QA_FIRST_BOOTSTRAP, '[redacted]').replaceAll(process.cwd(), '[fixture]').slice(0, 1400);
const request = promisify(execFile);

const receiver = createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const row = { path: req.url };
    if (req.url === '/intake') {
      const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      row.sha256 = digest(Buffer.from(await form.get('document').arrayBuffer()));
      row.marker = form.get('marker');
    }
    if (req.url === '/paired-intake') {
      const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      row.parts = {};
      for (const name of ['order', 'receipt']) {
        const part = form.get(name);
        row.parts[name] = part ? digest(Buffer.from(await part.arrayBuffer())) : null;
      }
    }
    calls.push(row);
    if (req.url === '/hold') {
      held = res;
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ checkpoint: req.url }));
  } catch {
    res.writeHead(400).end();
  }
});

async function http(row, path, expected = 200, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(base + path, { method, headers: {
    ...(admin ? { authorization: 'Bearer ' + admin } : {}),
    'content-type': 'application/json', 'x-subkit-environment': 'dev',
  }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(18000) });
  const json = await response.json().catch(() => null);
  row.http.push({ path, method, status: response.status, code: json?.code ?? json?.error?.code });
  assert.equal(response.status, expected, path + ' ' + (json?.code ?? json?.error?.code ?? ''));
  return json;
}

// Independent HTTP readback as a separate member identity (never the CLI's key).
async function readback(row, path, expected = 200, { raw = false } = {}) {
  assert.ok(reader, 'No independent reader identity');
  const response = await fetch(base + path, { headers: { authorization: 'Bearer ' + reader,
    'x-subkit-environment': 'dev' }, signal: AbortSignal.timeout(18000) });
  const bytes = Buffer.from(await response.arrayBuffer());
  const json = raw ? null : (() => { try { return JSON.parse(bytes.toString('utf8')); } catch { return null; } })();
  row.http.push({ path, method: 'GET', principal: 'independent-reader', status: response.status,
    code: json?.code ?? json?.error?.code });
  assert.equal(response.status, expected, 'Independent readback ' + path + ' ' + (json?.code ?? json?.error?.code ?? ''));
  return raw ? { headers: response.headers, bytes } : json;
}

// Authenticates with exactly the given key over HTTP, independent of the CLI.
async function probe(row, key, label) {
  const response = await fetch(base + '/v1/workflows?limit=1', { headers: { authorization: 'Bearer ' + key,
    'x-subkit-environment': 'dev' }, signal: AbortSignal.timeout(18000) });
  const json = await response.json().catch(() => null);
  const result = { status: response.status, code: json?.code ?? json?.error?.code ?? null };
  row.http.push({ path: '/v1/workflows?limit=1', method: 'GET', principal: 'probed-key', label, ...result });
  return result;
}

async function independentReader(fixture, owner) {
  const member = await http(fixture, '/v1/identity/users', 201, { email: 'workflow-reader@example.test',
    display_name: 'Synthetic independent reader', role: 'member', invite: {} });
  await http(fixture, '/v1/identity/invites/redeem', 200, { token: member.invite.plaintext_token });
  assert.notEqual(member.id, owner, 'The reader must be a separate identity');
  return (await http(fixture, '/v1/identity/api-keys', 201, {
    owner_kind: 'user', owner_id: member.id, name: 'Synthetic independent reader',
  })).plaintext_key;
}

async function cli(row, args, key = admin, engine = base) {
  const options = { timeout: 24000, env: { PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME,
    NO_UPDATE_CHECK: '1', NO_COLOR: '1', SUBKIT_ENGINE_URL: engine, SUBKIT_API_KEY: key } };
  const result = await request(env.QA_FIRST_CLI, args, options).then(value => ({ ...value, exit: 0 }),
    error => ({ stdout: error.stdout ?? '', stderr: error.stderr ?? '', exit: error.code ?? 'spawn-error' }));
  row.cli.push({ args, exit: result.exit, stdout: safe(result.stdout), stderr: safe(result.stderr) });
  return result;
}

async function check(id, expected, run) {
  if (receiptMode) {
    const row = await abortCase(id, expected, run, safe);
    report.cases.push(row);
    writeFileSync(env.QA_FIRST_OUTPUT + '/' + id + '.json', JSON.stringify(row, null, 2) + '\n');
    save();
    return;
  }
  const row = { id, expected, cli: [], http: [], observed: {} };
  report.cases.push(row);
  try {
    await run(row, row.observed);
    row.status = 'passed';
  } catch (error) {
    row.status = 'inconclusive';
    row.reason = safe(error.message);
    process.exitCode = 1;
  }
  save();
}

async function signin(key) {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE || '/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE || '/usr/bin/chromium' });
  page = await browser.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
}

async function workflow(row, slug, steps, inputSchema, input, options = {}) {
  const draft = await http(row, '/v1/workflows/drafts', 201, {
    definition: { name: slug, slug, steps, ...(inputSchema ? { input_schema: inputSchema } : {}), ...options },
  });
  const path = '/v1/workflows/' + draft.workflow_id;
  const version = draft.version_id;
  const preview = await http(row, path + '/versions/' + version + '/authority-preview?environment=dev'
    + (input ? '&' + new URLSearchParams({ input: JSON.stringify(input) }) : ''));
  const approval = await page.evaluate(async ({ path, version, preview }) => {
    const session = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path + '/execution-authorities', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-subkit-csrf': session.csrf_token },
      body: JSON.stringify({ workflow_version_id: version, execution_environment: 'dev',
        expected_manifest_digest: preview.digest, valid_from: preview.suggested_bounds?.valid_from,
        valid_until: preview.suggested_bounds?.valid_until, max_runs: 10,
        activation: { expected_current_version_id: null } }),
    });
    const body = await response.json();
    return { status: response.status, code: body.code ?? body.error?.code };
  }, { path, version, preview });
  row.http.push({ path: path + '/execution-authorities', status: approval.status, code: approval.code });
  assert.equal(approval.status, 201, 'Human approval: ' + approval.code);
  return draft.workflow_id;
}

const transform = (id, marker) => ({ id, kind: 'transform', language: 'javascript',
  expression: 'return { checkpoint: ' + JSON.stringify(marker) + ' };' });
const outbound = (id, path, method = 'GET', extras = {}) => ({
  id, kind: 'request', connector_id: connector, method, path,
  boundary: { variables: {}, max_body_bytes: method === 'POST' ? 4096 : 0, max_calls: 1 }, ...extras,
});
async function until(read, accept) {
  for (let n = 0; n < 70; n++) {
    const value = await read();
    if (accept(value)) return value;
    await delay(150);
  }
  if (receiptMode) assert.fail('Independent readback did not settle');
  throw new Error('Independent readback did not settle');
}
function launch(args) {
  return spawn(env.QA_FIRST_CLI, args, {
    env: { PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: admin,
      NO_UPDATE_CHECK: '1', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
  });
}
function executionId(result) {
  const { execution_id: id } = JSON.parse(result.stdout);
  assert.match(id, /^[a-f0-9-]{36}$/);
  return id;
}

try {
  await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
  fixtureUrl = 'http://127.0.0.1:' + receiver.address().port;
  const fixture = { http: [] };
  const boot = await http(fixture, '/v1/bootstrap/complete', 200, { token: env.QA_FIRST_BOOTSTRAP,
    admin_email: 'workflow-qa@example.test', tenant_name: 'Synthetic Workflow Operations',
    llm_provider: 'mock', llm_api_key: 'mock' });
  admin = boot.api_key;
  const person = await http(fixture, '/v1/identity/api-keys', 201, {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic operator',
  });
  admin = person.plaintext_key;
  await http(fixture, '/v1/settings/egress.mode', 200, { value: 'permissive' }, 'PUT');
  connector = (await http(fixture, '/v1/connectors', 201, {
    name: 'Operations receiver', slug: 'operations-receiver', driver: 'http', environment: 'dev',
    base_url: fixtureUrl, auth_type: 'none',
  })).id;
  await signin(admin);
  // Since #1436 API-key file downloads follow the workspace Egress rule (default Ask = 409).
  await allowWorkspaceEgressWithKey(base, admin);
  if (['boundaries', 'resume-and-names'].includes(env.QA_CLI_OPERATIONS_SCENARIO)) reader = await independentReader(fixture, boot.user_id);

  if (env.QA_CLI_OPERATIONS_SCENARIO === 'abort') {
    const ports = { check, cli, executionId, http, root, transform, workflow, calls, outbound, until, releaseHold };
    await runRunningAbort(ports);
    await runTerminalAbort(ports);
  } else if (env.QA_CLI_OPERATIONS_SCENARIO === 'boundaries') {
    const { runExpiringKey, runInventoryMaximumPage, runOffsetWindows, runUnicodeDefaultDownload } = await import('./boundaries.mjs');
    const ports = { check, cli, digest, executionId, http, probe, readback, transform, workflow };
    // The inventory runs first: its continuation counts every file in the tenant.
    await runInventoryMaximumPage(ports);
    await runOffsetWindows(ports);
    await runExpiringKey(ports);
    await runUnicodeDefaultDownload(ports);
  } else if (env.QA_CLI_OPERATIONS_SCENARIO === 'documents') {
    const { runInvalidDestinationDownload, runPairedDocuments, runSlowPipelineDownload } = await import('./documents.mjs');
    const ports = { admin, base, calls, check, cli, digest, executionId, http, launch, outbound, root, workflow };
    await runPairedDocuments(ports);
    await runSlowPipelineDownload(ports);
    await runInvalidDestinationDownload(ports);
  } else if (env.QA_CLI_OPERATIONS_SCENARIO === 'resume-and-names') {
    const { runContinuity } = await import('./resume-and-names.mjs');
    await runContinuity({ admin, base, calls, check, cli, digest, executionId, http, outbound, readback,
      releaseHold: () => {
        const response = held;
        held = undefined;
        if (!response) return;
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{"checkpoint":"released"}');
      },
      root, transform, until, workflow });
  } else if (env.QA_CLI_OPERATIONS_SCENARIO === 'reject-and-recover') {
    const { runRejections } = await import('./reject-and-recover.mjs');
    await runRejections({ admin, boot, base, check, cli, digest, executionId, http, launch, root, transform, workflow });
  } else if (env.QA_CLI_OPERATIONS_SCENARIO === 'results-and-rules') {
    const { runResultsAndRules } = await import('./results-and-rules.mjs');
    await runResultsAndRules({ base, check, cli, connector, digest, executionId, http, root,
      transform, until, workflow });
  } else {
    await runWorkflowOperations();
  }
} catch (error) {
  report.fixture_error = safe(error.message);
  process.exitCode = 1;
} finally {
  if (receiptMode) {
    process.exitCode = report.cases.some(row => row.status === 'failed') ? 0
      : report.fixture_error || report.cases.some(row => row.status === 'blocked') ? 77 : 0;
  }
  held?.end();
  await browser?.close();
  receiver.closeAllConnections();
  receiver.close();
  save();
}

async function runWorkflowOperations() {
  await check('cli-share-existing-file-with-second-owner',
    'Attach one existing file to two real resources without duplicating the object or changing its bytes.',
    async (row, observed) => {
      const second = await http(row, '/v1/connectors', 201, {
        name: 'Secondary operations receiver', slug: 'operations-secondary', driver: 'http',
        environment: 'dev', base_url: fixtureUrl, auth_type: 'none',
      });
      const first = 'connector:' + connector;
      const other = 'connector:' + second.id;
      const linked = async owner => (await http(row, '/v1/files?' + new URLSearchParams({ linked_to: owner }))).items.map(item => item.id);
      writeFileSync('shift-receipt.bin', bytes);
      const upload = await cli(row, ['files', 'upload', 'shift-receipt.bin', '--link-to', first, '--json']);
      assert.equal(upload.exit, 0);
      const { id } = JSON.parse(upload.stdout);
      observed.before = [await linked(first), await linked(other)];
      const link = await cli(row, ['files', 'link', id, '--to', other]);
      assert.equal(link.exit, 0);
      observed.after = [await linked(first), await linked(other)];
      const list = await http(row, '/v1/files');
      observed.objects = list.items.filter(item => item.filename === 'shift-receipt.bin').map(item => item.id);
      const download = await fetch(base + '/v1/files/' + id + '/content',
        { headers: { authorization: 'Bearer ' + admin }, signal: AbortSignal.timeout(10000) });
      observed.sha256 = digest(Buffer.from(await download.arrayBuffer()));
      assert.deepEqual(observed.before, [[id], []]);
      assert.deepEqual(observed.after, [[id], [id]]);
      assert.deepEqual(observed.objects, [id]);
      assert.equal(download.status, 200);
      assert.equal(observed.sha256, digest(bytes));
    });

  await check('cli-correlate-incident-window-with-cli-only-executions',
    'Source and absolute half-open time filters retain only the intended CLI execution across mixed origins.',
    async (row, observed) => {
      const id = await workflow(row, 'incident-checkpoint', [transform('report', 'incident')]);
      const start = async () => {
        const run = await cli(row, ['workflows', 'run', id]);
        assert.equal(run.exit, 0);
        return executionId(run);
      };
      const old = await start();
      await delay(100);
      const from = new Date().toISOString();
      const selected = await start();
      const api = await http(row, root, 200, { source: 'saved', workflow_id: id, input: {}, request_source: 'api' });
      const exact = await http(row, root + '/' + selected);
      const simultaneous = await http(row, root + '/' + api.execution_id);
      const older = await http(row, root + '/' + old);
      const upper = await start();
      const outside = await http(row, root + '/' + upper);
      const to = outside.started_at;
      const result = await cli(row, ['executions', 'list', '--source', 'cli', '--from', from, '--to', to, '--json']);
      assert.equal(result.exit, 0);
      const parsed = JSON.parse(result.stdout);
      observed.included = (Array.isArray(parsed) ? parsed : parsed.items).map(item => item.id);
      observed.oracle = [older, exact, simultaneous, outside].map(item => ({ id: item.id,
        source: item.request_source, started: item.started_at, status: item.status }));
      observed.window = { from, to };
      assert.ok(Date.parse(older.started_at) < Date.parse(from));
      assert.ok(Date.parse(exact.started_at) >= Date.parse(from) && Date.parse(exact.started_at) < Date.parse(to));
      assert.ok(Date.parse(simultaneous.started_at) >= Date.parse(from) && Date.parse(simultaneous.started_at) < Date.parse(to));
      assert.deepEqual(observed.oracle.map(item => item.source), ['cli', 'cli', 'api', 'cli']);
      assert.deepEqual(observed.included, [selected]);
    });

  await runRunningAbort({ check, cli, http, root, transform, workflow, calls, outbound, until, releaseHold });

  await check('cli-run-saved-workflow-with-local-document-input',
    'A CLI local document becomes the workflow multipart part while the separately supplied marker survives.',
    async (row, observed) => {
      const fn = 'delivery-input.bin';
      writeFileSync(fn, bytes);
      const inputSchema = { type: 'object', properties: { document: { type: 'object' }, marker: { type: 'string' } },
        required: ['document', 'marker'] };
      const step = outbound('deliver', '/intake', 'POST', { multipart: [
        { name: 'document', file: '${input.document}' }, { name: 'marker', value: '${input.marker}' },
      ] });
      const id = await workflow(row, 'deliver-named-document', [step], inputSchema);
      const result = await cli(row, ['workflows', 'run', id, '--input', '{"marker":"route-43"}',
        '--input-file', 'document=' + fn]);
      const receipt = calls.find(call => call.path === '/intake');
      observed.receiver = receipt ?? null;
      assert.equal(result.exit, 0);
      const execution = await http(row, root + '/' + executionId(result));
      observed.state = execution.status;
      observed.marker = execution.input?.marker;
      assert.equal(observed.state, 'succeeded');
      assert.equal(observed.marker, 'route-43');
      assert.deepEqual(receipt, { path: '/intake', sha256: digest(bytes), marker: 'route-43' });
    });
}
