// QA-14475: runs the selected cockpit journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls and executions, one attempt per journey) for verify.py.
// Every effect is read back through a channel other than the one that caused it: Cockpit, HTTP, MCP,
// the signed CLI and an independent synthetic HTTP provider.
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { ids, expected, judgeBriefing, judgeFeedback, judgeHealth } from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS, runtime = env.QA_RUNTIME;
const started = new Date().toISOString(), http = [], executions = [], attempts = [], secrets = [], browserCalls = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1));
const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function api(path, { key, method = 'GET', body, expect } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  http.push({ method, path: path.split('?')[0], status: res.status });
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0] + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data };
}

let browser;
const rateLimitedSignIns = [];
async function cockpit(key, label) {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : {}), args: ['--no-proxy-server'] });
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base && url.pathname.startsWith('/v1/')) browserCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(base);
    // Three fresh browser sessions from one address within a minute can meet the Engine's request limit
    // ("Wait 60 seconds, then try again"). Follow that instruction once, as a person would.
    const limited = page.getByText('Requests may be temporarily limited', { exact: false });
    const signIn = page.getByTestId('auth-provider-api-key');
    await Promise.race([signIn.waitFor(), limited.waitFor()]).catch(() => {});
    if (await limited.isVisible().catch(() => false)) {
      rateLimitedSignIns.push(label);
      await delay(65000);
      await page.goto(base);
    }
    await signIn.click();
    const field = page.locator('input[name=api_key]');
    await field.fill(key);
    await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  } catch (error) {
    await page.screenshot({ path: out + '/cockpit-sign-in-' + label + '.png' }).catch(() => {});
    const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    throw new Error('Cockpit sign-in at ' + new URL(page.url()).pathname + ' failed: ' + String(error.message).split('\n')[0] + ' Page: ' + text);
  }
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  const boot = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    return { status: response.status, csrf: (await response.json()).csrf_token };
  });
  fail(boot.status === 200 && boot.csrf, 'Cockpit session bootstrap HTTP ' + boot.status);
  return { page, csrf: boot.csrf };
}
const browserRead = (page, path) => page.evaluate(async path => {
  const response = await fetch(path);
  const type = response.headers.get('content-type') ?? '';
  return { status: response.status, data: type.includes('json') ? await response.json() : Array.from(new Uint8Array(await response.arrayBuffer())) };
}, path);

let owner;
async function issueKey(name, scopes) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: owner.user_id, name, ...(scopes ? { scopes } : {}),
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}

// ---- Journey 1: agent briefing in two repositories ------------------------------------------------
class Mcp {
  constructor(key) { this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const res = await fetch(base + '/mcp', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { authorization: 'Bearer ' + this.key, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        ...(this.session ? { 'mcp-session-id': this.session } : {}), ...(this.protocol ? { 'mcp-protocol-version': this.protocol } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    this.session ||= res.headers.get('mcp-session-id');
    http.push({ method: 'POST', path: '/mcp', status: res.status });
    fail(res.status === (notification ? 202 : 200), 'MCP ' + method + ' HTTP ' + res.status);
    if (notification) return;
    const text = await res.text();
    const envelope = (res.headers.get('content-type') ?? '').includes('text/event-stream')
      ? text.split(/\r?\n\r?\n/).map(chunk => chunk.split(/\r?\n/).filter(row => row.startsWith('data:')).map(row => row.slice(5).trim()).join('\n'))
        .filter(Boolean).map(data => JSON.parse(data)).find(row => row.id === id)
      : JSON.parse(text);
    fail(envelope && !envelope.error, 'MCP ' + method + ' error ' + JSON.stringify(envelope?.error));
    return envelope.result;
  }
  async initialize() {
    const initial = await this.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'subkit-qa14475', version: '1.0.0' } });
    this.protocol = initial.protocolVersion;
    await this.rpc('notifications/initialized', undefined, true);
  }
  async call(name, args) {
    const result = await this.rpc('tools/call', { name, arguments: args });
    fail(!result.isError, name + ' failed: ' + JSON.stringify(result.content));
    return result.structuredContent ?? JSON.parse(result.content.find(item => item.type === 'text').text);
  }
}

