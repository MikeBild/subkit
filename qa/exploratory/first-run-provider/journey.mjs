import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const out = env.QA_FIRST_OUTPUT;
const release = JSON.parse(env.QA_RELEASE);
const profilePath = env.QA_FIRST_CLI_HOME + '/.subkit/config.json';
const email = 'first-run-owner@example.test';
const tenantName = 'Synthetic First-run QA';
const model = 'gpt-4.1-mini';
const prompt = 'Please reply to my fixture identifier ' + env.QA_CHAT_MARKER;
const reply = fixture => 'Fixture ' + fixture.toUpperCase() + ' completed ' + env.QA_CHAT_MARKER;
const report = {
  release: release.tag, product_commit: release.product_commit,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cli_sha256: env.QA_FIRST_CLI_SHA,
  machine_sha256: env.QA_FIRST_MACHINE_SHA,
  contract: 'https://github.com/MikeBild/subkit/blob/' + release.product_commit + '/apps/engine/src/http/reference/first-run-setup.en.md',
  goals: [],
};
let browser, page, bootstrapToken;
const save = () => writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
const journal = fixture => {
  const path = out + '/provider-' + fixture + '.jsonl';
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse) : [];
};

function sanitize(message) {
  let text = String(message);
  for (const value of [env.QA_FIRST_BOOTSTRAP, env.QA_PROBE_ACCEPT, env.QA_PROBE_REFUSE]) {
    if (value) text = text.replaceAll(value, '[redacted]');
  }
  return text.replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1200);
}
function cli(credential, provider = 'openai') {
  const run = spawnSync(env.QA_FIRST_CLI, ['init', '--token', bootstrapToken, '--engine-url', env.QA_BASE,
    '--profile', 'first-run-qa', '--admin-email', email, '--tenant-name', tenantName,
    '--llm-provider', provider, '--llm-api-key', credential, ...(provider === 'openai' ? ['--llm-model', model] : [])],
  { encoding: 'utf8', timeout: 35000, env: { PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME,
    NO_UPDATE_CHECK: '1', NO_COLOR: '1' } });
  assert.ifError(run.error);
  const output = run.stdout + run.stderr;
  const match = output.match(/\(code=([a-z_]+), http=(\d+)\)/);
  return { exit: run.status, ...(match ? { code: match[1], http: Number(match[2]) } : {}),
    complete: output.includes('bootstrap complete'), no_save_hint: /nothing was saved/i.test(output),
    retry_hint: /same token/i.test(output), saved_profile: /profile 'first-run-qa' saved/.test(output),
    error_line: match ? sanitize(run.stderr.split('\n')[0]) : undefined };
}
async function api(path, { method = 'GET', key, body, status = 200 } = {}) {
  const res = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await res.json().catch(() => null);
  assert.equal(res.status, status, method + ' ' + path + ' ' + (value?.code ?? ''));
  return value;
}
async function goal(id, expectation, run) {
  const row = { id, expectation, evidence: {} };
  report.goals.push(row);
  try {
    await run(row.evidence);
    row.status = 'passed';
  } catch (error) {
    row.status = 'needs_triage';
    row.error = sanitize(error.message);
    process.exitCode = 1;
  }
  save();
  return row.status === 'passed';
}
function capture(name) {
  return page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key]')] });
}
async function until(read, select) {
  for (let i = 0; i < 55; i++) {
    const value = await read();
    if (select(value)) return value;
    await pause(300);
  }
  throw new Error('Independent state did not settle');
}
const settings = async (tenant, key) => {
  const read = async name => (await api('/v1/settings/' + name + (tenant ? '?tenant=' + tenant : ''), { key })).value;
  return { provider: await read('llm.provider'), model: await read('llm.model') };
};

