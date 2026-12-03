import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const report = { started: new Date().toISOString(), cases: [], receipts: [] };
const users = '/v1/identity/users';
const executions = '/v1/executions';

async function request(method, path, { key, body } = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: { 'content-type': 'application/json', ...(key && { authorization: 'Bearer ' + key }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => null);
  report.receipts.push({ ts: new Date().toISOString(), method, path, status: response.status, code: data?.code });
  return { status: response.status, data };
}

function expect(response, status) {
  assert.equal(response.status, status, response.data?.code);
  return response.data;
}

async function verify(id, source, expected, scenario) {
  const row = { id, source, expected, status: 'blocked', observed: {} };
  if (process.env.QA_CASE && !process.env.QA_CASE.split(',').includes(id)) return;
  report.cases.push(row);
  const observation = (label, value) => {
    row.observed[label] = value;
    row.status = 'failed';
  };
  try {
    await scenario(observation);
    row.status = 'passed';
  } catch (error) {
    row.diagnostic = (error.code === 'ERR_ASSERTION' ? error.message : error.name).slice(0, 350);
  }
}

try {
  const owner = expect(await request('POST', '/v1/bootstrap/complete', { body: {
    token: process.env.QA_FIRST_BOOTSTRAP, admin_email: 'qa-people-owner@example.test',
    tenant_name: 'Synthetic People QA', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200);
  const admin = owner.api_key;
  async function person(name, role, invite) {
    return expect(await request('POST', users, {
      key: admin, body: { email: name + '@example.test', display_name: name, role, ...(invite && { invite: {} }) },
    }), 201);
  }
  async function keyFor(user) {
    return expect(await request('POST', '/v1/identity/api-keys', { key: admin, body: {
      owner_kind: 'user', owner_id: user.id, name: 'Synthetic QA key',
    } }), 201).plaintext_key;
  }

  await verify('people-inviter-keeps-last-link-after-recipient-send-limit',
    'apps/engine/src/http/reference/reference-pair-invites-pause.en.md:60-69',
    'Two sends succeed. A third returns 429 rate_limit_exceeded with positive retry advice, preserves the second link, and leaves another recipient eligible for a send.',
    async observe => {
      const target = await person('invitee-target', 'member', true);
      const sibling = await person('invitee-control', 'member', true);
      const send = id => request('POST', users + '/' + id + '/invites/send', { key: admin, body: {} });
      const preview = token => request('POST', '/v1/identity/invites/preview', { body: { token } });
      const first = expect(await send(target.id), 201);
      const second = expect(await send(target.id), 201);
      assert.ok(first.plaintext_token);
      assert.ok(second.plaintext_token);
      assert.notEqual(first.plaintext_token, second.plaintext_token);
      const before = expect(await preview(second.plaintext_token), 200);
      const refusal = await send(target.id);
      const after = await preview(second.plaintext_token);
      const other = await send(sibling.id);
      observe('refusal', { status: refusal.status, code: refusal.data?.code,
        retry_after_seconds: refusal.data?.details?.retry_after_seconds, tokenIssued: Boolean(refusal.data?.plaintext_token) });
      observe('independentReadback', { before: 200, after: after.status,
        sameInvitation: JSON.stringify(after.data) === JSON.stringify(before) });
      observe('siblingSend', { status: other.status, delivery: other.data?.delivery });
      assert.equal(refusal.status, 429);
      assert.equal(refusal.data?.code, 'rate_limit_exceeded');
      assert.ok(Number.isInteger(refusal.data?.details?.retry_after_seconds) && refusal.data.details.retry_after_seconds > 0);
      assert.equal(Boolean(refusal.data?.plaintext_token), false);
      assert.equal(after.status, 200);
      assert.deepEqual(after.data, before);
      assert.equal(other.status, 201);
      assert.equal(other.data?.delivery, 'copy_link');
    });

  await verify('auditor-reopens-original-execution-caller-after-member-deactivation',
    'apps/engine/src/http/reference/onboard-an-app.en.md:237-241; apps/engine/src/http/reference/execution-identity-and-permission.en.md:21-31',
    'Deactivating an active member preserves the successful execution and its stored caller when a different administrator reopens it.',
    async observe => {
      const member = await person('original-caller', 'member', false);
      const auditor = await person('independent-auditor', 'admin', false);
      assert.equal(member.status, 'active');
      const memberKey = await keyFor(member);
      const auditKey = await keyFor(auditor);
      const started = expect(await request('POST', executions, { key: memberKey, body: {
        source: 'draft', name: 'Synthetic caller history', input: {},
        definition: { name: 'Synthetic caller history', slug: 'synthetic-caller-history',
          steps: [{ id: 'calculate', kind: 'transform', language: 'javascript', expression: 'return { total: 5 };' }] },
      } }), 200);
      assert.equal(started.status, 'succeeded');
      assert.ok(started.execution_id);
      const path = executions + '/' + started.execution_id;
      const before = expect(await request('GET', path, { key: auditKey }), 200);
      assert.equal(before.caller?.principal_id, member.id);
      const whoami = () => request('GET', '/v1/identity/whoami', { key: memberKey });
      assert.equal(expect(await whoami(), 200).id, member.id);
      const deleted = await request('DELETE', users + '/' + member.id, { key: admin });
      const memberAccess = await whoami();
      const reopened = await request('GET', path, { key: auditKey });
      const summary = row => ({ id: row?.id, status: row?.status, principal_id: row?.caller?.principal_id, caller_kind: row?.caller?.kind });
      observe('deactivation', { status: deleted.status, memberStatus: memberAccess.status, code: memberAccess.data?.code });
      observe('execution', { id: started.execution_id, http: reopened.status, before: summary(before), after: summary(reopened.data) });
      assert.ok([200, 204].includes(deleted.status));
      assert.equal(memberAccess.status, 401);
      assert.equal(memberAccess.data?.code, 'unauthorized');
      assert.equal(reopened.status, 200);
      assert.deepEqual(summary(reopened.data), summary(before));
    });
  const reader = async name => keyFor(await person(name, 'admin', false));
  async function executeReport(name, expression, outputTransform, key) {
    const execution = expect(await request('POST', executions, { key: admin, body: {
      source: 'draft', name, input: {},
      definition: { name, steps: [{ id: 'render', kind: 'transform', language: 'javascript', expression }],
        output_transform: outputTransform },
    } }), 200);
    assert.ok(execution.execution_id);
    const path = executions + '/' + execution.execution_id;
    const detail = await request('GET', path, { key });
    const steps = await request('GET', path + '/steps', { key });
    return { id: execution.execution_id, runStatus: execution.status, output: execution.output,
      detailStatus: detail.status, persistedStatus: detail.data?.status, markdown: detail.data?.result_markdown,
      stepsStatus: steps.status, preview: steps.data?.items?.find(step => step.step_key === 'render')?.output_preview };
  }

  await verify('finance-retains-decimal-cent-above-javascript-integer-range',
    'apps/engine/src/http/reference/sandbox-data-tools.en.md:14-17',
    'The adjustment adds exactly one cent to an integer-range decimal balance and keeps an ordinary cent adjustment exact.',
    async observe => {
      const expression = 'return { large: sk.money.add("9007199254740992", "0.01"), control: sk.money.add("25", "0.01") };';
      const result = await executeReport('Ledger adjustment', expression, '$scope.render.data', await reader('ledger-reviewer'));
      observe('execution', result);
      assert.equal(result.runStatus, 'succeeded');
      assert.equal(result.persistedStatus, 'succeeded');
      assert.equal(result.detailStatus, 200);
      assert.equal(result.stepsStatus, 200);
      assert.deepEqual(result.preview, { large: '9007199254740992.01', control: '25.01' });
      assert.deepEqual(result.output, result.preview);
    });

  await verify('report-author-retains-literal-punctuation-in-text-mode',
    'apps/engine/src/http/reference/sandbox-data-tools.en.md:22',
    'Text mode preserves literal punctuation and the default HTML mode escapes it in the independently reopened run.',
    async observe => {
      const expression = 'const data = { name: "A & B <North>" }; return { text: sk.template.render("Dock {{name}}", data, { mode: "text" }), html: sk.template.render("Dock {{name}}", data) };';
      const result = await executeReport('Warehouse note', expression, '$scope.render.data', await reader('note-reviewer'));
      observe('execution', result);
      assert.equal(result.runStatus, 'succeeded');
      assert.equal(result.persistedStatus, 'succeeded');
      assert.equal(result.stepsStatus, 200);
      assert.deepEqual(result.preview, { text: 'Dock A & B <North>', html: 'Dock A &amp; B &lt;North&gt;' });
      assert.deepEqual(result.output, result.preview);
    });

  await verify('report-reader-reopens-name-based-markdown-after-output-transform',
    'apps/engine/src/http/reference/reference-files-results-signals.en.md:64-83',
    'A final output transform creates the name-based Markdown report and preserves the originally computed step values in history.',
    async observe => {
      const result = await executeReport('Shift report', 'return { heading: "Shift handover", total: 5 };',
        '{"result_markdown": "# " & $scope.render.data.heading & ": " & $string($scope.render.data.total)}',
        await reader('shift-reviewer'));
      observe('execution', result);
      assert.equal(result.runStatus, 'succeeded');
      assert.equal(result.persistedStatus, 'succeeded');
      assert.equal(result.stepsStatus, 200);
      assert.deepEqual(result.preview, { heading: 'Shift handover', total: 5 });
      assert.deepEqual(result.output, { result_markdown: '# Shift handover: 5' });
      assert.equal(result.markdown, '# Shift handover: 5');
    });

  const vault = '/v1/vault';
  const addVault = (key, scope, environment, name, token) => request('POST', vault,
    { key, body: { kind: 'secret', scope, environment, name, token } });
  const metadata = value => ({ id: value?.id, name: value?.name, environment: value?.environment, version: value?.version });

  await verify('vault-maintainer-rotates-one-environment-with-shared-handle',
    'apps/engine/src/http/reference/reference-vault.en.md:23-25,74-82',
    'Rotation advances the development item version while preserving the separately stored production item with the same handle.',
    async observe => {
      const auditKey = await reader('vault-rotation-auditor');
      const dev = expect(await addVault(admin, 'workspace', 'dev', 'dispatch-routing', 'qa-synthetic-dev-initial'), 201);
      const prodResult = await addVault(admin, 'workspace', 'prod', 'dispatch-routing', 'qa-synthetic-prod-initial');
      observe('productionSetup', { status: prodResult.status, code: prodResult.data?.code, item: metadata(prodResult.data) });
      const prod = expect(prodResult, 201);
      assert.notEqual(dev.id, prod.id);
      const devPath = vault + '/' + dev.id;
      const prodPath = vault + '/' + prod.id;
      const rotation = await request('PATCH', devPath, { key: admin, body: { token: 'qa-synthetic-dev-rotated' } });
      const readDev = await request('GET', devPath, { key: auditKey });
      const readProd = await request('GET', prodPath, { key: auditKey });
      observe('rotation', { status: rotation.status, dev: metadata(dev), prod: metadata(prod),
        readDev: { status: readDev.status, item: metadata(readDev.data) },
        readProd: { status: readProd.status, item: metadata(readProd.data) } });
      assert.equal(rotation.status, 200);
      assert.equal(readDev.status, 200);
      assert.equal(readProd.status, 200);
      assert.deepEqual(metadata(readDev.data), { ...metadata(dev), version: dev.version + 1 });
      assert.deepEqual(metadata(readProd.data), metadata(prod));
    });

  await verify('vault-owner-finds-private-item-without-showing-it-in-peer-inventory',
    'apps/engine/src/http/reference/reference-vault.en.md:27-33,84-94',
    'A personal item appears in its owner inventory and a shared control remains visible to both members.',
    async observe => {
      const first = await keyFor(await person('private-item-owner', 'member', false));
      const second = await keyFor(await person('private-item-peer', 'member', false));
      const shared = expect(await addVault(admin, 'workspace', 'dev', 'shared-note-control', 'qa-synthetic-shared-value'), 201);
      const personal = await addVault(first, 'person', 'dev', 'personal-note', 'qa-synthetic-personal-value');
      observe('personalCreate', { status: personal.status, item: metadata(personal.data) });
      const item = expect(personal, 201);
      const path = vault + '?environment=dev';
      const ownerView = await request('GET', path, { key: first });
      const peerView = await request('GET', path, { key: second });
      const ids = response => response.data?.items?.map(row => row.id);
      observe('inventories', { owner: { status: ownerView.status, ids: ids(ownerView) },
        peer: { status: peerView.status, ids: ids(peerView) }, shared: shared.id });
      assert.equal(ownerView.status, 200);
      assert.equal(peerView.status, 200);
      assert.ok(ids(ownerView).includes(item.id));
      assert.ok(ids(ownerView).includes(shared.id));
      assert.ok(ids(peerView).includes(shared.id));
      assert.ok(!ids(peerView).includes(item.id));
    });
} finally {
  report.ended = new Date().toISOString();
  writeFileSync(process.env.QA_FIRST_OUTPUT + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