async function briefingJourney() {
  const cli = env.QA_CLI;
  fail(cli, 'QA_CLI (the signed release CLI) is not set');
  const home = runtime + '/qa14475-home';
  const cliEnv = { PATH: env.PATH, HOME: home, XDG_CONFIG_HOME: home + '/.config', CODEX_HOME: home + '/.codex', NO_COLOR: '1', NO_UPDATE_CHECK: '1' };
  const repos = { inventory: runtime + '/inventory-project', research: runtime + '/research-project' };
  const run = (repo, args, json = true) => {
    try {
      const text = execFileSync(cli, args, { cwd: repo, env: cliEnv, timeout: 30000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return json ? JSON.parse(text) : text;
    } catch (error) {
      throw new Error('CLI ' + args.slice(0, 2).join(' ') + ' exited ' + (error.status ?? error.code) + ': ' + String(error.stderr ?? '').split('\n')[0]);
    }
  };
  const briefing = repo => {
    const data = run(repo, ['agent', 'briefing', '--json']);
    return { domains: data.domains, knowledge_sources: (data.knowledge_sources ?? []).map(row => typeof row === 'string' ? row : row.slug ?? row.id) };
  };
  mkdirSync(home, { recursive: true });
  for (const repo of Object.values(repos)) {
    mkdirSync(repo);
    execFileSync('git', ['init', '-q'], { cwd: repo, env: cliEnv });
  }
  const agent = await issueKey('QA14475 project profile and MCP');
  const curator = await issueKey('QA14475 human confirmation');
  run(repos.inventory, ['login', '--engine-url', base, '--profile', 'qa14475-project', '--api-key', agent], false);
  run(repos.inventory, ['agent', 'init', '--domains', 'inventory'], false);
  run(repos.research, ['agent', 'init', '--domains', 'research'], false);
  const mcp = new Mcp(agent);
  await mcp.initialize();
  const marker = 'titaniumquartz', title = 'Titanium checklist';
  const note = 'Always verify ' + marker + ' before packaging.';
  const captured = (await api('/v1/intake/items', { key: owner.api_key, method: 'POST', expect: 201, body: {
    client_request_id: randomUUID(), category: 'inventory', title, source_url: 'https://example.test/qa14475-titanium',
    captured_at: new Date().toISOString(), body: note,
  } })).data;
  // The intake handover: a proposal prepared through the Intake API, waiting for a human.
  const proposal = (await api('/v1/intake/proposals', { key: agent, method: 'POST', expect: 201, body: {
    item_ids: [captured.id], title, body: note, target: { name: title, category: 'inventory', tags: ['domain:inventory'] },
  } })).data;
  const draft = { inventory: briefing(repos.inventory), research: briefing(repos.research), search: await mcp.call('search_knowledge', { query: marker }) };
  const { page } = await cockpit(curator, 'curator');
  await page.goto(base + '/cockpit/intake/' + captured.id + '?tab=review&proposal=' + proposal.id);
  await page.getByTestId('intake-proposal-' + proposal.id + '-confirm').click();
  const [confirmation] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/intake/proposals/' + proposal.id + '/confirm'),
    page.getByTestId('intake-proposal-' + proposal.id + '-confirm-dialog-confirm').click(),
  ]);
  fail(confirmation.status() === 200, 'Cockpit confirmation HTTP ' + confirmation.status());
  await page.screenshot({ path: out + '/' + ids[0] + '.png' });
  const final = (await api('/v1/intake/proposals/' + proposal.id, { key: agent, expect: 200 })).data;
  const source = final.confirmed_target_id
    ? (await api('/v1/knowledge-sources/' + final.confirmed_target_id, { key: agent, expect: 200 })).data : null;
  const slug = source?.slug ?? 'titanium-checklist';
  const confirmed = { status: final.status, inventory: briefing(repos.inventory), research: briefing(repos.research), search: await mcp.call('search_knowledge', { query: marker }) };
  run(repos.inventory, ['agent', 'init', '--domains', 'inventory,supply'], false);
  const extended = { inventory: briefing(repos.inventory), research: briefing(repos.research) };
  const observation = { title, slug, sourceId: source?.id, draft, confirmed, extended };
  save(ids[0] + '.observation.json', observation);
  return judgeBriefing(observation);
}

