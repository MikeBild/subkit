import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const env = process.env;
const root = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const exec = promisify(execFile);
const release = JSON.parse(env.QA_RELEASE);
const out = { release: release.tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [] };
const proof = [];
let actor;
let reader;
let browser;
const secret = value => value.replace(/wf_live_[\w-]+/g, '[redacted]')
  .replaceAll(env.QA_FIRST_BOOTSTRAP, '[redacted]').replaceAll(process.cwd(), '[fixture]');

async function http(path, status, { method = 'GET', body, key = reader } = {}) {
  const response = await fetch(root + path, { method, headers: {
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    'content-type': 'application/json', 'x-subkit-environment': 'dev',
  }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const data = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ': ' + (data.code ?? response.status));
  return data;
}

async function cli(row, args, key = actor) {
  const opts = { timeout: 45000, maxBuffer: 1024 * 1024, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, TZ: 'Europe/Berlin', LANG: 'C.UTF-8',
    NO_UPDATE_CHECK: '1', NO_COLOR: '1', SUBKIT_ENGINE_URL: root, SUBKIT_API_KEY: key,
  } };
  const result = await exec(env.QA_FIRST_CLI, args, opts).then(
    value => ({ exit: 0, ...value }),
    error => ({ exit: error.code ?? error.signal, stdout: error.stdout ?? '', stderr: error.stderr ?? '' }),
  );
  const receipt = { args, exit: result.exit, stdout: secret(result.stdout), stderr: secret(result.stderr) };
  row.cli.push(receipt);
  return receipt;
}

function events(start) {
  const end = Date.now();
  return readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    let event;
    try { event = JSON.parse(line); } catch { return []; }
    const ts = Date.parse(event.ts);
    if (!Number.isFinite(ts) || ts < start || ts > end || event.action !== 'request.completed') return [];
    return [event];
  });
}

function captured(row, start, method, path, statuses, count = 1, executionId = null) {
  const matching = events(start).filter(event => event.method === method && event.path === path);
  for (const event of matching) proof.push({ case: row.id, timestamp: event.ts, method, path,
    status: event.status, trace_id: event.trace_id ?? null, execution_id: executionId });
  assert.equal(matching.length, count, method + ' ' + path + ' request count');
  for (const event of matching) assert.ok(statuses.includes(event.status), path + ' status ' + event.status);
  return matching;
}

async function check(id, basis, expected, run) {
  const row = { id, basis, expected, status: 'blocked', cli: [], observed: {} };
  out.cases.push(row);
  try {
    const verify = await run(row, row.observed);
    try {
      verify();
      row.status = 'passed';
    } catch (error) {
      row.status = 'failed';
      row.reason = secret(error.message);
    }
  } catch (error) {
    row.reason = secret(error.message);
  } finally {
    if (row.status !== 'passed') process.exitCode = 1;
    writeFileSync(output + '/result.json', JSON.stringify(out, null, 2) + '\n');
    writeFileSync(output + '/engine-requests.jsonl', proof.map(value => JSON.stringify(value)).join('\n') + '\n');
  }
}

async function draft(slug, key = actor) {
  return http('/v1/workflows/drafts', 201, { method: 'POST', key, body: { definition: {
    name: slug, slug, steps: [{ id: 'marker', kind: 'transform', language: 'javascript',
      expression: 'return { marker: ' + JSON.stringify(slug) + ' };' }],
  } } });
}

async function approve(page, item, input) {
  const path = '/v1/workflows/' + item.workflow_id;
  const params = new URLSearchParams({ environment: 'dev' });
  if (input !== undefined) params.set('input', JSON.stringify(input));
  const preview = await http(path + '/versions/' + item.version_id + '/authority-preview?' + params, 200,
    { key: actor });
  const status = await page.evaluate(async ({ path, version, preview }) => {
    const session = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path + '/execution-authorities', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-subkit-csrf': session.csrf_token },
      body: JSON.stringify({ workflow_version_id: version, execution_environment: 'dev',
        expected_manifest_digest: preview.digest, valid_from: preview.suggested_bounds?.valid_from,
        valid_until: preview.suggested_bounds?.valid_until, max_runs: 8,
        activation: { expected_current_version_id: null } }),
    });
    return response.status;
  }, { path, version: item.version_id, preview });
  assert.equal(status, 201);
}

async function init() {
  const boot = await http('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'qa27@example.test',
    tenant_name: 'Synthetic CLI Package 27', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const issue = (owner, name, key) => http('/v1/identity/api-keys', 201, { method: 'POST', key, body: {
    owner_kind: 'user', owner_id: owner, name,
  } });
  actor = (await issue(boot.user_id, 'Synthetic CLI editor', boot.api_key)).plaintext_key;
  const member = await http('/v1/identity/users', 201, { method: 'POST', key: actor, body: {
    email: 'qa27-reader@example.test', display_name: 'Synthetic inventory reader', role: 'member', invite: {},
  } });
  await http('/v1/identity/invites/redeem', 200, { method: 'POST', key: actor, body: {
    token: member.invite.plaintext_token,
  } });
  reader = (await issue(member.id, 'Synthetic HTTP reader', actor)).plaintext_key;
  const { chromium } = await import('/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(root);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(actor);
  await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 3000 }).then(() => true, () => false)) await skip.click();
  return page;
}

