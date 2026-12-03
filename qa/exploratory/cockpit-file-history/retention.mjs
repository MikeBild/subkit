import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';

const base = process.env.QA_BASE;
const output = process.env.QA_HISTORY_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const name = n => 'dispatch-revision-' + n + '.txt';
const content = n => Buffer.from('Synthetic dispatch handbook\nLoading bay revision ' + n + '.\n');
const redact = text => String(text).replaceAll(/[a-f0-9-]{36}/g, ':id').replaceAll(/127\.0\.0\.1:\d+/g, 'loopback');
const record = (event, details) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...details}) + '\n');
let admin, browser;
const mismatches = [];
function compare(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  record('check', {label, expected, actual, pass});
  if (!pass) mismatches.push(label);
}
async function api(method, path, payload, status) {
  const resp = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: {'content-type': 'application/json', ...(admin && {authorization: 'Bearer ' + admin})},
    ...(payload !== undefined && {body: JSON.stringify(payload)}),
  });
  const body = await resp.json().catch(() => ({}));
  record('http', {method, route: redact(path), status: resp.status, code: body.code});
  if (status !== undefined) assert.equal(resp.status, status, redact(path) + ' ' + body.code);
  return {status: resp.status, body};
}
async function cli(args, label) {
  const outcome = await new Promise((resolve, reject) => {
    const command = spawn(process.env.QA_HISTORY_CLI, args, {
      env: {PATH: process.env.PATH, HOME: process.cwd() + '/home',
        SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: admin}, timeout: 40000,
    });
    let stdout = '', stderr = '';
    command.stdout.on('data', data => stdout += data);
    command.stderr.on('data', data => stderr += data);
    command.on('error', reject);
    command.on('close', exit => resolve({exit, stdout, stderr}));
  });
  let value;
  try { value = JSON.parse(outcome.stdout); } catch { value = {}; }
  record('cli', {label, exit: outcome.exit, status: value.status, execution: value.execution_id,
    diagnostic: redact(outcome.stderr).trim().slice(0, 600)});
  return {exit: outcome.exit, value};
}
async function issueKey(id, name) {
  return (await api('POST', '/v1/identity/api-keys', {
    owner_kind: 'user', owner_id: id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).body.plaintext_key;
}


async function read(reader, path) {
  const response = await fetch(base + path, {
    headers: {authorization: 'Bearer ' + reader}, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  const observed = {status: response.status, sha256: response.ok ? digest(bytes) : null};
  record('reader', {route: redact(path), ...observed});
  return observed;
}

const expectedRead = n => ({status: 200, sha256: digest(content(n))});
const sequence = (newest, oldest) => Array.from({length: newest - oldest + 1}, (_, i) => newest - i);

try {
  const boot = (await api('POST', '/v1/bootstrap/complete', {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'dispatch-owner@subkit-qa.example',
    tenant_name: 'Synthetic dispatch office', llm_provider: 'mock', llm_api_key: 'mock',
  }, 200)).body;
  admin = boot.api_key;
  const member = (await api('POST', '/v1/identity/users', {
    email: 'dispatch-reader@subkit-qa.example', display_name: 'Dispatch reader', role: 'member', invite: {},
  }, 201)).body;
  await api('POST', '/v1/identity/invites/redeem', {token: member.invite.plaintext_token}, 200);
  const reader = await issueKey(member.id, 'Dispatch reader');
  admin = await issueKey(boot.user_id, 'Dispatch owner');

  writeFileSync(name(1), content(1));
  const upload = await cli(['files', 'upload', name(1), '--json'], 'publish original handbook');
  assert.equal(upload.exit, 0);
  const id = upload.value.id;
  assert.match(id, /^fid_[0-9a-f-]{36}$/);
  const route = '/v1/files/' + id;
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const page = await browser.newPage({viewport: {width: 1280, height: 820}, reducedMotion: 'reduce'});
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(admin);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout: 4000}).then(() => true, () => false)) await skip.click();

  const tab = page.getByTestId('kn-tab-versions');
  const row = n => page.getByTestId('kn-version-' + n);
  const openFile = async n => {
    await page.goto(base + '/cockpit/files/' + id);
    await page.getByRole('heading', {name: name(n), exact: true}).waitFor();
  };
  async function history(label, expected) {
    await tab.click();
    await row(expected[0]).waitFor();
    const offered = await page.getByRole('tabpanel').locator('button[data-testid^=kn-version-]')
      .evaluateAll(buttons => buttons.map(button => Number(button.dataset.testid.split('-').at(-1))));
    compare(label, offered, expected);
    return offered;
  }

  await openFile(1);
  for (let n = 2; n <= 22; n++) {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'), page.getByTestId('kn-files-replace').click(),
    ]);
    await chooser.setFiles({name: name(n), mimeType: 'text/plain', buffer: content(n)});
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.endsWith(route + '/replace') && r.request().method() === 'POST'),
      page.getByTestId('kn-files-replace-confirm').click(),
    ]);
    record('cockpit-replace', {revision: n, status: response.status(), sha256: digest(content(n))});
    assert.ok(response.ok());
    await page.getByRole('heading', {name: name(n), exact: true}).waitFor();
    if (n === 21) {
      await openFile(21);
      await history('At capacity, v1 is still offered', sequence(21, 1));
      compare('Member can still read v1 at capacity', await read(reader, route + '/versions/1/content'), expectedRead(1));
    }
  }

  await openFile(22);
  const offered = await history('After crossing capacity, Cockpit offers current v22 and earlier v21 through v2', sequence(22, 2));
  await row(2).scrollIntoViewIfNeeded();
  await page.screenshot({path: output + '/oldest-offered.png', animations: 'disabled'});
  compare('Current v22 remains usable', await read(reader, route + '/content'), expectedRead(22));
  compare('Oldest retained v2 has its original bytes', await read(reader, route + '/versions/2/content'), expectedRead(2));
  if (offered.includes(2)) {
    await row(2).click();
    await page.getByTestId('kn-version-sheet').getByText('Loading bay revision 2.', {exact: false}).first().waitFor();
    await page.screenshot({path: output + '/restore-choice.png', animations: 'disabled'});
    await page.getByTestId('kn-version-restore').click();
    const [restore] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.endsWith(route + '/versions/2/restore') && r.request().method() === 'POST'),
      page.getByTestId('kn-restore-confirm-confirm').click(),
    ]);
    record('cockpit-restore', {source: 2, status: restore.status()});
    compare('Cockpit accepted recovery of v2', restore.status(), 200);
    if (restore.ok()) {
      await openFile(2);
      await history('Recovery appends v23 and ages out v2', sequence(23, 3));
      const versions = (await api('GET', route + '/versions', undefined, 200)).body.items;
      const current = versions.find(v => v.current);
      compare('Current revision identifies its recovery source',
        {version: current?.version, restored_from: current?.restored_from}, {version: 23, restored_from: 2});
      compare('Member reads recovered v2 bytes as current', await read(reader, route + '/content'), expectedRead(2));
      compare('The displaced current v22 remains in history', await read(reader, route + '/versions/22/content'), expectedRead(22));
      await page.screenshot({path: output + '/recovered.png', animations: 'disabled'});
    }
  }
  record('goal', {id: 'cockpit-file-recover-oldest-retained-revision', status: mismatches.length ? 'failed' : 'passed',
    expected: 'A curator can recover the oldest retained dispatch handbook after the first revision ages out, while members can continue reading the current handbook.',
    actual: {replacementCount: 21, offeredAtDecision: offered, mismatches}});
  if (mismatches.length) process.exitCode = 1;
} catch (error) {
  record('harness-error', {message: redact(error.message)});
  throw error;
} finally {
  await browser?.close();
}