// ---- Journey 2: anonymous feedback retry after a lost acceptance ----------------------------------
// A synthetic 1x1 PNG.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/2DRVfQAAAABJRU5ErkJggg==', 'base64');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function feedbackJourney() {
  const operatorKey = await issueKey('QA14475 support operator');
  const { page } = await cockpit(operatorKey, 'support');
  const inbox = async () => {
    const list = await browserRead(page, '/v1/intake/items?category=feedback');
    fail(list.status === 200, 'Inbox read HTTP ' + list.status);
    return list.data.items.map(item => item.id);
  };
  const stored = async id => {
    const item = (await api('/v1/intake/items/' + id, { key: operatorKey, expect: 200 })).data;
    const fileId = /, file ([0-9a-f-]+)$/m.exec(item.body ?? '')?.[1];
    const file = fileId ? await browserRead(page, '/v1/files/fid_' + fileId + '/content') : null;
    return { title: item.title, body: item.body, collected_by: item.collected_by, attachment: file?.status === 200 ? digest(Buffer.from(file.data)) : null };
  };
  const post = async body => {
    const { status, data } = await api('/v1/feedback/anonymous', { method: 'POST', body });
    return { http: status, id: data?.id, intake: data?.intake_item_id, replayed: data?.replayed, code: data?.code };
  };
  const marker = 'QA14475 sign-in froze ' + randomUUID().slice(0, 8);
  const payload = { kind: 'bug', client_request_id: randomUUID(), message: marker + '\nThe sign-in page stopped responding.',
    contact_email: 'qa14475-reporter@example.test', attachments: [{ filename: 'qa14475-sign-in.png', content_base64: png.toString('base64') }] };
  // The client discards this acceptance: the journey never uses its answer, only records what the Engine sent.
  const first = await post(payload);
  const afterFirst = await inbox();
  const beforeRetry = first.intake ? await stored(first.intake) : null;
  const retry = await post(payload);
  const afterRetry = await inbox();
  const afterRetryItem = first.intake ? await stored(first.intake) : null;
  const distinct = await post({ kind: 'bug', client_request_id: randomUUID(), message: marker + ' follow-up\nThe next sign-in loaded normally.', contact_email: 'qa14475-reporter@example.test' });
  const final = await inbox();
  if (first.intake) {
    await page.goto(base + '/cockpit/intake/' + first.intake);
    await page.getByText(marker, { exact: false }).first().waitFor().catch(() => {});
    await page.screenshot({ path: out + '/' + ids[1] + '.png' });
  }
  const observation = { first, retry, distinct, inbox: { afterFirst, afterRetry, final }, stored: { beforeRetry, afterRetry: afterRetryItem },
    attachmentSent: digest(png) };
  save(ids[1] + '.observation.json', observation);
  const row = judgeFeedback(observation);
  if (row.status === 'passed' && beforeRetry?.attachment !== digest(png))
    return { ...row, status: 'failed', actual: 'the stored report does not keep the sent PNG bytes' };
  return row;
}

