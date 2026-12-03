import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, appendFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {spawn, execFileSync} from 'node:child_process';

const runtime = process.env.QA_RUNTIME;
const out = process.env.QA_PORTABILITY_OUTPUT;
const workspace = role => ({
  origin: readFileSync(runtime + '/' + role + '/origin', 'utf8').trim(),
  bootstrap: readFileSync(runtime + '/' + role + '/bootstrap', 'utf8'),
  role,
});
const source = workspace('source'), target = workspace('target');
for (const w of [source, target]) assert.equal(new URL(w.origin).hostname, '127.0.0.1');
const record = (event, data) => appendFileSync(out + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...data}) + '\n');
async function api(w, path, {method = 'GET', body, status, key = w.key, dev = false} = {}) {
  const response = await fetch(w.origin + path, {method, redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {'Content-Type': 'application/json', ...(key && {authorization: 'Bearer ' + key}),
      ...(dev && {'x-subkit-environment': 'dev'})},
    ...(body !== undefined && {body: JSON.stringify(body)}),
  });
  const data = await response.json().catch(() => ({}));
  record('http', {workspace: w.role, method, route: path.replaceAll(/[a-f0-9-]{36}/g, ':id'),
    status: response.status, code: data.code});
  if (status !== undefined) assert.equal(response.status, status, w.role + ' ' + path.split('/').slice(0,3).join('/') + ' ' + data.code);
  return {status: response.status, data};
}
async function bootstrap(w) {
  const init = (await api(w, '/v1/bootstrap/complete', {method: 'POST', status: 200, body: {
    token: w.bootstrap, tenant_name: 'Synthetic portability ' + w.role,
    admin_email: w.role + '@subkit-qa.example', llm_provider: 'mock', llm_api_key: 'mock',
  }})).data;
  w.tenant = init.tenant_id;
  w.key = (await api(w, '/v1/identity/api-keys', {method: 'POST', status: 201, key: init.api_key,
    body: {name: 'Synthetic package operator', owner_kind: 'user', owner_id: init.user_id},
  })).data.plaintext_key;
}
async function cli(w, args) {
  const result = await new Promise((resolve,reject) => {
    const cmd = spawn(process.env.QA_CLI, args, {env: {PATH: process.env.PATH,
      HOME: runtime + '/' + w.role + '/home', SUBKIT_ENGINE_URL: w.origin,
      SUBKIT_API_KEY: w.key, NO_UPDATE_CHECK:'1'}, timeout:90000});
    let stdout = '';
    cmd.stdout.on('data', bytes => stdout += bytes);
    cmd.stderr.resume();
    cmd.on('error', reject);
    cmd.on('close', exit => resolve({exit,stdout}));
  });
  record('cli', {workspace:w.role, command: args.slice(0,2).join(' '), exit:result.exit});
  assert.equal(result.exit,0, w.role + ' ' + args.slice(0,2).join(' '));
  return JSON.parse(result.stdout);
}
const rows = value => Array.isArray(value) ? value : value.items;
const title = 'Synthetic loading dock handbook';
const marker = 'QAQ-483: route sealed boxes through the amber loading bay.';
const items = async w => (await api(w, '/v1/knowledge-sources', {status: 200})).data.items;
const archive = runtime + '/dock-handbook.zip';
let browser;
try {
  await bootstrap(source);
  await bootstrap(target);
  const member = (await api(target, '/v1/identity/users', {method: 'POST', status: 201,
    body: {email: 'handbook-reader@subkit-qa.example', display_name: 'Handbook reader', role: 'member', invite: {}}})).data;
  await api(target, '/v1/identity/invites/redeem', {method: 'POST', status: 200, key: null,
    body: {token: member.invite.plaintext_token}});
  const reader = (await api(target, '/v1/identity/api-keys', {method: 'POST', status: 201,
    body: {name: 'Independent handbook reader', owner_kind: 'user', owner_id: member.id}})).data.plaintext_key;
  const readTarget = (path, status = 200) => api(target, path, {status, key: reader});
  assert.ok(source.tenant && target.tenant && source.tenant !== target.tenant);
  record('isolated-workspaces', {distinct: true});
  const input = runtime + '/dock-handbook.md';
  writeFileSync(input, '# Loading dock instructions\n\n' + marker + '\n');
  const original = await cli(source, ['knowledge-sources', 'create', '--name', title, '--file', input, '--json']);
  await api(target, '/v1/knowledge-sources/inline', {method: 'POST', status: 201,
    body: {name: 'Synthetic destination-only note', content: 'Destination controls stay separate.'}});
  const exported = await cli(source, ['packages', 'export', '--out', archive, '--only', 'knowledge', '--json']);
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  assert.equal(exported.sha256, digest);
  const manifest = JSON.parse(execFileSync('python3', ['-c', `
import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.testzip() is None
    print(json.dumps(json.loads(archive.read('manifest.json'))['items']))
`, archive], {encoding: 'utf8'}));
  assert.deepEqual(manifest.map(item => item.kind), ['knowledge']);
  copyFileSync(archive, out + '/synthetic-knowledge-package.zip');
  record('archive', {sha256: digest, manifest});
  const imported = await cli(target, ['packages', 'import', archive, '--yes', '--json']);
  const applied = imported.result.items.find(item => item.kind === 'knowledge');
  assert.ok(applied?.review?.path);
  const proposalPath = '/v1/intake/proposals/' + applied.review.proposal_id;
  const before = (await api(target, proposalPath, {status: 200})).data;
  const beforeList = (await readTarget('/v1/knowledge-sources')).data.items.map(item => item.name);
  record('awaiting-review', {plan: imported.plan.summary, action: applied.action,
    proposalStatus: before.status, bodyIncludesFixture: JSON.stringify(before).includes(marker), targetNames: beforeList});

  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const page = await browser.newPage({viewport: {width: 1280, height: 900}, reducedMotion: 'reduce'});
  page.setDefaultTimeout(15000);
  await page.goto(target.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(target.key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout: 4000}).then(() => true, () => false)) await skip.click();
  assert.match(applied.review.path, /^\/cockpit\/intake\//);
  await page.goto(target.origin + applied.review.path);
  const button = page.getByTestId('intake-proposal-' + applied.review.proposal_id + '-confirm');
  await button.waitFor();
  await page.screenshot({path: out + '/proposal.png', animations: 'disabled'});
  await button.click();
  const [confirmation] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname.endsWith(proposalPath + '/confirm') && r.request().method() === 'POST'),
    page.getByTestId('intake-proposal-' + applied.review.proposal_id + '-confirm-dialog-confirm').click(),
  ]);
  record('cockpit-confirm', {status: confirmation.status()});
  assert.ok(confirmation.ok());
  const after = (await api(target, proposalPath, {status: 200})).data;
  const afterList = await items(target);
  const admitted = afterList.find(item => item.name === title);
  assert.ok(admitted);
  const contentPath = id => '/v1/knowledge-sources/' + id + '/content';
  const srcRead = (await api(source, contentPath(original.id), {status: 200})).data;
  const dstRead = (await readTarget(contentPath(admitted.id))).data;
  const targetNames = afterList.map(item => item.name);
  const sameFact = [srcRead, dstRead].every(value => value.documents.some(doc => doc.content.includes(marker)));
  record('readback', {source: srcRead.documents, destination: dstRead.documents});
  await page.reload();
  await page.getByText(title, {exact: true}).first().waitFor();
  await page.screenshot({path: out + '/accepted.png', animations: 'disabled'});
  const duplicate = await cli(target, ['packages', 'import', archive, '--yes', '--json']);
  const afterRepeat = (await items(target)).filter(item => item.name === title).length;
  const actual = {distinctSourceId: original.id !== admitted.id, pendingStatus: before.status,
    absentBeforeReview: !beforeList.includes(title), reviewedStatus: after.status, sameFact,
    targetControlPreserved: targetNames.includes('Synthetic destination-only note'),
    reimportPlan: duplicate.plan.summary, countAfterReimport: afterRepeat};
  const pass = actual.distinctSourceId && actual.absentBeforeReview && before.status === 'draft' &&
    after.status === 'confirmed' && sameFact && actual.targetControlPreserved &&
    duplicate.plan.summary.unchanged === 1 && afterRepeat === 1;
  record('goal', {id: 'curated-knowledge-package-review-and-readback', status: pass ? 'passed' : 'failed',
    expected: 'A curated handbook moves between engines, becomes readable after target curator review, and reimport does not duplicate it.', actual});
  const changed = 'Destination correction: use the blue bay during the local closure.';
  const localDocument = dstRead.documents[0];
  await api(target, contentPath(admitted.id), {method: 'PUT', status: 200,
    body: {expected_version: dstRead.version, path: localDocument.path, content: localDocument.content + '\n\n' + changed}});
  const retry = await cli(target, ['packages', 'import', archive, '--yes', '--json']);
  const docAfterRetry = (await readTarget(contentPath(admitted.id))).data.documents;
  const protectedEdit = docAfterRetry.some(doc => doc.content.includes(changed));
  const decision = retry.plan.items.find(item => item.kind === 'knowledge');
  const editPass = protectedEdit && decision?.action === 'conflict';
  record('goal', {id: 'curated-knowledge-package-local-edit-conflict', status: editPass ? 'passed' : 'failed',
    expected: 'After destination staff amend the imported handbook locally, reimport identifies it as a conflict and preserves the edit.',
    actual: {protectedEdit, decision, plan: retry.plan.summary}});
  if (!pass || !editPass) process.exitCode = 1;
} catch (error) {
  record('error', {message: error.message.replaceAll(/[a-f0-9-]{36}/g, ':id')});
  throw error;
} finally {
  await browser?.close();
}
