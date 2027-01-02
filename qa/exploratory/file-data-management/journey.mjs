import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const report = {
  release: env.QA_RELEASE_TAG, engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA, machine_sha256: env.QA_FIRST_MACHINE_SHA,
  http: [], cli: [], cases: [], batch: env.QA_FILE_BATCH,
};
let key;
const get = async path => {
  const response = await call(path);
  report.http.push({ method: 'GET', path, status: response.status });
  return ensure(response, 200, path);
};
async function call(path, { method = 'GET', body, state, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(state ? { 'x-subkit-csrf': state.csrf } : credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  if (state) return state.page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options });
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
async function signIn(browser) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(12000);
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = page.getByTestId('setup-skip');
  const navigation = page.getByTestId('nav-settings');
  await skip.or(navigation).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await navigation.waitFor();
  const bootstrap = ensure(await call('/v1/cockpit/bootstrap', { state: { page } }), 200, 'Cockpit bootstrap');
  return { page, csrf: bootstrap.csrf_token };
}

const root = '/v1/files/';
const output = env.QA_FIRST_OUTPUT;
const sha = content => createHash('sha256').update(content).digest('hex');
const showFiles = page => page.goto(env.QA_BASE + '/cockpit/files');
const shot = (page, name) => page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' });

function cli(...args) {
  const result = spawnSync(env.QA_FIRST_CLI, args, { encoding: 'utf8', timeout: 25000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE, SUBKIT_API_KEY: key,
    NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  report.cli.push({ args, exit: result.status, stdout: result.stdout, stderr: result.stderr });
  assert.equal(result.status, 0, args.join(' ') + ': ' + result.stderr);
  return JSON.parse(result.stdout);
}

async function file(filename, text, category) {
  const res = await call(root + 'inline', { method: 'POST', body: {
    filename, content_type: 'text/plain', content_base64: Buffer.from(text).toString('base64'),
  } });
  assert.ok([200, 201].includes(res.status), 'upload returned ' + res.status);
  const id = res.data.id;
  if (category) cli('files', 'patch', id, '--category', category, '--json');
  return { id, filename, text, category };
}

async function bytes(path) {
  const res = await fetch(env.QA_BASE + path, { headers: { authorization: 'Bearer ' + key } });
  const data = await res.text();
  return { status: res.status, sha256: sha(data), text: data };
}

// The Files screen offers one filter per category and keeps the choice in the address.
const category = (page, name) => page.getByTestId('knowledge-files').getByRole('group', { name: 'Filters' })
  .getByRole('button', { name: new RegExp('^' + name + ' \\d+$') });

async function reclassify(page, row) {
  const moved = await file('Dispatch-moving.txt', 'route directions', 'dispatch');
  const retained = await file('Dispatch-retained.txt', 'warehouse checklist', 'dispatch');
  const sibling = await file('Archive-sibling.txt', 'history index', 'archive');
  await showFiles(page);
  await category(page, 'Dispatch').click();
  await page.getByText(moved.filename, { exact: true }).waitFor();
  await page.getByText(retained.filename, { exact: true }).waitFor();
  await page.waitForURL(url => url.searchParams.get('filter') === 'category-dispatch');
  const bookmark = page.url();
  row.before = { path: new URL(bookmark).pathname + new URL(bookmark).search, moved, retained, sibling };
  await shot(page, 'classification-before');
  const siblingBefore = await get(root + sibling.id);
  cli('files', 'patch', moved.id, '--category', 'archive', '--json');
  await page.goto(bookmark);
  await page.getByText(retained.filename, { exact: true }).waitFor();
  const restored = await page.waitForFunction(name => [...document.querySelectorAll('[aria-pressed=true]')]
    .some(button => button.textContent.startsWith(name)), 'Dispatch', { timeout: 5000 }).then(() => true, () => false);
  if (!restored) {
    // The verdict stays a failure; choosing the category again only completes the evidence.
    row.result = 'failed';
    row.expected = 'The reopened address of a category shows only its files';
    row.actual = 'The reopened address ' + row.before.path + ' shows the files of every category';
    await shot(page, 'classification-address-lost');
    await category(page, 'Dispatch').click();
    await page.getByText(sibling.filename, { exact: true }).waitFor({ state: 'hidden' });
  }
  assert.equal(await page.getByText(moved.filename, { exact: true }).count(), 0);
  assert.equal(await page.getByText(sibling.filename, { exact: true }).count(), 0);
  await shot(page, 'classification-reopened');
  await category(page, 'Archive').click();
  await page.getByText(moved.filename, { exact: true }).waitFor();
  await page.getByText(sibling.filename, { exact: true }).waitFor();
  row.after = { moved: await get(root + moved.id), retained: await get(root + retained.id),
    sibling: await get(root + sibling.id), movedContent: await bytes(root + moved.id + '/content') };
  assert.equal(row.after.moved.id, moved.id);
  assert.equal(row.after.moved.category, 'archive');
  assert.equal(row.after.retained.category, 'dispatch');
  assert.deepEqual(row.after.sibling, siblingBefore);
  assert.equal(row.after.movedContent.text, moved.text);
}

async function exportFiles(page, row) {
  const selected = await file('Validated-ledger.txt', 'Validated amounts: €41.25\n', 'handoff');
  const companion = await file('Ledger-readme.txt', 'Cutoff: 2026-11-24\n', 'handoff');
  const excluded = await file('Unreviewed-draft.txt', 'Unvalidated draft\n', 'drafts');
  const archive = 'validated-handoff.zip';
  row.cliReceipt = cli('packages', 'export', '--category', 'handoff', '--only', 'file', '--out', archive, '--json');
  const unpack = spawnSync('python3', ['-c', `
import base64,json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    m=json.loads(z.read("manifest.json"))
    print(json.dumps({"members":z.namelist(),"items":[{"entry":i,"metadata":json.loads(z.read(i["path"])),"blob":base64.b64encode(z.read(i["blob_path"])).decode()} for i in m["items"]]}))
`, archive], { encoding: 'utf8' });
  assert.equal(unpack.status, 0, unpack.stderr);
  row.archive = JSON.parse(unpack.stdout);
  row.archiveSha256 = sha(readFileSync(archive));
  row.source = await Promise.all([selected, companion, excluded].map(item => get(root + item.id)));
  assert.equal(row.archiveSha256, row.cliReceipt.sha256);
  const contents = row.archive.items.map(item => Buffer.from(item.blob, 'base64').toString('utf8')).sort();
  assert.deepEqual(contents, [selected.text, companion.text].sort());
  for (const item of row.archive.items) {
    assert.equal(item.entry.kind, 'file');
    assert.equal(sha(Buffer.from(item.blob, 'base64')), item.entry.blob_sha256);
  }
  writeFileSync(output + '/' + archive, readFileSync(archive));
  await showFiles(page);
  await category(page, 'Handoff').click();
  await page.getByText(selected.filename, { exact: true }).waitFor();
  await page.getByText(companion.filename, { exact: true }).waitFor();
  await shot(page, 'handoff-file-category');
}

async function owner(title, slug) {
  return ensure(await call('/v1/connectors', { method: 'POST', body: {
    name: title, slug, environment: 'dev', driver: 'http', auth_type: 'none',
    base_url: 'https://unused-fixture.example.test/' + slug,
  } }), 201, 'create connector owner').id;
}

async function linked(page, row) {
  const firstOwner = await owner('North dispatch', 'north-dispatch');
  const siblingOwner = await owner('South dispatch', 'south-dispatch');
  const first = await file('North-brief.txt', 'north brief');
  const second = await file('North-log.txt', 'north log');
  const sibling = await file('South-brief.txt', 'south brief');
  const unassigned = await file('Unassigned.txt', 'unassigned');
  for (const [record, ownerId] of [[first, firstOwner], [second, firstOwner], [sibling, siblingOwner]]) {
    cli('files', 'link', record.id, '--to', 'connector:' + ownerId);
  }
  const scope = ['files', 'list', '--linked-to', 'connector:' + firstOwner, '--limit', '1', '--json'];
  const head = cli(...scope);
  assert.ok(head.next_cursor, 'first page must supply a continuation cursor');
  const tail = cli(...scope, '--cursor', head.next_cursor);
  const other = cli('files', 'list', '--linked-to', 'connector:' + siblingOwner, '--json');
  const independent = await get(root.slice(0, -1) + '?' + new URLSearchParams({ linked_to: 'connector:' + firstOwner, limit: '20' }));
  row.observed = { firstOwner, siblingOwner, head, tail, other, independent, unassigned };
  const expected = [first.id, second.id].sort();
  assert.deepEqual([...head.items, ...tail.items].map(x => x.id).sort(), expected);
  assert.deepEqual(independent.items.map(x => x.id).sort(), expected);
  assert.deepEqual(other.items.map(x => x.id), [sibling.id]);
  assert.equal(tail.next_cursor, null);
  await page.goto(env.QA_BASE + '/cockpit/files/' + first.id);
  await page.getByRole('heading', { name: first.filename, exact: true }).waitFor();
  await shot(page, 'owner-selected-file');
}

async function retire(page, row) {
  const target = await file('Expired-draft.txt', 'expired old revision');
  const sibling = await file('Retained-record.txt', 'retained record');
  writeFileSync('Expired-draft-current.txt', 'expired current revision');
  cli('files', 'replace', target.id, 'Expired-draft-current.txt', '--json');
  const route = root + target.id;
  row.before = { versions: await get(route + '/versions'),
    previous: await bytes(route + '/versions/1/content'), current: await bytes(route + '/content'),
    sibling: await bytes(root + sibling.id + '/content') };
  assert.equal(row.before.previous.text, target.text);
  assert.equal(row.before.current.text, 'expired current revision');
  await page.goto(env.QA_BASE + '/cockpit/files/' + target.id);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByTestId('kn-files-delete').click();
  await shot(page, 'retire-versioned-file-confirm');
  const [deleted] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === route && r.request().method() === 'DELETE'),
    page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click(),
  ]);
  row.deleteStatus = deleted.status();
  await page.goto(env.QA_BASE + '/cockpit/files');
  await page.getByText(sibling.filename, { exact: true }).waitFor();
  row.after = { visible: await page.getByText('Expired-draft-current.txt', { exact: true }).count(),
    previous: await bytes(route + '/versions/1/content'), current: await bytes(route + '/content'),
    versions: (await call(route + '/versions')).status, sibling: await bytes(root + sibling.id + '/content') };
  await shot(page, 'retire-versioned-file-after');
  assert.equal(row.deleteStatus, 204);
  assert.equal(row.after.visible, 0);
  assert.equal(row.after.previous.status, 404);
  row.currentContentComparison = {
    issue: 'https://github.com/MikeBild/subkit/issues/512',
    reproduced: row.after.current.status === 200 && row.after.current.sha256 === row.before.current.sha256,
  };
  assert.equal(row.after.versions, 404);
  assert.deepEqual(row.after.sibling, row.before.sibling);
}