try {
  assert.equal((await api('/health')).version, subjectEngineVersion(env));
  bootstrapToken = [...readFileSync('engine.log', 'utf8').matchAll(/subkit init --token ([a-f0-9]{64})/g)].at(-1)?.[1];
  assert.ok(bootstrapToken && bootstrapToken === env.QA_FIRST_BOOTSTRAP, 'released first-run banner exposes the active disposable token');
  report.bootstrap_from_released_banner = true;
  let profile, owner;
  const provisioned = await goal('bootstrap-provisions-the-owner-once',
    'Use the offline mock bootstrap option as a setup control, save one profile, and consume the original token.', async o => {
    o.before = await api('/v1/bootstrap/status');
    assert.equal(o.before.pending, true);
    o.cli = cli('mock', 'mock');
    o.after = await api('/v1/bootstrap/status');
    assert.equal(o.cli.exit, 0);
    assert.equal(o.after.completed, true);
    const config = JSON.parse(readFileSync(profilePath, 'utf8'));
    profile = config.profiles[config.active_profile];
    assert.ok(profile.api_key && profile.active_tenant_id);
    o.profile = { name: config.active_profile, active_tenant_id: profile.active_tenant_id };
    o.replay = cli('mock', 'mock');
    assert.equal(o.replay.http, 410);
    assert.equal(o.replay.code, 'gone');
    assert.deepEqual(JSON.parse(readFileSync(profilePath, 'utf8')), config);
    const users = await api('/v1/identity/users', { key: profile.api_key });
    const matching = users.items.filter(row => row.email === email);
    assert.equal(matching.length, 1);
    owner = matching[0];
    assert.equal(owner.role, 'admin');
    o.owner = { id: owner.id, email: owner.email, role: owner.role };
  });

  if (provisioned) await goal('owner-completes-conversation-after-provider-switch-and-correction',
    'An owner gets a real completion from A, saves B, observes B refuse A credentials, then corrects B credentials and gets a B completion without another A call.', async o => {
    // The released init profile carries a system key. Issue the documented user-owned key for Cockpit.
    const personal = (await api('/v1/identity/api-keys', { key: profile.api_key, status: 201, method: 'POST',
      body: { owner_kind: 'user', owner_id: owner.id, name: 'First-run owner browser' } })).plaintext_key;
    const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
    browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium' });
    report.chromium = browser.version();
    page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
    await page.goto(env.QA_BASE);
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name=api_key]');
    await field.fill(personal);
    await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/),
      field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
    o.session = await page.evaluate(async () => {
      const res = await fetch('/v1/cockpit/bootstrap');
      const json = await res.json();
      return { http: res.status, tenant_id: json.tenant?.id, workspace: json.tenant?.display_name,
        principal_id: json.principal?.id };
    });
    assert.equal(o.session.http, 200);
    assert.equal(o.session.tenant_id, profile.active_tenant_id);
    assert.equal(o.session.workspace, tenantName);
    assert.equal(o.session.principal_id, owner.id);
    const skip = page.getByTestId('setup-skip');
    if (await skip.waitFor({ timeout: 2300 }).then(() => true, () => false)) await skip.click();
    o.writes = [];
    async function set(path, value, tenant) {
      const result = await api('/v1/settings/' + path + (tenant ? '?tenant=' + tenant : ''), {
        key: personal, method: 'PUT', body: { value },
      });
      o.writes.push({ path, view: tenant ? 'workspace' : 'engine', requires_restart: result.requiresRestart,
        ...(path === 'llm.provider' ? { returned_provider: result.value } : {}) });
    }
    async function waitForSettingsActivation() {
      const { active_revision: revision } = await api('/v1/settings', { key: personal });
      assert.ok(Number.isInteger(revision));
      await until(async () => readFileSync('engine.log', 'utf8').split('\n').some(line => {
        try {
          const row = JSON.parse(line);
          return row.module === 'runtime_config' && row.action === 'revision.applied' && row.revision === revision;
        } catch { return false; }
      }), Boolean);
      return revision;
    }
    async function getEndpoint() {
      const res = await api('/v1/settings/llm.providers.openai.base_url', { key: personal });
      return res.value === env.QA_FIRST_PROVIDER_A ? 'A' : res.value === env.QA_FIRST_PROVIDER_B ? 'B' : 'other';
    }
    async function complete(fixture) {
      await page.goto(env.QA_BASE + '/cockpit/chat');
      await page.getByTestId('chat-composer-input').fill(prompt);
      await page.getByTestId('chat-composer-submit').click();
      await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/, { timeout: 22000 });
      const conversation = new URL(page.url()).pathname.split('/').at(-1);
      const messages = async () => (await api('/v1/conversations/' + conversation, { key: personal })).messages
        .filter(m => m.role === 'user' || m.role === 'assistant').map(row => ({ role: row.role,
          text: row.parts.filter(part => part.type === 'text').map(part => part.text).join('') }));
      const persisted = await until(messages, rows => rows.some(row => row.role === 'assistant' && row.text === reply(fixture)));
      assert.ok(persisted.some(row => row.role === 'user' && row.text === prompt));
      await page.getByText(reply(fixture), { exact: true }).first().waitFor();
      await capture('owner-chat-' + fixture);
      return { conversation, persisted, visible_completion: reply(fixture) };
    }
    const tenant = profile.active_tenant_id;
    await set('llm.providers.openai.base_url', env.QA_FIRST_PROVIDER_A);
    await set('llm.providers.openai.api_key', env.QA_PROBE_REFUSE);
    await set('llm.providers.openai.model', model);
    await set('llm.provider', 'openai');
    await set('llm.model', model, tenant);
    await set('llm.provider', 'openai', tenant);
    await set('llm.api_key', env.QA_PROBE_REFUSE, tenant);
    o.revision_a = await waitForSettingsActivation();
    o.endpoint_a = await getEndpoint();
    assert.equal(o.endpoint_a, 'A');
    o.settings_engine_a = await settings(null, personal);
    o.settings_a = await settings(tenant, personal);
    assert.deepEqual(o.settings_a, { provider: 'openai', model });
    o.chat_a = await complete('a');
    o.a_before = journal('a');
    assert.ok(o.a_before.some(row => row.purpose === 'owner-chat' && row.streaming && row.status === 200 && row.completion === reply('a')));
    await set('llm.providers.openai.base_url', env.QA_FIRST_PROVIDER_B);
    o.revision_b = await waitForSettingsActivation();
    o.endpoint_b = await getEndpoint();
    assert.equal(o.endpoint_b, 'B');
    await page.goto(env.QA_BASE + '/cockpit/chat');
    await page.getByTestId('chat-composer-input').fill(prompt);
    await page.getByTestId('chat-composer-submit').click();
    o.b_refusal = await until(async () => journal('b'), rows => rows.some(row => row.purpose === 'owner-chat' && row.streaming && row.status === 401));
    const notice = page.getByTestId('chat-error');
    await notice.waitFor({ timeout: 22000 });
    o.refusal_in_cockpit = sanitize(await notice.innerText());
    await capture('owner-chat-refused');
    await set('llm.providers.openai.api_key', env.QA_PROBE_ACCEPT);
    await set('llm.api_key', env.QA_PROBE_ACCEPT, tenant);
    o.revision_b_corrected = await waitForSettingsActivation();
    o.chat_b = await complete('b');
    o.a_after = journal('a');
    o.b_after = journal('b');
    assert.deepEqual(o.a_after, o.a_before);
    assert.ok(o.b_after.some(row => row.purpose === 'owner-chat' && row.streaming && row.status === 200 && row.completion === reply('b')));
    o.final = { endpoint: await getEndpoint(), ...(await settings(tenant, personal)) };
    assert.deepEqual(o.final, { endpoint: 'B', provider: 'openai', model });

  });
} catch (error) {
  report.setup_error = sanitize(error.message);
  process.exitCode = 1;
} finally {
  if (page && process.exitCode) await capture('cockpit-diagnostic').catch(() => {});
  await browser?.close();
  save();
}
