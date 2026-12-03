import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const { QA_BASE: base, QA_FIRST_BOOTSTRAP: token, QA_AUDIT_OUTPUT: output } = process.env;
const result = { started: new Date().toISOString(), receipts: [], goals: [] };
const openapi = 'packages/cli-core/src/engine-api/openapi.d.ts';
const ids = rows => rows.map(row => row.id).sort();
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);

async function api(route, expectedStatus, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + route, {
    method, signal: AbortSignal.timeout(20000),
    headers: {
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
  const author = await issue(boot.user_id, 'Original audit fixture key');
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
  const task = await create('First audit filter control', author.plaintext_key);
  const rotated = await post('/v1/identity/api-keys/' + author.id + '/rotate', 200, author.plaintext_key, { overlap_minutes: 1 });
  await api('/v1/identity/api-keys/' + author.id, 204, { key, method: 'DELETE' });
  const secondKey = rotated.new.plaintext_key;
  const second = await create('Second audit filter control', secondKey);
  const decoy = await invite('excluded@example.test', secondKey);
  const lookup = async (resource_type, resource_id, action) => {
    const [row] = await list({ resource_type, resource_id, action });
    assert.ok(row, 'Missing persisted control ' + action);
    return detail(row.id);
  };
  const firstEvent = await lookup('task', task.id, 'task.created');
  const secondEvent = await lookup('task', second.id, 'task.created');
  const actor = { actor_id: boot.user_id };
  const taskScope = { ...actor, action: 'task.created', resource_type: 'task' };

  await measure('auditor-partitions-events-at-exact-utc-cutoff', openapi + ':27119-27121',
    'An audit row at the exposed timestamp is excluded by ts_to at that exact UTC instant and appears only in the following window.', async () => {
      assert.ok(Date.parse(firstEvent.ts) < Date.parse(secondEvent.ts));
      const wide = ids(await list(taskScope));
      assert.deepEqual(wide, [firstEvent.id, secondEvent.id].sort());
      const early = ids(await list({ ...taskScope, ts_to: secondEvent.ts }));
      const later = ids(await list({ ...taskScope, ts_from: secondEvent.ts }));
      const after = new Date(Date.parse(secondEvent.ts) + 1).toISOString();
      const widened = ids(await list({ ...taskScope, ts_to: after }));
      assert.deepEqual(widened, wide);
      return {
        matches: equal(early, [firstEvent.id]) && equal(later, [secondEvent.id]),
        observed: { cutoff: secondEvent.ts, before: firstEvent.id, boundary: secondEvent.id, wide, early, later, widened },
      };
    });
  await measure('auditor-identifies-used-api-key-after-rotation', openapi + ':27095-27101',
    'After rotation, filters by the original and replacement key distinguish the two events and entry details identify the verified key and same user.', async () => {
      assert.deepEqual(ids(await list(taskScope)), [firstEvent.id, secondEvent.id].sort());
      const old = ids(await list({ ...taskScope, api_key_id: author.id }));
      const replacement = ids(await list({ ...taskScope, api_key_id: rotated.new.id }));
      const attribution = [firstEvent, secondEvent].map(row => ({
        id: row.id, actor: row.actor_id, verifiedKey: row.api_key_id, access: row.access_type,
      }));
      return {
        matches: equal(old, [firstEvent.id]) && equal(replacement, [secondEvent.id]) &&
          equal(attribution.map(row => row.verifiedKey), [author.id, rotated.new.id]) &&
          attribution.every(row => row.actor === boot.user_id && row.access === 'api_key'),
        observed: { old, replacement, attribution, expectedKeys: [author.id, rotated.new.id] },
      };
    });
  await measure('auditor-scopes-mixed-resource-category-to-selected-types', openapi + ':27113-27116',
    'A multi-type audit query returns the union of task and API key changes, excluding the control user record written by the same actor.', async () => {
      const keyEvent = await lookup('api_key', author.id, 'api_key.rotated');
      const excluded = await lookup('user', decoy.id, 'user.created');
      const scope = { ...actor, action: 'task.created,api_key.rotated,user.created' };
      const before = await list(scope);
      assert.ok(before.some(row => row.id === excluded.id));
      assert.ok(before.some(row => row.id === keyEvent.id));
      const controls = before.filter(row => ['task', 'api_key'].includes(row.resource_type));
      assert.ok(controls.some(row => row.id === firstEvent.id));
      assert.ok(controls.some(row => row.id === secondEvent.id));
      const selected = await list({ ...scope, resource_types: 'task,api_key' });
      return {
        matches: equal(ids(selected), ids(controls)),
        observed: { included: ids(controls), excluded: excluded.id, selected: ids(selected), selectedTypes: selected.map(row => row.resource_type) },
      };
    });
} catch (error) {
  result.diagnostic = error.message;
} finally {
  result.finished = new Date().toISOString();
  const engine = readFileSync('engine.private.log', 'utf8').split('\n').flatMap(line => {
    try {
      const row = JSON.parse(line);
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
  if (!result.engineMatches) for (const goal of result.goals) goal.status = 'inconclusive';
  writeFileSync(output + '/engine-http.jsonl', engine.map(row => JSON.stringify(row)).join('\n') + '\n');
  writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
  if (result.goals.length !== 3 || result.goals.some(goal => goal.status !== 'passed')) process.exitCode = 1;
}
