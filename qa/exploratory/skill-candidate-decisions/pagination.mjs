import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Candidate QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP, env.QA_FIXTURE_KEY];
let browser, owner;
let stage = 'bootstrap';
const goal = 'mcp-curator-reconstructs-complete-skill-candidate-queue';
const contract = 'apps/engine/src/knowledge/seeds/mcp-tool-catalog.md:312-317';
results.expected = 'Five proposed candidates, ordered newest first, occupy pages of 2, 2, 1, then 0. Every page reports total 5. HTTP, CLI review and Cockpit show the same candidates.';
results.contract = contract;
results.wire = [];
const report = results;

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
class Client {
  constructor(persona, key) { this.persona = persona; this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const started = Date.now();
    const trace = randomUUID();
    const response = await fetch(base + '/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-Trace-Id': trace,
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
        ...(this.protocol ? { 'MCP-Protocol-Version': this.protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(25000),
    });
    this.session ||= response.headers.get('mcp-session-id');
    const log = { started, received: Date.now(), trace, persona: this.persona, method, http: response.status, id, tool: params?.name, arguments: params?.arguments };
    report.wire.push(log);
    assert.equal(response.status, notification ? 202 : 200);
    if (notification) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop();
          for (const message of messages) {
            const rows = message.split(/\r?\n/).filter(row => row.startsWith('data:'));
            if (!rows.length) continue;
            const candidate = JSON.parse(rows.map(row => row.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await response.json();
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    if (method === 'tools/call') log.response = envelope.result;
    return envelope.result;
  }
  async initialize() {
    if (!this.protocol) {
      const initial = await this.rpc('initialize', {
        protocolVersion: '2025-03-26', capabilities: {},
        clientInfo: {name:'subkit-qa-candidate-pages',version:'1.0.0'},
      });
      this.protocol=initial.protocolVersion;
      await this.rpc('notifications/initialized', undefined, true);
    }
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    report.protocol=this.protocol;

  }
  async call(name, args) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', {name, arguments: args});
    const text = result.content.find(item => item.type === 'text')?.text;
    let data = result.structuredContent;
    if (!data) {
      try { data = JSON.parse(text); } catch { data = {text}; }
    }
    return {isError: result.isError ?? false, data};
  }
  async close() {
    if (!this.session) return;
    const response=await fetch(base+'/mcp',{method:'DELETE',headers:{Authorization:'Bearer '+this.key,
      'Mcp-Session-Id':this.session,'MCP-Protocol-Version':this.protocol},signal:AbortSignal.timeout(5000)});
    report.wire.push({persona:this.persona,method:'DELETE',http:response.status});
  }
}

let mcp;
try {
  assert.equal((await api('/health', 200)).version, subjectEngineVersion(env));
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
  await set('log.level', 'debug');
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
  for (const name of ['cedar','birch','maple','willow','pine']) {
    stage = 'generate via MCP connector authoring for ' + name;
    await owner.goto(base + '/cockpit/chat');
    if (name !== 'cedar') await owner.getByTestId('conversation-new').click();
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

  stage = 'independent queue readback';
  const verifier = await keyFor(boot.user_id, boot.api_key);
  const full = await api(candidates + '?status=proposed&limit=20', 200, {key: verifier});
  const ids = items => items.map(candidate => candidate.id);
  assert.equal(full.total, 5);
  assert.deepEqual(ids(full.items).toSorted(), ids(results.generated.map(entry => entry.candidate)).toSorted());

  const fresh = await signIn(verifier, boot.user_id);
  await fresh.getByTestId('nav-skills').click();
  await fresh.getByTestId('kn-skills-openSuggestions').click();
  for (const item of full.items) {
    await fresh.getByRole('checkbox', {name: item.title, exact: true}).waitFor();
  }
  await shot(fresh, 'cockpit-proposed-candidates');
  results.readback = {http: full.items.map(({id, title, status}) => ({id, title, status})),
    cockpit: full.items.map(item => item.title)};
  const cli = spawnSync(env.QA_FIRST_CLI, ['review', '--limit', '20', '--json'], {
    env: {...env, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: verifier},
    encoding: 'utf8', timeout: 12000,
  });
  assert.equal(cli.status, 0, 'signed CLI review completed');
  results.readback.cli = JSON.parse(cli.stdout);
  assert.deepEqual(ids(results.readback.cli.skill_candidates), ids(full.items));

  stage = 'read MCP candidate inventory';
  const scopeResponse = await api('/v1/identity/api-keys', 201, {key, method: 'POST',
    body: {owner_kind: 'user', owner_id: boot.user_id, name: 'Candidate review MCP', scopes: ['*', 'mcp:authoring']}});
  secrets.push(scopeResponse.plaintext_key);
  mcp = new Client('curator', scopeResponse.plaintext_key);
  await mcp.initialize();
  assert.ok(mcp.tools.some(tool => tool.name === 'list_skill_candidates'));
  results.pages = [];
  for (const offset of [0, 2, 4, 5]) {
    const page = await mcp.call('list_skill_candidates', {status: 'proposed', limit: 2, offset});
    results.pages.push({offset, answer: page});
  }

  stage = 'verify engine receipts';
  const entries = readFileSync('engine.log', 'utf8').trim().split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const calls = results.wire.filter(entry => entry.method === 'tools/call');
  const engineReceipts = entries.filter(entry => entry.module === 'http' && entry.action === 'request.completed' &&
    (entry.path === '/mcp' || entry.path === candidates || /^\/v1\/conversations(?:\/[a-f0-9-]+)?$/.test(entry.path)));
  const evidence = engineReceipts.map(({ts, path, method, status, trace_id, execution_id}) =>
    ({ts, path, method, status, trace_id, execution_id}));
  writeFileSync(output + '/engine-receipts.jsonl', evidence.map(event => JSON.stringify(event)).join('\n') + '\n');
  const unmatched = evidence.filter(entry => entry.path === '/mcp' && entry.method === 'POST');
  for (const call of calls) {
    const index = unmatched.findIndex(entry => entry.status === call.http && call.trace && entry.trace_id === call.trace &&
      Number(new Date(entry.ts)) >= call.started && Number(new Date(entry.ts)) <= call.received);
    assert.notEqual(index, -1, 'engine logs a distinct receipt for the page request inside its call window');
    unmatched.splice(index, 1);
  }

  stage = 'compare MCP candidate pages';
  for (const {offset, answer} of results.pages) {
    assert.equal(answer.isError, false);
    assert.equal(answer.data.offset, offset);
    assert.equal(answer.data.limit, 2);
    assert.equal(answer.data.total, full.total, 'total is invariant over offsets');
    assert.deepEqual(ids(answer.data.candidates), ids(full.items.slice(offset, offset + 2)));
    assert.equal(answer.data.has_more, offset + 2 < full.total);
    assert.equal(answer.data.next_offset, offset + 2 < full.total ? offset + 2 : undefined);
  }
  results.status = 'passed';
} catch (error) {
  let cleaned = String(error.message);
  for (const value of secrets) if (value) cleaned = cleaned.replaceAll(value, '[redacted]');
  Object.assign(results, {status: stage === 'compare MCP candidate pages' ? 'failed' : 'blocked',
    stage, error: cleaned.slice(0, 1800)});
  process.exitCode = 1;
} finally {
  await mcp?.close().catch(error => {
    results.shutdown = {status: 'blocked', error: error.name};
    results.status = 'blocked';
    process.exitCode = 1;
  });
  await browser?.close();
  results.finished = new Date().toISOString();
  writeFileSync(output + '/result.json', JSON.stringify({goal, ...results}, null, 2) + '\n');
}
