import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const start = Date.now();
const out = env.QA_FIRST_OUTPUT;
const expected = 'The current file version returns HTTP 409 current_version without changing history; restoring an earlier version succeeds and appends a version with its original bytes.';
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [{ id: 'cli-refuse-restore-of-current-file-version',
    expected, basis: ['apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md:65-95',
      'apps/engine/src/api/operations/files.ts:365-371'], status: 'blocked', cli: [], http: [], observed: {} }] };
const row = report.cases[0];
const observed = row.observed;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
let browser;
let actor;
let phase = 'fixture';

async function http(path, { key = actor, method = 'GET', body, privateResponse = false } = {}) {
  const res = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(12000), headers: {
    'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  row.http.push({ method, path, status: res.status });
  if (path.endsWith('/content')) return { status: res.status, hash: digest(Buffer.from(await res.arrayBuffer())) };
  const data = await res.json();
  if (!privateResponse && data.code) row.http.at(-1).code = data.code;
  return { status: res.status, data };
}

function cli(...args) {
  const p = spawnSync(env.QA_FIRST_CLI, args, { encoding: 'utf8', timeout: 18000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
    SUBKIT_API_KEY: actor, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  assert.ifError(p.error);
  const redact = value => value.replace(/wf_live_[\w-]+/g, '[redacted]').replaceAll(process.cwd(), '[fixture]');
  row.cli.push({ args, exit: p.status, stdout: redact(p.stdout), stderr: redact(p.stderr) });
  let value;
  try { value = JSON.parse(p.stdout); } catch {}
  return { exit: p.status, value };
}

try {
  const boot = await http('/v1/bootstrap/complete', { method: 'POST', privateResponse: true, body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'versions@example.test',
    tenant_name: 'Synthetic file versions', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  assert.equal(boot.status, 200);
  actor = boot.data.api_key;
  const person = await http('/v1/identity/api-keys', { method: 'POST', privateResponse: true, body: {
    owner_kind: 'user', owner_id: boot.data.user_id, name: 'Synthetic file curator',
  } });
  assert.equal(person.status, 201);
  actor = person.data.plaintext_key;
  const member = await http('/v1/identity/users', { method: 'POST', privateResponse: true, body: {
    email: 'versions-reader@example.test', display_name: 'Versions reader', role: 'member', invite: {},
  } });
  assert.equal(member.status, 201);
  const redeemed = await http('/v1/identity/invites/redeem', { method: 'POST', privateResponse: true,
    body: { token: member.data.invite.plaintext_token } });
  assert.equal(redeemed.status, 200);
  const issued = await http('/v1/identity/api-keys', { method: 'POST', privateResponse: true, body: {
    owner_kind: 'user', owner_id: member.data.id, name: 'Synthetic independent version reader', scopes: ['file:read'],
  } });
  assert.equal(issued.status, 201);
  const reader = issued.data.plaintext_key;

  const original = 'Synthetic manifest version one.\n';
  const replacement = 'Synthetic manifest version two.\n';
  writeFileSync('manifest-original.txt', original);
  writeFileSync('manifest-current.txt', replacement);
  const uploaded = cli('files', 'upload', 'manifest-original.txt', '--json');
  assert.equal(uploaded.exit, 0);
  const id = uploaded.value.id;
  const file = '/v1/files/' + id;
  assert.equal(cli('files', 'replace', id, 'manifest-current.txt', '--json').exit, 0);
  const versions = async () => {
    const r = await http(file + '/versions', { key: reader });
    assert.equal(r.status, 200);
    return r.data.items.map(v => ({ version: v.version, current: v.current }));
  };
  const content = () => http(file + '/content', { key: reader });
  observed.before = { versions: await versions(), content: await content() };
  assert.deepEqual(observed.before, { versions: [{ version: 2, current: true }, { version: 1, current: false }],
    content: { status: 200, hash: digest(replacement) } });

  phase = 'action';
  const refused = cli('files', 'restore', id, '2', '--json');
  observed.refusal = { exit: refused.exit, code: refused.value?.code ?? null, trace: refused.value?.trace_id ?? null };
  observed.afterRefusal = { versions: await versions(), content: await content() };
  const control = cli('files', 'restore', id, '1', '--json');
  observed.control = { exit: control.exit, id: control.value?.id ?? null, versions: await versions(), content: await content() };

  phase = 'evidence';
  const log = 'engine.log';
  const requests = [{ method: 'POST', path: file + '/versions/2/restore',
    status: observed.refusal.code === 'current_version' ? 409 : refused.exit === 0 ? 200 : 409,
    traceId: observed.refusal.trace ?? undefined, execution: null },
    { method: 'POST', path: file + '/versions/1/restore', status: control.exit === 0 ? 200 : 409, execution: null },
    { method: 'GET', path: file + '/versions', status: 200, count: 3, execution: null },
    { method: 'GET', path: file + '/content', status: 200, count: 3, execution: null }];
  writeEngineRequestProof(out, start, requests, log);

  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? '/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM ?? '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(actor);
  await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/), field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4000 }).then(() => true, () => false)) await skip.click();
  await page.goto(env.QA_BASE + '/cockpit/files/' + id);
  await page.getByRole('heading', { name: 'manifest-original.txt', exact: true }).waitFor();
  await page.getByTestId('kn-tab-versions').click();
  await page.getByTestId('kn-version-1').waitFor();
  await page.screenshot({ path: out + '/versions-after-actions.png', animations: 'disabled' });

  phase = 'assertions';
  assert.notEqual(observed.refusal.exit, 0);
  assert.equal(observed.refusal.code, 'current_version');
  assert.deepEqual(observed.afterRefusal, observed.before);
  assert.equal(observed.control.exit, 0);
  assert.equal(observed.control.id, id);
  assert.deepEqual(observed.control.versions, [
    { version: 3, current: true }, { version: 2, current: false }, { version: 1, current: false },
  ]);
  assert.deepEqual(observed.control.content, { status: 200, hash: digest(original) });
  row.status = 'passed';
} catch (error) {
  row.status = phase === 'assertions' ? 'failed' : phase === 'fixture' ? 'blocked' : 'inconclusive';
  row.reason = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').replaceAll(process.cwd(), '[fixture]').slice(0, 1200);
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(out + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
