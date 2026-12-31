import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { subjectEngineVersion } from '../subject-version.mjs';

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrap,
  QA_RELEASE_TAG: release, QA_CLI: cli, QA_INTAKE_WORKSPACE = 'primary' } = process.env;
assert.ok(base && runtime && bootstrap && release && cli, 'managed launcher environment missing');
const report = { schema_version: 1, release, workspace: QA_INTAKE_WORKSPACE,
  started_at: new Date().toISOString(), cases: [] };
const version = spawnSync(cli, ['--version'], { encoding: 'utf8' });
assert.equal(version.status, 0);
assert.equal(version.stdout.trim(), subjectEngineVersion(process.env));
const digest = spawnSync('sha256sum', [cli], { encoding: 'utf8' });
assert.equal(digest.status, 0);
report.cli_version = version.stdout.trim();
report.cli_sha256 = digest.stdout.split(' ')[0];

async function call(path, { method = 'GET', key, body, status = 200 } = {}) {
  const response = await fetch(base + path, {
    method, headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const json = await response.json().catch(() => null);
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json?.code ?? ''));
  return json;
}

function run(step, actor, args) {
  const result = spawnSync(cli, ['intake', ...args, '--json'], {
    env: { PATH: process.env.PATH, HOME: actor.home, SUBKIT_ENGINE_URL: base,
      SUBKIT_API_KEY: actor.key, NO_COLOR: '1', NO_UPDATE_CHECK: '1' },
    encoding: 'utf8', timeout: 25000,
  });
  const output = JSON.parse(result.stdout || 'null');
  step.commands.push({ actor: actor.id, args: ['intake', ...args, '--json'], exit: result.status, output });
  assert.equal(result.status, 0, 'CLI ' + args[0] + ' exit ' + result.status + ' ' + (output?.code ?? ''));
  return output;
}

async function record(id, expected, work) {
  const step = { id: 'independent-readback', status: 'inconclusive', actual: {}, commands: [], evidence: 'result.json' };
  const row = { id, expected, status: 'inconclusive', steps: [step] };
  report.cases.push(row);
  try {
    await work(step);
    step.status = row.status = 'passed';
  } catch (error) {
    step.actual.error = String(error.message).slice(0, 1100);
  }
}
const items = output => {
  assert.ok(Array.isArray(output?.items), 'response did not include an items array');
  return output.items;
};
const ids = output => items(output).map(row => row.id).sort();
const view = item => ({ id: item.id, version: item.version, category: item.category,
  title: item.title, original: item.original_snapshot, state: item.state,
  admittedTarget: item.admitted_target_id, collectedBy: item.collected_by });
const itemPath = '/v1/intake/items';
const defaultPath = '/v1/intake/default-category';

