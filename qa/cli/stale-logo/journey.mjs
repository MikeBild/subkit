import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const start = Date.now();
const out = env.QA_FIRST_OUTPUT;
const base = '/v1/tenant/branding';
const filename = 'exported-logo.png';
const expected = 'An explicitly obsolete logo revision yields HTTP 404, preserving the existing destination. The current revision returns the same normalized PNG in an independent authenticated HTTP read and CLI export.';
const result = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [{ id: 'cli-stale-branding-logo-revision-preserves-local-copy',
    status: 'blocked', expected, basis: ['apps/engine/src/http/reference/cockpit-branding.en.md:24-40',
      'apps/engine/src/http/routes/tenant-branding.ts:29-47'], cli: [], http: [], observed: {} }] };
const row = result.cases[0];
const o = row.observed;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const isPng = bytes => bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
let key;
let browser;
let phase = 'fixture';
const clean = value => String(value).replaceAll(env.QA_FIRST_BOOTSTRAP, '[fixture-token]')
  .replace(/wf_live_[\w-]+/g, '[fixture-key]').replaceAll(process.cwd(), '[fixture-directory]');

async function request(path, method = 'GET', body, credential = key) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(15000), headers: {
    ...(credential ? { authorization: 'Bearer ' + credential } : {}), 'content-type': 'application/json',
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  row.http.push({ method, path, status: response.status });
  return response;
}
async function json(path, wanted = 200, method = 'GET', body, credential = key) {
  const response = await request(path, method, body, credential);
  assert.equal(response.status, wanted, method + ' ' + path);
  return response.json();
}
function publish(revision, fixture) {
  const jpeg = readFileSync(new URL('../../exploratory/branding/' + fixture + '.jpg', import.meta.url));
  return json(base, 200, 'PUT', { revision, display_name: null, subtitle: 'Synthetic logo revision',
    palette: 'teal', logos: { light: { operation: 'replace', mime_type: 'image/jpeg',
      content_base64: jpeg.toString('base64') }, dark: { operation: 'keep' } } });
}
function cli(revision) {
  const args = ['branding', 'logo', 'light', '--revision', String(revision), '--output', filename, '--json'];
  const child = spawnSync(env.QA_FIRST_CLI, args, { encoding: 'utf8', timeout: 15000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
    SUBKIT_API_KEY: key, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  assert.ifError(child.error);
  row.cli.push({ args, exit: child.status, stdout: clean(child.stdout), stderr: clean(child.stderr) });
  return child.status;
}
function local() {
  const bytes = readFileSync(filename);
  return { sha256: hash(bytes), png: isPng(bytes) };
}

try {
  const boot = await json('/v1/bootstrap/complete', 200, 'POST', { token: env.QA_FIRST_BOOTSTRAP,
    admin_email: 'logos@example.test', tenant_name: 'Synthetic logo workspace', llm_provider: 'mock', llm_api_key: 'mock' });
  key = boot.api_key;
  const admin = await json('/v1/identity/api-keys', 201, 'POST', {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic logo editor' });
  key = admin.plaintext_key;
  const member = await json('/v1/identity/users', 201, 'POST', {
    email: 'logos-reader@example.test', display_name: 'Independent logo reader', role: 'member', invite: {},
  });
  await json('/v1/identity/invites/redeem', 200, 'POST', { token: member.invite.plaintext_token });
  const reader = (await json('/v1/identity/api-keys', 201, 'POST', {
    owner_kind: 'user', owner_id: member.id, name: 'Independent logo reader' })).plaintext_key;
  const initial = await json(base);
  const original = await publish(initial.revision, 'light');
  const path = revision => base + '/logo?theme=light&revision=' + revision;
  const originalResponse = await request(path(original.revision), 'GET', undefined, reader);
  assert.equal(originalResponse.status, 200);
  const originalBytes = Buffer.from(await originalResponse.arrayBuffer());
  assert.equal(cli(original.revision), 0);
  o.before = local();
  assert.deepEqual(o.before, { sha256: hash(originalBytes), png: true });
  const current = await publish(original.revision, 'dark');
  assert.equal(current.revision, original.revision + 1);
  o.revisions = { obsolete: original.revision, current: current.revision };

  phase = 'action';
  o.obsoleteCli = cli(original.revision);
  o.afterObsolete = local();
  const obsolete = await request(path(original.revision), 'GET', undefined, reader);
  o.obsoleteHttp = { status: obsolete.status, body: clean(await obsolete.text()).slice(0, 300) };
  const fresh = await request(path(current.revision), 'GET', undefined, reader);
  const bytes = Buffer.from(await fresh.arrayBuffer());
  o.currentHttp = { status: fresh.status, sha256: hash(bytes), png: isPng(bytes) };
  o.currentCli = cli(current.revision);
  o.currentLocal = local();

  phase = 'evidence';
  const journal = readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  }).filter(entry => entry.module === 'http' && entry.action === 'request.completed' &&
    entry.method === 'GET' && entry.path === base + '/logo' && Date.parse(entry.ts) >= start);
  const cliRequests = journal.filter(entry => entry.trace_id?.startsWith('cli-'));
  assert.equal(cliRequests.length, 3, 'Exactly three logo requests must come from the CLI');
  assert.equal(journal.length, 6, 'Exactly three independent HTTP and three CLI downloads');
  o.cliEngineStatuses = cliRequests.map(entry => entry.status);
  writeEngineRequestProof(out, start, [
    ...cliRequests.map(entry => ({ method: 'GET', path: entry.path, traceId: entry.trace_id, status: entry.status, execution: null })),
    { method: 'GET', path: base, status: 200, execution: null },
    { method: 'PUT', path: base, status: 200, count: 2, execution: null },
  ], 'engine.log');

  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? '/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM ?? '/usr/bin/chromium' });
  const page = await browser.newPage({ colorScheme: 'light', viewport: { width: 1320, height: 900 } });
  page.setDefaultTimeout(12000);
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/), field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 3500 }).then(() => true, () => false)) await skip.click();
  const image = page.getByTestId('cockpit-wordmark-icon').locator('img');
  await image.waitFor();
  o.cockpitRevision = Number(new URL(await image.evaluate(async i => { await i.decode(); return i.currentSrc; })).searchParams.get('revision'));
  await page.screenshot({ path: out + '/new-logo-after-download.png', animations: 'disabled' });

  phase = 'assertions';
  assert.deepEqual(o.cliEngineStatuses, [200, 404, 200]);
  assert.notEqual(o.obsoleteCli, 0);
  assert.equal(o.obsoleteHttp.status, 404);
  assert.deepEqual(o.afterObsolete, o.before);
  assert.equal(o.currentCli, 0);
  assert.equal(o.currentHttp.status, 200);
  assert.equal(o.currentHttp.png, true);
  assert.notEqual(o.currentHttp.sha256, o.before.sha256);
  assert.deepEqual(o.currentLocal, { sha256: o.currentHttp.sha256, png: true });
  assert.equal(o.cockpitRevision, current.revision);
  row.status = 'passed';
} catch (error) {
  row.status = phase === 'assertions' ? 'failed' : phase === 'fixture' ? 'blocked' : 'inconclusive';
  row.reason = clean(error.message).slice(0, 1000);
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(out + '/result.json', JSON.stringify(result, null, 2) + '\n');
}
