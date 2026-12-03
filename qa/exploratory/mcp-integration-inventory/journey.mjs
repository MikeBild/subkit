import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');

async function http(path, { method = 'GET', body, key, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? ''));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

const hooks = '/v1/webhooks/inbound';
const subscriptions = '/v1/subscriptions';
const schedules = '/v1/schedules';
const hookView = ({ id, slug, workflow_id, active, verifier }) => ({ id, slug, workflow_id, active, verifier });
const subView = ({ id, event_pattern, active, target_url }) => ({ id, event_pattern, active, target_url });
const scheduleView = ({ id, workflow_id, cron, timezone, paused }) => ({ id, workflow_id, cron, timezone, paused });
const ordered = rows => rows.toSorted((a, b) => a.id.localeCompare(b.id));

try {
  const boot = await ok('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'inventory-owner@example.test',
    tenant_name: 'Synthetic Integration Inventory', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const author = { key: boot.api_key };
  async function keyFor(user, name, scopes) {
    return (await ok('/v1/identity/api-keys', { ...author, method: 'POST', body: {
      owner_kind: 'user', owner_id: user, name, ...(scopes ? { scopes } : {}),
    } }, 201)).plaintext_key;
  }
  const admin = await keyFor(boot.user_id, 'MCP inventory operator', ['*', 'mcp:authoring', 'mcp:admin']);
  const other = await ok('/v1/identity/users', { ...author, method: 'POST', body: {
    email: 'independent-inventory@example.test', display_name: 'Independent inventory reader', role: 'admin', invite: {},
  } }, 201);
  await ok('/v1/identity/invites/redeem', { method: 'POST', body: { token: other.invite.plaintext_token } });
  assert.notEqual(boot.user_id, other.id);
  const observer = { key: await keyFor(other.id, 'Independent inventory readback') };
  const client = new Client(base, 'MCP inventory operator', admin, report.mcp, trace);
  await client.initialize();
  await client.refresh();
  const call = (tool, args = {}) => client.call(tool, args, { includeProtocolStatus: true });
  async function read(tool, args) {
    const payload = await call(tool, args);
    assert.equal(payload.protocol_error, false);
    return payload.data ?? payload;
  }

  const createSub = (event_pattern, active) => ok(subscriptions, { ...author, method: 'POST', body: {
    event_pattern, active, target_url: 'https://events.example.invalid/' + event_pattern,
    secret: randomUUID(),
  } }, 201);
  const activeSub = await createSub('qa.fixture.active', true);
  const pausedSub = await createSub('qa.fixture.paused', false);
  await goal('mcp-enumerates-paused-and-active-outbound-subscriptions',
    'apps/engine/src/knowledge/seeds/mcp-tool-catalog.md:303-305; apps/engine/src/conversations/tools/engine-api/subscriptions.ts:7-16',
    'MCP inventory shows both subscription records with the active state and event selector stored for each.', async row => {
      const mcp = (await read('list_subscriptions')).subscriptions;
      const independent = (await ok(subscriptions, observer)).items;
      row.actual = { mcp: ordered(mcp.map(subView)), independent: ordered(independent.map(subView)) };
      assert.deepEqual(row.actual.mcp, ordered([activeSub, pausedSub].map(subView)));
      assert.deepEqual(row.actual.independent, row.actual.mcp);
      assert.equal(row.actual.mcp.find(item => item.id === activeSub.id).active, true);
      assert.equal(row.actual.mcp.find(item => item.id === pausedSub.id).active, false);
    });

  await goal('mcp-recover-outbound-subscription-detail-after-unknown-id',
    'apps/engine/src/conversations/tools/engine-api/subscriptions.ts:18-28; apps/engine/src/api/operations/subscriptions.ts:107-128',
    'An unknown UUID returns subscription_not_found. The same session can still reopen a known destination by its exact ID. An independent reader sees no record for the unknown ID.', async row => {
      const unknown = randomUUID();
      const absent = await call('get_subscription', { id: unknown });
      const independentlyAbsent = await http(subscriptions + '/' + unknown, observer);
      const known = await read('get_subscription', { id: pausedSub.id });
      const persisted = await ok(subscriptions + '/' + pausedSub.id, observer);
      row.actual = { mcpErrorResponse: absent, error: absent.error_code ?? absent.data?.error?.code ?? absent.data?.error ?? absent.error?.code ?? absent.error ?? absent.code, httpStatus: independentlyAbsent.status,
        httpCode: independentlyAbsent.result?.code, recovered: subView(known.subscription), persisted: subView(persisted) };
      assert.equal(row.actual.error, 'subscription_not_found');
      assert.equal(row.actual.httpStatus, 404);
      assert.equal(row.actual.httpCode, 'not_found');
      assert.deepEqual(row.actual.recovered, subView(pausedSub));
      assert.deepEqual(row.actual.recovered, row.actual.persisted);
    });

  const workflow = slug => ok('/v1/workflows', { ...author, method: 'POST', body: {
    slug, name: slug, trigger: { kind: 'request' },
    steps: [{ kind: 'transform', id: 'out', language: 'javascript', expression: 'return 1;' }],
  } }, 201);
  const first = await workflow('qa-hook-first');
  const second = await workflow('qa-hook-second');
  const makeHook = (slug, workflow_id, active) => ok(hooks, { ...author, method: 'POST', body: {
    slug, workflow_id, active, verifier: 'standard', secret: 'whsec_' + randomBytes(32).toString('base64'),
  } }, 201);
  const activeHook = await makeHook('qa-hook-active', first.id, true);
  const inactiveHook = await makeHook('qa-hook-inactive', second.id, false);

  await goal('mcp-read-inbound-webhook-workflow-binding-by-id',
    'apps/engine/src/conversations/tools/engine-api/hooks.ts:18-28; apps/engine/src/http/routes/hooks-inbound.ts:12-23,59-70',
    'MCP detail returns the exact workflow and slug for each of two distinct hook IDs and matches independently reopened HTTP records.', async row => {
      const mcp = [], independent = [];
      for (const current of [activeHook, inactiveHook]) {
        mcp.push(hookView((await read('get_inbound_hook', { id: current.id })).hook));
        independent.push(hookView(await ok(hooks + '/' + current.id, observer)));
      }
      row.actual = { mcp, independent };
      assert.notEqual(first.id, second.id);
      assert.deepEqual(mcp, [activeHook, inactiveHook].map(hookView));
      assert.deepEqual(independent, mcp);
    });

  await goal('mcp-enumerates-inbound-hooks-with-independent-active-states',
    'apps/engine/src/conversations/tools/engine-api/hooks.ts:7-16; apps/engine/src/http/routes/hooks-inbound.ts:12-27,48-57',
    'MCP inventory includes both configured inbound hooks and distinguishes the active endpoint from the inactive endpoint.', async row => {
      const inventory = (await read('list_inbound_hooks')).hooks;
      const persisted = (await ok(hooks, observer)).items;
      const view = rows => Object.fromEntries(rows.map(item => [item.slug, item.active]));
      row.actual = { mcp: view(inventory), http: view(persisted) };
      assert.deepEqual(row.actual.mcp, { 'qa-hook-active': true, 'qa-hook-inactive': false });
      assert.deepEqual(row.actual.http, row.actual.mcp);
    });

  const makeSchedule = (workflow_id, timezone, cron) => ok(schedules, { ...author, method: 'POST', body: {
    workflow_id, cron, timezone, execution_mode: 'dev', input: {},
  } }, 201);
  const scheduleA = await makeSchedule(first.id, 'Asia/Kathmandu', '0 8 1 1 *');
  const scheduleB = await makeSchedule(second.id, 'Europe/Berlin', '0 9 1 1 *');
  const scoped = async id => (await read('list_schedules', { workflow_id: id })).items;
  const persisted = async id => (await ok(schedules + '?workflow_id=' + id, observer)).schedules;

  await goal('mcp-filter-schedules-to-selected-workflow',
    'apps/engine/src/conversations/tools/engine-api/writes/schedules.ts:109-117,120-143; apps/engine/src/api/operations/workflow-schedules.ts:159-166',
    'Each MCP workflow filter returns only its own saved schedule including its timezone. Neither selected schedule appears in the sibling result.', async row => {
      const mcp = [], http = [];
      for (const id of [first.id, second.id]) {
        mcp.push((await scoped(id)).map(scheduleView));
        http.push((await persisted(id)).map(scheduleView));
      }
      row.actual = { mcp, http };
      assert.deepEqual(mcp, [[scheduleView(scheduleA)], [scheduleView(scheduleB)]]);
      assert.deepEqual(http, mcp);
    });

  await goal('mcp-inspect-schedule-authority-without-granting-or-starting',
    'apps/engine/src/conversations/tools/engine-api/writes/schedules.ts:113-119; apps/engine/src/scheduler/automation-status.ts:35-61',
    'A never-activated workflow schedule is not ready and reports activation_required. Inspecting it changes no schedule row and starts no execution.', async row => {
      const draft = await ok('/v1/workflows/drafts', { ...author, method: 'POST', body: { definition: {
        slug: 'qa-inert-schedule-draft', name: 'Inert schedule draft',
        steps: [{ kind: 'transform', id: 'out', language: 'javascript', expression: 'return 1;' }],
      } } }, 201);
      const workflowId = draft.workflow_id;
      const schedule = await makeSchedule(workflowId, 'Asia/Kathmandu', '0 8 1 1 *');
      const before = (await persisted(workflowId)).map(scheduleView);
      const count = async () => (await ok('/v1/executions?workflow_id=' + workflowId, observer)).total;
      const beforeRuns = await count();
      const inspected = (await scoped(workflowId)).find(item => item.id === schedule.id);
      const after = (await persisted(workflowId)).map(scheduleView);
      row.actual = { automation: inspected?.automation, before, after, beforeRuns, afterRuns: await count() };
      assert.equal(row.actual.automation?.state, 'activation_required');
      assert.equal(row.actual.automation?.ready, false);
      assert.deepEqual(after, before);
      assert.deepEqual([row.actual.beforeRuns, row.actual.afterRuns], [0, 0]);
    });
} catch (error) {
  report.setup_error = String(error.message).slice(0, 800);
} finally {
  report.finished = now();
  report.verdict_before_log_check = report.attempts.some(row => row.status === 'failed') ? 'failed' :
    report.attempts.length === 6 && report.attempts.every(row => row.status === 'passed') ? 'passed' : 'inconclusive';
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
}
