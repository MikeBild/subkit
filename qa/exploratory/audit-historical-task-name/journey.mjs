import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const { QA_BASE: base, QA_FIRST_BOOTSTRAP: token, QA_AUDIT_OUTPUT: output } = process.env;
const id = 'auditor-finds-renamed-task-by-historical-unicode-name';
const oldName = 'Prüfung 東京 100%_Nord';
const newName = 'Synthetic renamed review';
const decoyName = 'Prüfung 東京 100XXNord';
const expected = {
  contract: 'packages/cli-core/src/engine-api/openapi.d.ts:27168–27193',
  effect: 'Recorded audit names and stable ID find the same task. Literal Unicode and punctuation distinguish it from the similarly named control.',
};
const receipts = [];
const result = { id, expected, started: new Date().toISOString(), status: 'inconclusive', receipts };
async function api(route, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + route, {
    method,
    signal: AbortSignal.timeout(12000),
    headers: {
      ...(key && { authorization: 'Bearer ' + key }),
      ...(body && { 'content-type': 'application/json' }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  receipts.push({ method, route: new URL(base + route).pathname, status: response.status });
  assert.equal(response.status, status, method + ' ' + route + ' ' + (data.code ?? ''));
  return data;
}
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
try {
  const boot = await api('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token, admin_email: 'author@example.test', tenant_name: 'Synthetic audit',
    llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const bootstrapKey = boot.api_key;
  const authorCredential = await api('/v1/identity/api-keys', 201, {
    key: bootstrapKey, method: 'POST', body: {
      owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic task author',
    },
  });
  const author = authorCredential.plaintext_key;
  const auditor = await api('/v1/identity/users', 201, { key: bootstrapKey, method: 'POST', body: {
    email: 'auditor@example.test', display_name: 'Synthetic auditor', role: 'admin', invite: {},
  } });
  await api('/v1/identity/invites/redeem', 200, { method: 'POST', body: {
    token: auditor.invite.plaintext_token,
  } });
  const issued = await api('/v1/identity/api-keys', 201, { key: bootstrapKey, method: 'POST', body: {
    owner_kind: 'user', owner_id: auditor.id, name: 'Synthetic audit reader',
  } });
  const key = issued.plaintext_key;
  const create = name => api('/v1/tasks', 201, { key: author, method: 'POST', body: definition(name) });
  const task = await create(oldName);
  const decoy = await create(decoyName);
  const search = async label => (await api('/v1/audit-log/resources?' + new URLSearchParams({
    search: label, resource_type: 'task',
  }), 200, { key })).items.map(row => row.resource_id);
  const list = async () => (await api('/v1/audit-log?' + new URLSearchParams({
    resource_type: 'task', resource_id: task.id,
  }), 200, { key })).items;
  let before;
  for (let attempt = 0; attempt < 10 && !before; attempt++) {
    before = (await list()).find(row => row.action === 'task.created');
    if (!before) await delay(200);
  }
  assert.ok(before, 'Creation audit control did not appear');
  const beforeSearch = await search(oldName);
  const edited = await api('/v1/tasks/' + task.id, 200, {
    key: author, method: 'PUT', body: { ...definition(newName), expected_revision: task.revision },
  });
  assert.equal(edited.name, newName);
  let after;
  for (let attempt = 0; attempt < 10 && !after; attempt++) {
    after = (await list()).find(row => row.action === 'task.updated');
    if (!after) await delay(200);
  }
  assert.ok(after, 'Update audit control did not appear');
  const detail = await api('/v1/audit-log/' + before.id, 200, { key });
  assert.equal(detail.id, before.id);
  assert.equal(detail.resource_id, task.id);
  const byId = await search(task.id);
  const byNewName = await search(newName);
  const byDecoy = await search(decoyName);
  const byOldName = await search(oldName);
  result.observed = {
    task: task.id, decoy: decoy.id, beforeSearch, byId, byNewName, byDecoy, byOldName,
    auditCreation: detail.id, auditUpdate: after.id,
  };
  assert.deepEqual(byId, [task.id]);
  assert.deepEqual(byNewName, [task.id]);
  assert.deepEqual(byDecoy, [decoy.id]);
  result.status = JSON.stringify(beforeSearch) === JSON.stringify([task.id]) &&
    JSON.stringify(byOldName) === JSON.stringify([task.id]) ? 'passed' : 'failed';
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
    if (new Date(row.timestamp) < new Date(result.started) || new Date(row.timestamp) > new Date(result.finished)) continue;
    counts.set(tuple(row), (counts.get(tuple(row)) ?? 0) + 1);
  }
  result.engineMatches = receipts.length > 0 && receipts.every(row => {
    const count = counts.get(tuple(row)) ?? 0;
    counts.set(tuple(row), count - 1);
    return count > 0;
  });
  if (!result.engineMatches) result.status = 'inconclusive';
  writeFileSync(output + '/engine-http.jsonl', engine.map(row => JSON.stringify(row)).join('\n') + '\n');
  writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
  if (result.status !== 'passed') process.exitCode = 1;
}