// ---- Journey 3: product health turns false when the authority is consumed -------------------------
async function healthJourney() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'qa', alg: 'ES256', use: 'sig' };
  let issuer, invocations = 0;
  const fixture = createServer((req, res) => {
    const send = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url === '/issuer/jwks') return send({ keys: [jwk] });
    if (req.url === '/issuer/.well-known/openid-configuration') return send({ issuer, jwks_uri: issuer + '/jwks' });
    if (req.url === '/meter') { invocations++; return send({ answer: 'synthetic-health-output', units: 1 }); }
    if (req.url === '/status') return send({ ok: true });
    send({ code: 'fixture_route_not_found' }, 404);
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  try {
    const provider = 'http://127.0.0.1:' + fixture.address().port;
    issuer = provider + '/issuer';
    const encode = body => Buffer.from(JSON.stringify(body)).toString('base64url');
    const mint = () => {
      const iat = Math.floor(Date.now() / 1000);
      const input = encode({ alg: 'ES256', kid: 'qa' }) + '.' + encode({ iss: issuer, aud: 'qa14475-health', sub: randomUUID(), iat, exp: iat + 1800, tier: 'member' });
      return input + '.' + sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    };
    const callers = { A: mint(), B: mint() };
    secrets.push(callers.A, callers.B);
    const operatorKey = await issueKey('QA14475 product operator');
    // The operator signs in to the Cockpit before the product's bearer provider is configured.
    const { page, csrf } = await cockpit(operatorKey, 'product');
    const setting = async (path, value) => (await api('/v1/settings/' + path, { key: operatorKey, method: value === undefined ? 'GET' : 'PUT',
      body: value === undefined ? undefined : { value }, expect: 200 })).data.value;
    await setting('egress.mode', 'permissive');
    await setting('auth.providers', [...(await setting('auth.providers')), {
      protocol: 'oidc_bearer', id: 'qa14475-bearer', label: 'Synthetic health app', issuer_url: issuer, jwks_uri: issuer + '/jwks',
      audience: 'qa14475-health', algorithms: ['ES256'], required_claims: [{ path: 'tier', equals: 'member' }],
      product_id: 'qa14475-health', tenant_slug: owner.tenant_slug ?? workspace.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), reject_anonymous: true,
    }]);
    const workflow = randomUUID();
    await setting('products', { ...(await setting('products')), 'qa14475-health': { assistant_workflow_id: workflow, execution_environment: 'dev', budget_bucket: 'qa14475' } });
    const connector = (await api('/v1/connectors', { key: operatorKey, method: 'POST', expect: 201, body: {
      slug: 'qa14475-meter', name: 'Synthetic health provider', driver: 'http', base_url: provider, environment: 'dev', auth_type: 'none',
      config: { probe_endpoint: { method: 'GET', path: '/status', expected_status: [200, 200] } },
    } })).data;
    const created = (await api('/v1/workflows', { key: operatorKey, method: 'POST', expect: 201, body: {
      id: workflow, name: 'Synthetic product health', slug: 'qa14475-product-health', product_id: 'qa14475-health', required_caller_kind: 'user', execution_privacy: 'sensitive',
      // The product's caller budget; generous, so only the execution authority limits the runs.
      execution_guards: { caller_daily_limit: { bucket: 'qa14475', limit: 5, tz: 'Etc/UTC', unit: 'unit', billable_steps: ['meter'], max_metered: 2, commit_when: 'true' },
        input_bytes: { unit: 40 } },
      input_schema: { type: 'object', required: ['unit'], properties: { unit: { type: 'string' } } },
      steps: [
        { id: 'meter', kind: 'request', method: 'GET', connector_id: connector.id, path: '/meter' },
        { id: 'result', kind: 'transform', language: 'javascript', expression: "return { answer: 'synthetic-health-output' };" },
      ],
    } })).data;
    // The approval is a human act: it goes through the Cockpit session with its CSRF token.
    const approve = async () => {
      const preview = (await api('/v1/workflows/' + workflow + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { key: operatorKey, expect: 200 })).data;
      const approval = await page.evaluate(async ({ path, csrf, body }) => {
        const response = await fetch(path, { method: 'POST', headers: { 'x-subkit-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify(body) });
        return { status: response.status, code: (await response.json().catch(() => ({}))).code };
      }, { path: '/v1/workflows/' + workflow + '/execution-authorities', csrf, body: {
        workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
        valid_from: preview.suggested_bounds.valid_from, valid_until: new Date(Date.now() + 1800000).toISOString(), max_runs: 1, start_run: false,
      } });
      fail(approval.status === 201, 'Cockpit approval HTTP ' + approval.status + ' ' + (approval.code ?? ''));
    };
    const health = async who => {
      const { status, data } = await api('/v1/health', { key: callers[who] });
      return { status, ok: data?.ok };
    };
    const runOnce = async (who, unit) => {
      const { status, data } = await api('/v1/executions', { key: callers[who], method: 'POST', body: { workflow_id: workflow, async: true, idempotency_key: unit, input: { unit } } });
      const id = data?.execution_id ?? data?.id;
      if (![200, 201, 202].includes(status) || !id) return { admission: status, code: data?.code, completed: false };
      executions.push(id);
      for (let i = 0; i < 60; i++) {
        const run = (await api('/v1/executions/' + id, { key: callers[who], expect: 200 })).data;
        if (['succeeded', 'success', 'completed'].includes(run.status)) {
          const result = (await api('/v1/executions/' + id + '/result', { key: callers[who], expect: 200 })).data;
          return { admission: status, id, completed: JSON.stringify(result).includes('synthetic-health-output') };
        }
        if (['failed', 'aborted', 'timed_out', 'cancelled'].includes(run.status)) return { admission: status, id, completed: false, ended: run.status };
        await delay(500);
      }
      return { admission: status, id, completed: false, ended: 'did not settle in 30 s' };
    };
    // The product setting reaches the product routes shortly after the PUT; until then GET /v1/health
    // answers 404 (principal without a product). Wait for the configuration, not for a health value.
    const configured = Date.now();
    let before = await health('A');
    while (before.status === 404 && Date.now() - configured < 20000) {
      await delay(500);
      before = await health('A');
    }
    const observation = { before, productConfiguredAfterMs: Date.now() - configured };
    await approve();
    observation.armed = await health('A');
    observation.first = await runOnce('A', 'first-approved-run');
    observation.depleted = await health('A');
    observation.independent = await health('B');
    observation.provider = { atDepletion: invocations };
    await approve();
    observation.reopened = await health('B');
    observation.second = await runOnce('B', 'run-after-new-approval');
    observation.final = await health('B');
    observation.provider.total = invocations;
    await page.screenshot({ path: out + '/' + ids[2] + '.png' });
    save(ids[2] + '.observation.json', observation);
    return judgeHealth(observation);
  } finally {
    fixture.closeAllConnections();
    fixture.close();
  }
}

const journeys = [briefingJourney, feedbackJourney, healthJourney];
// The product callers belong to this workspace: the bearer provider names its slug.
const workspace = 'Synthetic QA14475 cockpit workspace';
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14475-owner@example.test', tenant_name: workspace, llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    let row;
    try { row = await journeys[index](); }
    catch (error) { row = { status: 'failed', expected: expected[index], actual: String(error.message).split('\n')[0] }; }
    attempts.push({ id, ...row, evidence: [id + '.observation.json', id + '.png'] });
  }
} catch (error) {
  for (const [index, id] of ids.entries())
    if (selected.includes(id) && !attempts.some(row => row.id === id))
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: 'Setup did not complete: ' + String(error.message).split('\n')[0] });
} finally {
  await browser?.close();
}
const status = attempts.some(row => row.status === 'failed') ? 'failed' : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
save('browser-calls.json', { calls: browserCalls, rateLimitedSignIns });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions, attempts, verdict_before_log_check: status });