try {
  const boot = await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: bootstrap, admin_email: 'intake-owner-' + QA_INTAKE_WORKSPACE + '@example.test',
    tenant_name: 'Synthetic Intake ' + QA_INTAKE_WORKSPACE, llm_provider: 'mock', llm_api_key: 'mock',
  } });
  async function member(label) {
    const user = await call('/v1/identity/users', { method: 'POST', key: boot.api_key, status: 201,
      body: { email: label + '-' + QA_INTAKE_WORKSPACE + '@example.test', display_name: label, role: 'member', invite: {} } });
    await call('/v1/identity/invites/redeem', { method: 'POST', body: { token: user.invite.plaintext_token } });
    const issued = await call('/v1/identity/api-keys', { method: 'POST', key: boot.api_key, status: 201,
      body: { owner_kind: 'user', owner_id: user.id, name: 'Intake QA ' + label } });
    const home = runtime + '/cli-' + label;
    mkdirSync(home);
    return { id: user.id, key: issued.plaintext_key, home };
  }
  const author = await member('collector');
  const reader = await member('peer');
  assert.notEqual(author.id, reader.id);
  report.identity = { tenant: boot.tenant_id, collector: author.id, peer: reader.id };
  const create = (title, category, actor = author) => call(itemPath, { method: 'POST', key: actor.key,
    status: 201, body: { title, body: 'Synthetic original ' + title, category,
      captured_at: new Date().toISOString(), client_request_id: randomUUID() } });
  const detail = id => call(itemPath + '/' + id, { key: reader.key });
  const collection = (category, state = 'collected') => call(itemPath + '?' +
    new URLSearchParams({ category, state }), { key: reader.key });
  const knowledge = () => call('/v1/knowledge-sources', { key: reader.key });

  await record('intake-cli-default-selects-personal-category',
    'Changing one member’s default scopes their unqualified list and preserves the peer’s own default.', async step => {
      const chosen = 'release-research', other = 'release-operations';
      const a = await create('Chosen project note ' + QA_INTAKE_WORKSPACE, chosen);
      const b = await create('Peer project note ' + QA_INTAKE_WORKSPACE, other, reader);
      run(step, reader, ['default', '--category', other]);
      const baseline = await call(defaultPath, { key: author.key });
      run(step, author, ['default', '--category', chosen]);
      const first = run(step, author, ['list']);
      const second = run(step, reader, ['list']);
      const authorDefault = await call(defaultPath, { key: author.key });
      const peerDefault = await call(defaultPath, { key: reader.key });
      step.actual = { baseline, authorDefault, peerDefault, collectorItems: ids(first), peerItems: ids(second),
        chosenId: a.id, peerId: b.id, independentChosen: ids(await collection(chosen)),
        independentPeer: ids(await collection(other)) };
      assert.equal(first.category, chosen);
      assert.equal(second.category, other);
      assert.equal(authorDefault.category, chosen);
      assert.equal(peerDefault.category, other);
      assert.deepEqual(ids(first), [a.id]);
      assert.deepEqual(ids(second), [b.id]);
      assert.deepEqual(step.actual.independentChosen, [a.id]);
      assert.deepEqual(step.actual.independentPeer, [b.id]);
    });
  await record('intake-cli-move-preserves-original-item',
    'Moving a collected item places the same ID and immutable original in the destination, without changing its sibling.', async step => {
      const from = 'untriaged-project', to = 'reviewed-project';
      const item = await create('Move original ' + QA_INTAKE_WORKSPACE, from);
      const sibling = await create('Retain sibling ' + QA_INTAKE_WORKSPACE, from, reader);
      const before = view(await detail(item.id));
      const siblingBefore = view(await detail(sibling.id));
      run(step, author, ['move', '--item', item.id, '--category', to]);
      const after = view(await detail(item.id));
      step.actual = { before, after, siblingBefore, siblingAfter: view(await detail(sibling.id)),
        oldCategory: ids(await collection(from)), newCategory: ids(await collection(to)) };
      assert.equal(after.id, before.id);
      assert.equal(after.collectedBy.id, author.id);
      assert.equal(after.admittedTarget, null);
      assert.equal(after.category, to);
      assert.equal(after.title, before.title);
      assert.deepEqual(after.original, before.original);
      assert.deepEqual(step.actual.siblingAfter, siblingBefore);
      assert.deepEqual(step.actual.oldCategory, [sibling.id]);
      assert.deepEqual(step.actual.newCategory, [item.id]);
    });
  await record('intake-cli-discard-restore-recovers-same-item',
    'Discard hides the same item; restore returns it to its category without admission to knowledge.', async step => {
      const category = 'recover-project';
      const item = await create('Recovery original ' + QA_INTAKE_WORKSPACE, category);
      const before = view(await detail(item.id));
      const knowledgeBefore = ids(await knowledge());
      run(step, author, ['discard', '--item', item.id]);
      const discarded = view(await detail(item.id));
      const hidden = ids(run(step, author, ['list', '--category', category]));
      const discardedView = ids(await collection(category, 'discarded'));
      run(step, author, ['restore', '--item', item.id]);
      const restored = view(await detail(item.id));
      const returned = ids(run(step, author, ['list', '--category', category]));
      step.actual = { before, discarded, restored, hidden, discardedView, returned,
        peerReturned: ids(await collection(category)), knowledgeBefore, knowledgeAfter: ids(await knowledge()) };
      assert.equal(discarded.state, 'discarded');
      assert.equal(restored.state, 'collected');
      assert.equal(restored.id, before.id);
      assert.equal(restored.collectedBy.id, author.id);
      assert.equal(restored.admittedTarget, null);
      assert.equal(restored.title, before.title);
      assert.equal(restored.category, before.category);
      assert.deepEqual(restored.original, before.original);
      assert.deepEqual(hidden, []);
      assert.deepEqual(discardedView, [item.id]);
      assert.deepEqual(returned, [item.id]);
      assert.deepEqual(step.actual.peerReturned, [item.id]);
      assert.deepEqual(step.actual.knowledgeAfter, knowledgeBefore);
    });
} catch (error) {
  report.setup_error = String(error.message).slice(0, 1100);
}
report.finished_at = new Date().toISOString();
writeFileSync(runtime + '/evidence/result.json', JSON.stringify(report, null, 2) + '\n');
if (report.setup_error || report.cases.length !== 3 || report.cases.some(row => row.status !== 'passed')) process.exitCode = 1;