try {
  const page = await init();
  if (env.QA_PACKAGE27_ROUND) {
    const load = { '2': () => import('./round2.mjs'), '3': () => import('./round3.mjs'), '4': () => import('./round4.mjs'), '5': () => import('./round5.mjs') }[env.QA_PACKAGE27_ROUND];
    assert.ok(load, 'Unknown package round');
    const { runRound } = await load();
    await runRound({ actor, reader, page, root, output, http, cli, check, draft, approve, captured });
  } else {
  await check('cli-concurrent-workflow-metadata-patches-retain-both-edits',
    'apps/engine/src/api/operations/workflows.ts:94-107,347-352,393-399 (OpenAPI PATCH)',
    'Two field-specific patches retain both Unicode edits and keep the original slug and active definition.', async (row, observed) => {
      const item = await draft('qa27-concurrent-metadata');
      await approve(page, item);
      const path = '/v1/workflows/' + item.workflow_id;
      const select = value => ({ name: value.name, description: value.description, slug: value.slug,
        definition: value.definition, current_version_id: value.current_version_id });
      observed.before = select(await http(path, 200));
      const history = async () => (await http(path + '/history', 200)).items.map(
        ({ id, version, checksum, dag }) => ({ id, version, checksum, dag }));
      observed.historyBefore = await history();
      assert.ok(observed.historyBefore.some(version => version.id === observed.before.current_version_id));
      assert.equal(observed.before.slug, 'qa27-concurrent-metadata');
      assert.ok(observed.before.definition);
      const expectedName = 'Übergabe — 東京';
      const expectedDescription = 'Équipe de nuit · 50%';
      const start = Date.now();
      const results = await Promise.all([
        cli(row, ['workflows', 'patch', item.workflow_id, '--name', expectedName, '--json']),
        cli(row, ['workflows', 'patch', item.workflow_id, '--description', expectedDescription, '--json'], reader),
      ]);
      observed.after = select(await http(path, 200));
      observed.historyAfter = await history();
      captured(row, start, 'PATCH', path + '/metadata', [200, 400, 403, 409, 500], 2);
      captured(row, start, 'GET', path, [200]);
      captured(row, start, 'GET', path + '/history', [200]);
      return () => {
        assert.deepEqual(results.map(result => result.exit), [0, 0]);
        assert.deepEqual(observed.historyAfter, observed.historyBefore);
        assert.deepEqual(observed.after, { ...observed.before, name: expectedName, description: expectedDescription });
      };
    });

  await check('cli-page-only-files-linked-to-selected-workflow',
    'apps/engine/src/api/operations/files.ts:65-85 and apps/engine/src/api/files-schemas.ts:193-225 (OpenAPI list)',
    'Page size one returns each of the two files linked to the selected workflow run once, reports a total of two, and excludes the distractor.', async (row, observed) => {
      const selected = await draft('qa27-file-inventory');
      const other = await draft('qa27-file-distractor');
      const startFixture = async item => {
        await approve(page, item);
        const run = await http('/v1/executions', 200, { method: 'POST', key: actor, body: {
          source: 'saved', workflow_id: item.workflow_id, request_source: 'api',
        } });
        assert.equal(run.status, 'succeeded');
        return run.execution_id;
      };
      const selectedRun = await startFixture(selected);
      const otherRun = await startFixture(other);
      const fixture = [];
      for (const [name, run] of [['Zürich 東京.txt', selectedRun], ['Český 50%.txt', selectedRun], ['Decoy.txt', otherRun]]) {
        writeFileSync(name, 'Synthetic attachment: ' + name + '\n');
        const uploaded = await cli(row, ['files', 'upload', name, '--link-to', 'workflow_run:' + run, '--json']);
        assert.equal(uploaded.exit, 0, uploaded.stderr);
        fixture.push({ id: JSON.parse(uploaded.stdout).id, filename: name });
      }
      const link = 'workflow_run:' + selectedRun;
      const names = data => data.items.map(({ id, filename }) => ({ id, filename }));
      const sort = rows => rows.slice().sort((a, b) => a.id.localeCompare(b.id));
      const all = await http('/v1/files?' + new URLSearchParams({ limit: '100' }), 200);
      assert.deepEqual(sort(names(all)), sort(fixture));
      const start = Date.now();
      const first = await cli(row, ['files', 'list', '--linked-to', link, '--limit', '1', '--json']);
      const firstPage = first.exit === 0 ? JSON.parse(first.stdout) : null;
      const second = firstPage?.next_cursor ? await cli(row,
        ['files', 'list', '--linked-to', link, '--limit', '1', '--cursor', firstPage.next_cursor, '--json']) : null;
      const secondPage = second?.exit === 0 ? JSON.parse(second.stdout) : null;
      const oracle = await http('/v1/files?' + new URLSearchParams({ limit: '100', linked_to: link }), 200);
      observed.pages = [firstPage, secondPage].map(page => page && ({
        files: names(page), total: page.total, next_cursor: page.next_cursor ?? null,
      }));
      observed.http = { files: names(oracle), total: oracle.total };
      captured(row, start, 'GET', '/v1/files', [200, 400, 500], second ? 3 : 2);
      return () => {
        assert.deepEqual(sort(observed.http.files), sort(fixture.slice(0, 2)));
        assert.equal(observed.http.total, 2);
        assert.ok(observed.pages[0]?.next_cursor);
        assert.equal(observed.pages[1]?.next_cursor, null);
        for (const result of observed.pages) {
          assert.equal(result.total, 2);
          assert.equal(result.files.length, 1);
        }
        assert.deepEqual(sort(observed.pages.flatMap(entry => entry.files)), sort(fixture.slice(0, 2)));
      };
    });

  await check('cli-start-saved-slug-beyond-first-workflow-page',
    'apps/engine/src/http/reference/first-workflow.en.md:135-147',
    'The documented slug starts its approved workflow and streams its steps even when the workflow is beyond the first 200 catalog entries.', async (row, observed) => {
      const slug = 'qa27-long-catalog-target';
      const target = await draft(slug);
      await approve(page, target);
      for (let offset = 0; offset < 200; offset += 10) {
        await Promise.all(Array.from({ length: 10 }, (_, index) => draft('qa27-catalog-item-' + (offset + index))));
      }
      const first = await http('/v1/workflows?limit=200', 200);
      const next = await http('/v1/workflows?limit=200&offset=200', 200);
      observed.catalog = { firstCount: first.items.length, firstHasTarget: first.items.some(w => w.id === target.workflow_id),
        nextHasTarget: next.items.some(w => w.id === target.workflow_id) };
      assert.deepEqual(observed.catalog, { firstCount: 200, firstHasTarget: false, nextHasTarget: true });
      const executions = async () => (await http('/v1/executions?' + new URLSearchParams({
        workflow_id: target.workflow_id,
      }), 200)).items.map(({ id, workflow_id, status }) => ({ id, workflow_id, status }));
      const args = ['workflows', 'run'];
      const before = await executions();
      assert.equal(before.length, 0);
      const start = Date.now();
      const bySlug = await cli(row, [...args, slug, '--follow', '--environment', 'dev']);
      const afterSlug = await executions();
      const slugId = afterSlug[0]?.id;
      captured(row, start, 'GET', '/v1/workflows', [200]);
      captured(row, start, 'POST', '/v1/executions', [200, 201, 202], slugId ? 1 : 0, slugId ?? null);
      captured(row, start, 'GET', '/v1/executions', [200], 1, slugId ?? null);
      if (slugId) captured(row, start, 'GET', '/v1/executions/' + slugId + '/stream', [200], 1, slugId);
      if (!slugId) {
        await page.goto(root + '/cockpit/workflows/' + target.workflow_id + '#workflow-section-history');
        const noRuns = page.getByText('No runs yet.', { exact: true }).first();
        try {
          await noRuns.waitFor({ timeout: 7500 });
          await page.screenshot({ path: output + '/workflow-history-after-slug.png', animations: 'disabled' });
          observed.screenshot = { captured_at: new Date().toISOString(), surface: 'Cockpit history' };
        } catch (error) {
          observed.screenshot = { unavailable: secret(error.message).slice(0, 600) };
        }
      }
      const controlStart = Date.now();
      const byId = await cli(row, [...args, target.workflow_id, '--follow', '--environment', 'dev']);
      const afterControl = await executions();
      const controlId = afterControl.find(item => !afterSlug.some(prev => prev.id === item.id))?.id;
      captured(row, controlStart, 'POST', '/v1/executions', [200, 201, 202], 1, controlId ?? null);
      assert.ok(controlId);
      captured(row, controlStart, 'GET', '/v1/executions/' + controlId + '/stream', [200], 1, controlId);
      captured(row, controlStart, 'GET', '/v1/executions', [200], 1, controlId);
      assert.equal(byId.exit, 0);
      assert.ok(afterControl.some(item => item.id === controlId && item.status === 'succeeded'));
      observed.execution = { workflow: target.workflow_id, before, afterSlug, afterControl };
      return () => {
        assert.equal(bySlug.exit, 0, bySlug.stderr);
        assert.equal(afterSlug.length, 1);
        assert.equal(afterSlug[0].workflow_id, target.workflow_id);
        assert.equal(afterSlug[0].status, 'succeeded');
        assert.match(bySlug.stdout, /marker/);
      };
    });
  }
} finally {
  await browser?.close();
}