async function check(page, id, exercise) {
  const row = { id, result: 'unverified' };
  report.cases.push(row);
  try {
    await exercise(page, row);
    if (row.result === 'failed') process.exitCode = 1;
    else row.result = 'passed';
  } catch (error) {
    row.diagnostic = String(error.message).slice(0, 2300);
    row.route = new URL(page.url()).pathname;
    await shot(page, id + '-diagnostic').catch(() => {});
    process.exitCode = 1;
  }
}
try {
  assert.equal((await get('/health')).version, subjectEngineVersion(env));
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'data-steward@example.test',
    tenant_name: 'Synthetic file stewardship', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic data steward',
  } }), 201, 'steward key').plaintext_key;
  await allowWorkspaceEgressWithKey(env.QA_BASE, key);
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    const { page } = await signIn(browser);
    assert.ok(['classification', 'lifecycle', 'all'].includes(env.QA_FILE_BATCH));
    if (env.QA_FILE_BATCH !== 'lifecycle') {
      await check(page, 'file-steward-reclassify-in-reopened-category', reclassify);
      await check(page, 'file-steward-validate-category-archive-for-handoff', exportFiles);
    }
    if (env.QA_FILE_BATCH !== 'classification') {
      await check(page, 'file-operator-page-through-exact-owner-attachments', linked);
      await check(page, 'file-operator-retire-all-earlier-revisions', retire);
    }
  } finally { await browser.close(); }
} catch (error) {
  report.error = String(error.message).slice(0, 1500);
  process.exitCode = 1;
} finally {
  writeFileSync(output + '/observations.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ error: report.error, cases: report.cases.map(({ id, result, diagnostic }) => ({ id, result, diagnostic })) }));
}
