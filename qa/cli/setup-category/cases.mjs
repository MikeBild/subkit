import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export const ids = ['cli-bootstrap-reject-wrong-token-and-retry', 'cli-category-rename-needs-write-for-affected-intake'];
export const expectations = [
  'Reject a wrong bootstrap token without saving a profile or completing setup. A valid token can then establish the sole intended administrator.',
  'A scoped curator can rename an ordinary category, but a mixed category with protected intake is denied and the workflow and intake record stay in place.',
];

export async function verdict(id, expected, run, redact = String) {
  const row = { id, expected, cli: [], http: [], observed: {} };
  try {
    await run(row);
    row.status = 'passed';
  } catch (error) {
    if (error.code === 'ERR_ASSERTION') {
      row.status = 'failed';
      row.actual = redact(error.message);
    } else {
      row.status = 'blocked';
      row.reason = redact(error.message);
    }
  }
  return row;
}

export async function bootstrapCase({ setup, profile, profileExists, http }, row) {
  const actual = row.observed;
  actual.pendingBefore = (await http(row, '/v1/bootstrap/status')).pending;
  const refused = await setup(row, false);
  actual.pendingAfterRejection = (await http(row, '/v1/bootstrap/status')).pending;
  actual.profileAfterRejection = profileExists();
  const correct = await setup(row, true);
  actual.completed = (await http(row, '/v1/bootstrap/status')).completed;
  assert.equal(correct.exit, 0, 'Valid bootstrap retry must succeed');
  const admin = profile()?.api_key;
  assert.ok(admin, 'Valid retry must save a profile');
  const users = await http(row, '/v1/identity/users', 200, undefined, admin);
  actual.intendedAdmins = users.items?.filter(user => user.email === 'lifecycle@example.test' && user.role === 'admin').length;
  actual.adminCount = users.items?.filter(user => user.role === 'admin').length;
  assert.equal(actual.pendingBefore, true);
  assert.equal(actual.pendingAfterRejection, true);
  assert.equal(actual.profileAfterRejection, false);
  assert.notEqual(refused.exit, 0);
  assert.match(refused.stderr, /invalid_token/i);
  assert.equal(actual.completed, true);
  assert.equal(actual.intendedAdmins, 1);
  assert.equal(actual.adminCount, 1);
  return admin;
}

export async function categoryCase({ http, cli, userId }, row) {
  const observed = row.observed;
  const key = (await http(row, '/v1/identity/api-keys', 201, {
    owner_kind: 'user', owner_id: userId, name: 'Synthetic category curator',
    scopes: ['workflow:read', 'workflow:write', 'intake:read', 'connector:write', 'knowledge:write', 'skill:write', 'file:write'],
  })).plaintext_key;
  const create = async category => (await http(row, '/v1/workflows/drafts', 201, {
    category, definition: { name: category, slug: category, steps: [{ id: 'step', kind: 'transform', language: 'javascript', expression: 'return {};' }] },
  })).workflow_id;
  const ordinary = await create('work-only');
  const mixed = await create('contains-intake');
  const intake = await http(row, '/v1/intake/items', 201, {
    category: 'contains-intake', client_request_id: randomUUID(), title: 'Synthetic intake',
    source_url: 'https://example.test/intake', captured_at: new Date().toISOString(),
    body: 'Synthetic categorization fixture.',
  });
  const rename = (from, to, credential) => cli(row, ['categories', 'rename', from, to, '--json'], credential);
  const categories = async () => (await http(row, '/v1/categories')).categories.map(item =>
    ({ name: item.category, workflow: item.counts.workflow, intake: item.counts.intake }));
  observed.before = (await categories()).filter(item => item.name === 'contains-intake');
  const control = await rename('work-only', 'work-renamed', key);
  const refused = await rename('contains-intake', 'unauthorized-rename', key);
  observed.controlExit = control.exit;
  observed.rejectedExit = refused.exit;
  observed.rejection = (refused.stdout + refused.stderr).trim().slice(0, 500);
  observed.controlCategory = (await http(row, '/v1/workflows/' + ordinary)).category;
  observed.mixedCategory = (await http(row, '/v1/workflows/' + mixed)).category;
  observed.intakeCategory = (await http(row, '/v1/intake/items/' + intake.id)).category;
  const after = await categories();
  observed.after = after.filter(item => item.name === 'contains-intake');
  observed.targetAbsent = !after.some(item => item.name === 'unauthorized-rename');
  assert.equal(observed.controlExit, 0);
  assert.equal(observed.controlCategory, 'work-renamed');
  assert.notEqual(observed.rejectedExit, 0);
  assert.match(observed.rejection, /permission_denied/i);
  assert.match(observed.rejection, /intake:write/i);
  assert.equal(observed.mixedCategory, 'contains-intake');
  assert.equal(observed.intakeCategory, 'contains-intake');
  assert.deepEqual(observed.after, observed.before);
  assert.ok(observed.targetAbsent);
}
