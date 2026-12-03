import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Candidate QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP, env.QA_FIXTURE_KEY];
let browser, owner;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
const candidates = '/v1/skill-candidates';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, predicate, tries = 70) {
  for (let i = 0; i < tries; i++) {
    const value = await read();
    if (predicate(value)) return value;
    await pause(350);
  }
  throw new Error('Expected product state did not appear');
}
async function shot(page, name) {
  await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key]')] });
}
try {
  assert.equal((await api('/health', 200)).version, PIN.version);
  const boot = await api('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'curator@example.test', tenant_name: oldName,
    llm_provider: 'mock', llm_api_key: 'mock',
  } });
  secrets.push(boot.api_key);
  const key = await keyFor(boot.user_id, boot.api_key);
  const tenant = '?tenant=' + boot.tenant_id;
  const set = (path, value, suffix = '') => api('/v1/settings/' + path + suffix, 200,
    { method: 'PUT', key, body: { value } });
  stage = 'configure fixture and see no candidates before authoring';
  await set('egress.mode', 'permissive');
  await set('llm.providers.openai.base_url', env.QA_FIXTURE_ORIGIN + '/v1');
  await set('llm.providers.openai.api_key', env.QA_FIXTURE_KEY);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', tenant);
  await set('llm.provider', 'openai', tenant);
  await set('llm.api_key', env.QA_FIXTURE_KEY, tenant);
  const revision = (await api('/v1/settings', 200, { key })).active_revision;
  await until(async () => readFileSync('engine.log', 'utf8').split('\n').some(line => {
    try { const row = JSON.parse(line); return row.action === 'revision.applied' && row.revision === revision; }
    catch { return false; }
  }), Boolean);
  results.before = (await api(candidates + '?status=proposed', 200, { key })).total;
  assert.equal(results.before, 0);
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  results.chromium = browser.version();
  owner = await signIn(key, boot.user_id);
  results.generated = [];
  for (const name of ['cedar', 'birch']) {
    stage = 'generate via MCP connector authoring for ' + name;
    await owner.goto(base + '/cockpit/chat');
    if (name === 'birch') await owner.getByTestId('conversation-new').click();
    await owner.getByTestId('chat-composer-input').fill('QA-CANDIDATE-' + name.toUpperCase() +
      ' Please set up and test my synthetic warehouse inventory MCP connector at ' +
      env.QA_FIXTURE_ORIGIN + '/mcp-' + name + '. It uses no authentication.');
    await owner.getByTestId('chat-composer-submit').click();
    await owner.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
    const conversation = new URL(owner.url()).pathname.split('/').at(-1);
    const entry = { conversation, name };
    results.generated.push(entry);
    let row;
    try {
      row = await until(async () => (await api(candidates + '?status=proposed', 200, { key })).items
        .find(item => item.title.toLowerCase().includes(name)), Boolean);
    } finally {
      const detail = await api('/v1/conversations/' + conversation, 200, { key });
      entry.tools = detail.tool_calls?.map(tool => ({ tool: tool.tool, outcome: tool.outcome,
        code: tool.output?.error_code, detail: tool.output?.data?.error_code }));
    }
    entry.candidate = row;
    assert.equal(row.pattern_kind, 'connector_capability');
    assert.equal(row.scope, 'connector');
    assert.ok(row.connector_id);
    entry.evidence = await api(candidates + '/' + row.id + '/evidence', 200, { key });
    assert.match(JSON.stringify(entry.evidence), /connector_probe_manifest/);
    const journal = readFileSync(output + '/fixture.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(journal.some(event => event.path === '/mcp-' + name && event.method === 'tools/list'));
  }

  stage = 'accept cedar and discard birch through Skill candidates';
  await owner.getByTestId('nav-skills').click();
  await owner.getByTestId('kn-skills-openSuggestions').click();
  results.decisions = [];
  for (const [entry, action, verb] of [[results.generated[0], 'approve', 'Accept'], [results.generated[1], 'reject', 'Discard']]) {
    const candidate = entry.candidate;
    await owner.getByTestId('kn-skills-candidate').filter({ hasText: candidate.title }).click();
    const dialog = owner.getByRole('dialog');
    await dialog.getByText(candidate.title, { exact: true }).first().waitFor();
    await shot(owner, entry.name + '-review');
    const decision = owner.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === candidates + '/' + candidate.id + '/' + action);
    await dialog.getByRole('button', { name: verb, exact: true }).click();
    if (action === 'reject') {
      await owner.getByTestId('skill-proposal-reject-confirm')
        .getByRole('button', { name: 'Discard', exact: true }).click();
    }
    const response = await decision;
    assert.equal(response.status(), 200);
    const data = await response.json();
    results.decisions.push({ candidate: candidate.id, action, http: response.status(), data });
  }
  stage = 'fresh session independent decision and skill readback';
  const marker = results.decisions[0].data.skill_id ?? results.decisions[0].data.skill?.id;
  assert.ok(marker);
  const skill = await api('/v1/skills/' + marker, 200, { key });
  const accepted = await api(candidates + '/' + results.generated[0].candidate.id, 200, { key });
  const rejected = await api(candidates + '/' + results.generated[1].candidate.id, 200, { key });
  const inventory = await api('/v1/skills', 200, { key });
  results.after = { skill, accepted: accepted.status, rejected: rejected.status,
    discardedSkillCount: (inventory.items ?? inventory).filter(item => item.title === results.generated[1].candidate.title).length };
  assert.equal(skill.status, 'active');
  assert.equal(skill.title, results.generated[0].candidate.title);
  assert.equal(accepted.status, 'approved');
  assert.equal(rejected.status, 'rejected');
  assert.equal(results.after.discardedSkillCount, 0);
  const fresh = await signIn(key, boot.user_id);
  await fresh.getByTestId('nav-skills').click();
  await fresh.getByText(skill.title, { exact: true }).first().waitFor();
  await shot(fresh, 'fresh-active-skill');
  results.freshDecisions = await fresh.evaluate(async ({ path, rejectedId }) => {
    const [openResponse, rejectedResponse] = await Promise.all([
      fetch(path + '?status=proposed', { cache: 'no-store' }),
      fetch(path + '/' + rejectedId, { cache: 'no-store' }),
    ]);
    const open = await openResponse.json();
    const rejected = await rejectedResponse.json();
    return { openHttp: openResponse.status, openCount: open.total,
      discardedHttp: rejectedResponse.status, discardedStatus: rejected.status };
  }, { path: candidates, rejectedId: results.generated[1].candidate.id });
  assert.deepEqual(results.freshDecisions,
    { openHttp: 200, openCount: 0, discardedHttp: 200, discardedStatus: 'rejected' });
  results.status = 'passed';
} catch (error) {
  let cleaned = String(error.message);
  for (const value of secrets) if (value) cleaned = cleaned.replaceAll(value, '[redacted]');
  Object.assign(results, { status: 'needs_triage', stage, error: cleaned.slice(0, 1500) });
  if (owner) await shot(owner, 'triage').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(output + '/observations.json', JSON.stringify(results, null, 2) + '\n');
}
