import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { readFileSync, writeFileSync } from 'node:fs';

const { QA_BASE: base, QA_FIRST_BOOTSTRAP: token, QA_AUDIT_OUTPUT: output } = process.env;
const result = { started: new Date().toISOString(), receipts: [], goals: [] };
const cliDocs = 'apps/engine/src/http/llms/llms-full.txt';
const ids = rows => rows.map(row => row.id).sort();
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);

async function api(route, expectedStatus, { key, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(base + route, {
    method, signal: AbortSignal.timeout(20000),
    headers: {
      ...headers,
      ...(key && { authorization: 'Bearer ' + key }),
      ...(body && { 'content-type': 'application/json' }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const data = response.status === 204 ? null : await response.json();
  result.receipts.push({ method, route: new URL(base + route).pathname, status: response.status });
  assert.equal(response.status, expectedStatus, method + ' ' + route + ' ' + (data?.code ?? ''));
  return data;
}
const post = (route, status, key, body) => api(route, status, { key, method: 'POST', body });
function definition(name) {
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
async function measure(id, contract, expected, operation) {
  const goal = { id, contract, expected, status: 'inconclusive' };
  result.goals.push(goal);
  try {
    const { matches, observed } = await operation();
    goal.observed = observed;
    goal.status = matches ? 'passed' : 'failed';
  } catch (error) {
    goal.diagnostic = error.message;
  }
}
try {
  const boot = await post('/v1/bootstrap/complete', 200, undefined, {
    token, admin_email: 'author@example.test', tenant_name: 'Synthetic audit filters',
    llm_provider: 'mock', llm_api_key: 'mock',
  });
  const issue = (user, name) => post('/v1/identity/api-keys', 201, boot.api_key, {
    owner_kind: 'user', owner_id: user, name,
  });
  const author = (await issue(boot.user_id, 'Synthetic workflow author')).plaintext_key;
  const invite = (email, key) => post('/v1/identity/users', 201, key, {
    email, display_name: email.split('@')[0], role: 'admin', invite: {},
  });
  const reader = await invite('reader@example.test', boot.api_key);
  await post('/v1/identity/invites/redeem', 200, undefined, { token: reader.invite.plaintext_token });
  const { plaintext_key: key } = await issue(reader.id, 'Independent reader');
  const list = async (filters, credential = key) => (await api('/v1/audit-log?' +
    new URLSearchParams(filters), 200, { key: credential })).items;
  const detail = id => api('/v1/audit-log/' + id, 200, { key });
  const create = (name, credential) => post('/v1/tasks', 201, credential, definition(name));
  const audit = (filters, credential = key) => api('/v1/audit-log?' +
    new URLSearchParams(filters), 200, { key: credential });
  const executionPath = '/v1/executions';
  const step = expression => ({ id: 'calculate', kind: 'transform', language: 'javascript', expression });

  await measure('auditor-exports-complete-ledger-beyond-list-ceiling', cliDocs + ':5726-5747',
    'The filtered CLI NDJSON file contains every persisted update once and in the same order as independent page-by-page HTTP readback.', async () => {
      const target = await create('Export target', author);
      const control = await create('Export excluded control', author);
      const update = (task, index, prefix) => api('/v1/tasks/' + task.id, 200, {
        key: author, method: 'PUT',
        body: { ...definition(prefix + ' ' + index), expected_revision: task.revision },
      });
      await update(control, 1, 'Excluded control');
      let current = target;
      for (let index = 1; index <= 501; index++) {
        current = await update(current, index, 'Prüfung 東京');
        assert.equal(current.revision, target.revision + index);
      }
      const filters = { action: 'task.updated', resource_type: 'task', resource_id: target.id, limit: '500' };
      const first = await audit(filters);
      assert.equal(first.items.length, 500);
      assert.ok(first.next_cursor);
      const last = await audit({ ...filters, cursor: first.next_cursor });
      assert.equal(last.items.length, 1);
      assert.equal(last.next_cursor, null);
      const controlEvents = await audit({ ...filters, resource_id: control.id });
      assert.equal(controlEvents.items.length, 1);
      const all = [...first.items, ...last.items];
      assert.equal(new Set(all.map(row => row.id)).size, 501);
      const file = output + '/audit-export.ndjson';
      result.exportRequested = true;
      execFileSync(process.env.QA_AUDIT_CLI, ['audit', 'export',
        '--action=task.updated', '--resource-type=task', '--resource-id=' + target.id, '--output=' + file], {
        env: { PATH: process.env.PATH, HOME: process.env.QA_RUNTIME + '/home',
          SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: author, NO_UPDATE_CHECK: '1', NO_COLOR: '1' },
        encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const raw = readFileSync(file, 'utf8');
      const exported = raw.split('\n').filter(Boolean).map(line => JSON.parse(line));
      const expectedIds = all.map(row => row.id);
      const actualIds = exported.map(row => row.id);
      const observed = { count: exported.length, expectedIds, actualIds, controlId: controlEvents.items[0].id,
        exactUnicode: exported.some(row => row.resource_name === 'Prüfung 東京 501') };
      return {
        matches: equal(expectedIds, actualIds) && observed.exactUnicode &&
          !actualIds.includes(observed.controlId) && raw.endsWith('\n'),
        observed,
      };
    });

  await measure('auditor-distinguishes-failed-and-successful-execution-completions',
    'apps/engine/src/http/reference/features.en.md:205-207; ' + cliDocs + ':5746',
    'The error audit filter selects the failed completion and excludes the successful control, and independent run details retain both terminal verdicts.', async () => {
      const launch = async (name, expression) => post(executionPath, 200, author, {
        source: 'draft', definition: { name, steps: [step(expression)] }, input: {},
      });
      const success = await launch('Successful incident control', 'return { total: 5 };');
      const failure = await launch('Failed incident target', "throw new Error('synthetic calculation failure');");
      const executionIds = [success.execution_id, failure.execution_id];
      const details = [];
      for (const id of executionIds) details.push(await api(executionPath + '/' + id, 200, { key }));
      assert.deepEqual(details.map(run => run.status), ['succeeded', 'failed']);
      const scope = { action: 'execution.completed', resource_type: 'execution' };
      const completions = (await audit(scope)).items.filter(row => executionIds.includes(row.resource_id));
      assert.equal(completions.length, 2);
      const errors = (await audit({ ...scope, result: 'error' })).items;
      const successes = (await audit({ ...scope, result: 'success' })).items;
      return {
        matches: equal(errors.map(row => row.resource_id), [failure.execution_id]) &&
          equal(successes.map(row => row.resource_id), [success.execution_id]),
        observed: { executionIds, statuses: details.map(run => run.status),
          completions: completions.map(row => ({ id: row.id, execution: row.resource_id, result: row.result })),
          errors: errors.map(row => row.resource_id), successes: successes.map(row => row.resource_id) },
      };
    });

  await measure('auditor-traces-api-origin-through-queue-execution',
    cliDocs + ':5739-5741; apps/engine/src/knowledge/seeds/rest-api.md:123-129',
    'The asynchronous API run retains API origin and records queue as its immediate terminal execution source. The synchronous control has API as its immediate source.', async () => {
      const loginPath = '/v1/identity/login/start';
      const choices = await fetch(base + loginPath, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(10000) });
      result.receipts.push({ method: 'GET', route: loginPath, status: choices.status });
      assert.equal(choices.status, 200);
      const html = await choices.text();
      const state = html.match(/login_state=([A-Za-z0-9_.%\-]+)/)?.[1];
      const provider = html.match(/provider=([A-Za-z0-9_.%\-]+)/)?.[1];
      assert.ok(state && provider, 'Product login form missing provider or state');
      const session = await fetch(base + loginPath, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ provider: decodeURIComponent(provider), login_state: decodeURIComponent(state), api_key: author }),
      });
      result.receipts.push({ method: 'POST', route: loginPath, status: session.status });
      assert.equal(session.status, 302);
      const cookie = session.headers.getSetCookie().find(value => value.startsWith('subkit_session='))?.split(';', 1)[0];
      assert.ok(cookie);
      const sessionHeaders = { cookie, origin: base };
      const bootstrap = await api('/v1/cockpit/bootstrap', 200, { headers: sessionHeaders });
      assert.ok(bootstrap.csrf_token);
      sessionHeaders['x-subkit-csrf'] = bootstrap.csrf_token;
      const draft = await post('/v1/workflows/drafts', 201, author, { definition: {
        name: 'Queue attribution sample', slug: 'queue-attribution-sample', steps: [step('return { total: 5 };')],
      } });
      const workflow = '/v1/workflows/' + draft.workflow_id;
      const preview = await api(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200, { key: author });
      const grant = await api(workflow + '/execution-authorities', 201, { method: 'POST', headers: sessionHeaders, body: {
        workflow_version_id: draft.version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
        ...preview.suggested_bounds, max_runs: 4, activation: { expected_current_version_id: null },
      } });
      const launch = async async => post(executionPath, async ? 202 : 200, author, {
        source: 'saved', workflow_id: draft.workflow_id, execution_authority_id: grant.id, input: {}, async,
        idempotency_key: async ? "queue-attribution-target" : "queue-attribution-control",
      });
      const immediate = await launch(false);
      const queued = await launch(true);
      assert.equal(queued.status, 'queued');
      const executionIds = [immediate.execution_id, queued.execution_id];
      let persisted;
      for (let attempt = 0; attempt < 40; attempt++) {
        persisted = await api(executionPath + '/' + queued.execution_id, 200, { key });
        if (!['queued', 'running'].includes(persisted.status)) break;
        await delay(250);
      }
      assert.equal(persisted.status, 'succeeded');
      const scope = { action: 'execution.completed', workflow_id: draft.workflow_id };
      const rows = (await audit(scope)).items;
      assert.deepEqual(rows.map(row => row.resource_id).sort(), [...executionIds].sort());
      const selected = (await audit({ ...scope, origin_source: 'api', execution_source: 'queue' })).items;
      const control = rows.find(row => row.resource_id === immediate.execution_id);
      const target = rows.find(row => row.resource_id === queued.execution_id);
      const reopened = await detail(target.id);
      return {
        matches: equal(selected.map(row => row.id), [target.id]) &&
          control.origin_source === 'api' && control.execution_source === 'api' &&
          reopened.origin_source === 'api' && reopened.execution_source === 'queue',
        observed: { executionIds, queuedStatus: persisted.status,
          control: { origin: control.origin_source, source: control.execution_source },
          target: { origin: reopened.origin_source, source: reopened.execution_source }, selected: ids(selected), targetId: target.id },
      };
    });
} catch (error) {
  result.diagnostic = error.message;
} finally {
  result.finished = new Date().toISOString();
  const executionLog = [];
  const engine = readFileSync('engine.private.log', 'utf8').split('\n').flatMap(line => {
    try {
      const row = JSON.parse(line);
      const timestamp = row.timestamp ?? row.ts ?? row.time;
      if (row.execution_id && timestamp >= result.started && timestamp <= result.finished) {
        executionLog.push({ timestamp, action: row.action, module: row.module, execution_id: row.execution_id });
      }
      if (row.module !== 'http' || row.action !== 'request.completed') return [];
      return [{ timestamp: row.timestamp ?? row.ts ?? row.time, route: row.path,
        method: row.method, status: row.status, execution_id: row.execution_id ?? null }];
    } catch {
      return [];
    }
  }).filter(row => row.route?.startsWith('/v1/') && row.timestamp);
  const counts = new Map();
  const tuple = row => JSON.stringify([row.method, row.route, row.status]);
  for (const row of engine) {
    if (row.timestamp < result.started || row.timestamp > result.finished) continue;
    counts.set(tuple(row), (counts.get(tuple(row)) ?? 0) + 1);
  }
  result.engineMatches = result.receipts.length > 0 && result.receipts.every(row => {
    const count = counts.get(tuple(row)) ?? 0;
    counts.set(tuple(row), count - 1);
    return count > 0;
  });
  if (result.exportRequested) result.engineMatches &&= engine.some(row =>
    row.route === '/v1/audit-log/export.ndjson' && row.method === 'GET' && row.status === 200 &&
    row.timestamp >= result.started && row.timestamp <= result.finished);
  for (const goal of result.goals) {
    if (goal.observed?.executionIds && !goal.observed.executionIds.every(id =>
      executionLog.some(row => row.execution_id === id))) {
      goal.status = 'inconclusive';
      goal.diagnostic = 'Missing execution ID in the engine journal';
    }
  }
  writeFileSync(output + '/engine-executions.jsonl', executionLog.map(row => JSON.stringify(row)).join('\n') + '\n');
  if (!result.engineMatches) for (const goal of result.goals) goal.status = 'inconclusive';
  writeFileSync(output + '/engine-http.jsonl', engine.map(row => JSON.stringify(row)).join('\n') + '\n');
  writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
  if (result.goals.length !== 3 || result.goals.some(goal => goal.status !== 'passed')) process.exitCode = 1;
}
