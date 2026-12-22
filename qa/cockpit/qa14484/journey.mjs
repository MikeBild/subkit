// QA-14484: runs the selected cockpit journeys on one server-mode Engine from the release pin and writes
// attempt.json (claimed HTTP calls and executions, one attempt per journey) for the Engine-log check.
// Every effect is read back through a channel other than the one that caused it: the Cockpit, HTTP, the
// signed CLI, a synthetic order receiver and a read-only query of the caller budget ledger.
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { ids, expected, judgeInspection, judgeRestore, judgeDelegate } from './cases.mjs';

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
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data };
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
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
    // Several fresh browser sessions from one address within a minute can meet the Engine's request limit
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
  const skip = page.getByTestId('setup-skip').filter({ visible: true });
  if (await skip.first().waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.first().click();
    await skip.first().waitFor({ state: 'hidden' });
  }
  const boot = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    const data = await response.json();
    return { status: response.status, csrf: data.csrf_token, principal: data.principal?.id };
  });
  fail(boot.status === 200 && boot.csrf, 'Cockpit session bootstrap HTTP ' + boot.status);
  return { page, csrf: boot.csrf, principal: boot.principal };
}
const testId = (page, id) => page.getByTestId(id).filter({ visible: true }).first();

let owner;
async function issueKey(ownerId, name) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}

// ---- Journeys 1 and 2: two parallel app deployments ----------------------------------------------
// Production `cedar-dispatch` and preview `cedar-dispatch-preview`: separate OIDC audiences, callers,
// workflows, buckets and limits on one synthetic order receiver that records every unit it serves.
const apps = {
  A: { id: 'cedar-dispatch', workflow: randomUUID(), bucket: 'cedar-baseline', limit: 9 },
  B: { id: 'cedar-dispatch-preview', workflow: randomUUID(), bucket: 'cedar-preview', limit: 12 },
};
let deployment;
async function deployApps() {
  if (deployment) return deployment;
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'qa14484', alg: 'ES256', use: 'sig' };
  const receipts = [];
  let origin;
  const receiver = createServer((req, res) => {
    const send = (status, payload) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && url.pathname === '/status') return send(200, { ok: true });
    if (req.method === 'GET' && url.pathname.endsWith('/jwks')) return send(200, { keys: [jwk] });
    const match = /^\/orders\/(cedar-dispatch(?:-preview)?)\/(baseline|updated|preview)$/.exec(url.pathname);
    if (req.method === 'GET' && match) {
      const receipt = { app: match[1], policy: match[2], unit: url.searchParams.get('unit'), at: new Date().toISOString() };
      receipts.push(receipt);
      return send(200, receipt);
    }
    return send(404, { code: 'unknown_fixture_path' });
  });
  await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + receiver.address().port;
  const mint = app => {
    const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const iat = Math.floor(Date.now() / 1000);
    const input = b64({ alg: 'ES256', kid: 'qa14484' }) + '.' + b64({ iss: origin + '/' + app.id, aud: app.id, sub: randomUUID(), iat, exp: iat + 1800, tier: 'member' });
    const token = input + '.' + sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    secrets.push(token);
    return token;
  };
  const admin = await issueKey(owner.user_id, 'QA14484 app operator');
  step('deploy: operator sign-in');
  // The operator signs in to the Cockpit before any product bearer provider is configured.
  const { page, csrf } = await cockpit(admin, 'operator');
  const setting = async (name, value) => (await api('/v1/settings/' + name, { key: admin, method: value === undefined ? 'GET' : 'PUT',
    body: value === undefined ? undefined : { value }, expect: 200 })).data.value;
  const tenant = owner.tenant_slug ?? workspace.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const providerDefinition = app => ({ protocol: 'oidc_bearer', id: app.id, label: app.id, issuer_url: origin + '/' + app.id,
    jwks_uri: origin + '/' + app.id + '/jwks', audience: app.id, algorithms: ['ES256'], required_claims: [{ path: 'tier', equals: 'member' }],
    product_id: app.id, tenant_slug: tenant, reject_anonymous: true });
  const productDefinition = app => ({ assistant_workflow_id: app.workflow, execution_environment: 'dev', budget_bucket: app.bucket });
  async function waitSettings(providers, products) {
    const ids = list => list.map(row => row.id).sort();
    for (let attempt = 0; attempt < 45; attempt++) {
      const observedProviders = await setting('auth.providers');
      const observedProducts = await setting('products');
      if (same(ids(observedProviders), ids(providers)) && same(Object.keys(observedProducts).sort(), Object.keys(products).sort())) return { providers: observedProviders, products: observedProducts };
      await delay(500);
    }
    throw new Error('the runtime configuration did not converge to the exact app set');
  }
  /** Waits until the product configuration reaches the product routes: the caller's own GET /v1/budget stops or
   *  starts answering 401. Records how long it took; it never waits for a budget value. */
  async function waitCaller(app, configured) {
    const startedAt = Date.now();
    let status;
    do {
      status = (await api('/v1/budget', { key: app.token })).status;
      if ((status !== 401) === configured) break;
      await delay(500);
    } while (Date.now() - startedAt < 20000);
    return { status, afterMs: Date.now() - startedAt };
  }
  await setting('egress.mode', 'permissive');
  const priorProviders = await setting('auth.providers');
  const priorProducts = await setting('products');
  step('deploy: app settings');
  // The preview was deployed first; production joins it, so the removal can return to this state.
  const previewProviders = [...priorProviders, providerDefinition(apps.B)];
  const previewProducts = { ...priorProducts, [apps.B.id]: productDefinition(apps.B) };
  await setting('auth.providers', previewProviders);
  await setting('products', previewProducts);
  const installed = await waitSettings(previewProviders, previewProducts);
  const rolloutProviders = [...installed.providers, providerDefinition(apps.A)];
  const rolloutProducts = { ...installed.products, [apps.A.id]: productDefinition(apps.A) };
  await setting('auth.providers', rolloutProviders);
  await setting('products', rolloutProducts);
  await waitSettings(rolloutProviders, rolloutProducts);
  const connector = (await api('/v1/connectors', { key: admin, method: 'POST', expect: 201, body: {
    slug: 'cedar-orders', name: 'Synthetic order receiver', driver: 'http', base_url: origin, environment: 'dev', auth_type: 'none',
    config: { probe_endpoint: { method: 'GET', path: '/status', expected_status: [200, 200] } },
  } })).data;
  const definition = (app, policy) => ({
    name: app.id, slug: app.id, product_id: app.id, required_caller_kind: 'user', execution_privacy: 'sensitive',
    input_schema: { type: 'object', required: ['unit'], properties: { unit: { type: 'string' } } },
    execution_guards: { caller_daily_limit: { bucket: app.bucket, limit: app.limit, tz: 'Etc/UTC', unit: 'unit', billable_steps: ['order'], max_metered: 1, commit_when: 'true' },
      input_bytes: { unit: 40 } },
    steps: [
      { id: 'order', kind: 'request', method: 'GET', connector_id: connector.id, path: '/orders/' + app.id + '/' + policy, query: { unit: '${input.unit}' } },
      { id: 'result', kind: 'transform', language: 'javascript', expression: 'return {policy:' + JSON.stringify(policy) + '};' },
    ],
  });
  const workflowPath = app => '/v1/workflows/' + app.workflow;
  // An approval is a human act: it goes through the Cockpit session with its CSRF token.
  async function grant(app, version) {
    const preview = (await api(workflowPath(app) + '/versions/' + version + '/authority-preview?environment=dev', { key: admin, expect: 200 })).data;
    const approved = await page.evaluate(async ({ path, csrf, body }) => {
      const res = await fetch(path, { method: 'POST', headers: { 'x-subkit-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      return { status: res.status, id: data.id, code: data.code ?? null };
    }, { path: workflowPath(app) + '/execution-authorities', csrf, body: {
      workflow_version_id: version, execution_environment: 'dev', expected_manifest_digest: preview.digest,
      valid_from: preview.suggested_bounds.valid_from, valid_until: new Date(Date.now() + 1500000).toISOString(), max_runs: 15, start_run: false,
    } });
    fail(approved.status === 201 && approved.id, 'Cockpit approval HTTP ' + approved.status + ' ' + (approved.code ?? ''));
    return approved.id;
  }
  const launch = async (app, unit) => {
    const { status, data } = await api('/v1/executions', { key: app.token, method: 'POST', body: { workflow_id: app.workflow, async: true, idempotency_key: unit, input: { unit } } });
    return { http: status, code: data?.code ?? null, id: data?.execution_id ?? data?.id, receipt: receipts.some(row => row.unit === unit) };
  };
  async function run(app, unit) {
    const admission = await launch(app, unit);
    if (![200, 201, 202].includes(admission.http) || !admission.id) return { completed: false, http: admission.http, code: admission.code };
    executions.push(admission.id);
    for (let attempt = 0; attempt < 60; attempt++) {
      const row = (await api('/v1/executions/' + admission.id, { key: app.token, expect: 200 })).data;
      if (row.status === 'succeeded') {
        const result = (await api('/v1/executions/' + admission.id + '/result', { key: app.token, expect: 200 })).data;
        const served = receipts.filter(receipt => receipt.unit === unit);
        return { completed: true, id: admission.id, version: row.workflow_version_id, policy: /"policy":"(\w+)"/.exec(JSON.stringify(result))?.[1] ?? null,
          receiver: served.map(({ app, policy }) => app + '/' + policy) };
      }
      if (['failed', 'aborted', 'timed_out', 'cancelled'].includes(row.status)) return { completed: false, id: admission.id, ended: row.status };
      await delay(450);
    }
    return { completed: false, id: admission.id, ended: 'did not settle in 27 s' };
  }
  const cli = (...args) => {
    try {
      return execFileSync(env.QA_CLI, args, { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'], env: {
        PATH: env.PATH, HOME: runtime + '/qa14484-home', SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: admin, NO_COLOR: '1', NO_UPDATE_CHECK: '1' } });
    } catch (error) {
      throw new Error('CLI ' + args.slice(0, 2).join(' ') + ' exited ' + (error.status ?? error.code) + ': ' + String(error.stderr ?? '').split('\n')[0]);
    }
  };
  const ledger = () => {
    try {
      return JSON.parse(execFileSync('bun', [env.QA_JOURNEY_DIR + '/ledger.mjs', apps.A.id, apps.B.id],
        { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: env.PATH, QA_DATABASE_URL: env.QA_DATABASE_URL } }));
    } catch (error) {
      // The query's errors may echo the connection; keep only the database's own message.
      const message = /^(?:\s*(?:error|PostgresError):?\s*)(.+)$/im.exec(String(error.stderr ?? ''))?.[1] ?? 'exit ' + error.status;
      throw new Error('the read-only ledger query failed: ' + message.replaceAll(env.QA_DATABASE_URL ?? '\0', '[database]').slice(0, 200));
    }
  };
  fail(env.QA_CLI, 'QA_CLI (the signed release CLI) is not set');
  mkdirSync(runtime + '/qa14484-home', { recursive: true });
  const configuredAfterMs = {};
  for (const [app, policy] of [[apps.A, 'baseline'], [apps.B, 'preview']]) {
    app.token = mint(app);
    configuredAfterMs[app.id] = (await waitCaller(app, true)).afterMs;
    const created = (await api('/v1/workflows', { key: admin, method: 'POST', expect: 201, body: { id: app.workflow, ...definition(app, policy) } })).data;
    app.v1 = created.current_version_id;
    app.authority = await grant(app, app.v1);
  }
  step('deploy: initial runs');
  const initial = { A: await run(apps.A, 'cedar-initial'), B: await run(apps.B, 'preview-initial') };
  fail(initial.A.completed && initial.B.completed, 'the initial runs did not complete: ' + JSON.stringify(initial));
  deployment = { admin, page, receiver, receipts, origin, setting, waitSettings, waitCaller, definition, workflowPath, grant, launch, run, cli, ledger,
    installed, rollout: { providers: rolloutProviders, products: rolloutProducts }, initial, configuredAfterMs };
  return deployment;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const json = text => JSON.parse(text);
const ids0 = rows => (Array.isArray(rows) ? rows : rows?.items ?? rows?.users ?? []).map(row => row.id);

async function inspectionJourney() {
  const d = await deployApps();
  step('inspect: ledger');
  const ledger = d.ledger();
  const listed = (await api('/v1/apps', { key: d.admin, expect: 200 })).data;
  const cliList = json(d.cli('apps', 'list', '--json'));
  step('inspect: Cockpit apps table');
  // The Cockpit's own apps table (People, Apps) as the human sees it.
  await d.page.goto(base + '/cockpit/settings?area=people&section=apps');
  await testId(d.page, 'apps-section').waitFor();
  await d.page.getByTestId('apps-list-1-name').waitFor().catch(() => {});
  const cockpitRows = await d.page.locator('[data-testid^="apps-list-"][data-testid$="-name"]').evaluateAll(nodes => nodes.filter(node => node.checkVisibility()).map(node => {
    const row = node.closest('tr, [role=row]');
    const cells = row ? [...row.querySelectorAll('td, [role=cell]')].map(cell => cell.textContent.trim()) : [];
    return { id: node.textContent.trim(), users: cells[2] ?? null, readiness: cells[3] ?? null };
  }));
  await d.page.screenshot({ path: out + '/' + ids[0] + '.png' });
  step('inspect: CLI and HTTP read-back');
  const observation = { listedByCli: same(cliList, listed.items), apps: [], cockpitRows };
  for (const app of [apps.A, apps.B]) {
    const { app_users: showUsers, ...show } = json(d.cli('apps', 'show', app.id, '--json'));
    const users = ids0(json(d.cli('users', 'list', '--app', app.id, '--json')));
    const detail = (await api('/v1/apps/' + app.id, { key: d.admin })).data;
    const httpCallers = ids0((await api('/v1/identity/users?product_id=' + app.id, { key: d.admin, expect: 200 })).data);
    const budget = await api('/v1/budget', { key: app.token });
    observation.apps.push({
      fixture: { id: app.id, workflow: app.workflow, bucket: app.bucket, limit: app.limit, caller: httpCallers.length === 1 ? httpCallers[0] : null },
      httpCallers,
      cli: { show, showCallers: ids0(showUsers), users },
      http: detail?.id ? detail : null,
      budget: { http: budget.status, code: budget.data?.code, usedToday: budget.data?.usedToday, dailyLimit: budget.data?.dailyLimit },
      ledger: ledger.filter(row => row.product_id === app.id),
      cockpit: cockpitRows.find(row => row.id === app.id) ?? null,
    });
  }
  save(ids[0] + '.observation.json', observation);
  const row = judgeInspection(observation);
  if (row.status === 'passed' && !observation.listedByCli)
    return { ...row, status: 'failed', actual: 'the signed CLI app list differs from GET /v1/apps' };
  return row;
}

async function restoreJourney() {
  const d = await deployApps();
  const initialCallers = ids0(json(d.cli('users', 'list', '--app', apps.A.id, '--json')));
  step('restore: updated version');
  // A newer production policy, approved and used once: the deployment that is rolled back.
  const current = (await api(d.workflowPath(apps.A), { key: d.admin, method: 'PUT', expect: 200, body: d.definition(apps.A, 'updated') })).data.current_version_id;
  const authority = await d.grant(apps.A, current);
  const o = { versions: { original: apps.A.v1, current, preview: apps.B.v1 }, preview: {} };
  o.updated = await d.run(apps.A, 'cedar-updated');
  step('restore: Cockpit revocation');
  // The human revokes the current production approval in the workflow's Approvals section.
  const page = d.page;
  // The workflow page's own link to its Approvals section (#workflow-section-approvals) opens it.
  await page.goto(base + '/cockpit/workflows/' + apps.A.workflow + '#workflow-section-approvals');
  await testId(page, 'workflow-section-approvals').waitFor();
  const active = testId(page, 'authority-current');
  if (!(await active.waitFor({ timeout: 5000 }).then(() => true, () => false)))
    await page.getByTestId('workflow-section-approvals').getByRole('button', { name: 'Approvals', exact: true }).click();
  await active.waitFor();
  await testId(page, 'authority-current-revoke').click();
  const confirm = testId(page, 'authority-revoke-confirm');
  await confirm.waitFor();
  const [revoked] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === d.workflowPath(apps.A) + '/execution-authorities/' + authority + '/revoke'),
    confirm.click(),
  ]);
  o.revocation = { http: revoked.status() };
  await page.screenshot({ path: out + '/' + ids[1] + '-revoked.png' });
  const health = (await api('/v1/apps/' + apps.A.id, { key: d.admin, expect: 200 })).data;
  o.readinessAfterRevoke = { ready: health.ready, failing: (health.checks ?? []).filter(check => !check.ok).map(check => check.key) };
  o.afterRevoke = await d.launch(apps.A, 'cedar-after-revoke');
  o.preview.duringRevoke = await d.run(apps.B, 'preview-during-revoke');
  step('restore: configuration removal');
  // Remove only the production configuration: back to the preview-only settings.
  await d.setting('auth.providers', d.installed.providers);
  await d.setting('products', d.installed.products);
  await d.waitSettings(d.installed.providers, d.installed.products);
  o.removalAppliedAfterMs = (await d.waitCaller(apps.A, false)).afterMs;
  const removed = await api('/v1/budget', { key: apps.A.token });
  o.afterRemoval = { http: removed.status, code: removed.data?.code ?? null, receipt: false };
  o.preview.duringRemoval = await d.run(apps.B, 'preview-during-removal');
  step('restore: CLI history and restore');
  // Restore the original definition from the CLI history, then deploy the configuration again.
  const history = json(d.cli('workflows', 'history', apps.A.workflow, '--json'));
  const original = (Array.isArray(history) ? history : history.items ?? []).find(row => row.id === apps.A.v1 || row.version_id === apps.A.v1);
  fail(original, 'the CLI history does not list the original version');
  o.versions.restored = json(d.cli('workflows', 'restore', apps.A.workflow, String(original.version))).current_version_id;
  await d.setting('auth.providers', d.rollout.providers);
  await d.setting('products', d.rollout.products);
  await d.waitSettings(d.rollout.providers, d.rollout.products);
  o.redeployedAfterMs = (await d.waitCaller(apps.A, true)).afterMs;
  step('restore: renewed approval');
  o.beforeApproval = await d.launch(apps.A, 'cedar-restored-pending');
  await d.grant(apps.A, o.versions.restored);
  o.final = await d.run(apps.A, 'cedar-restored');
  o.preview.after = await d.run(apps.B, 'preview-after-restore');
  const finalCallers = ids0(json(d.cli('users', 'list', '--app', apps.A.id, '--json')));
  const ledger = d.ledger();
  o.final.caller = ledger.find(row => row.product_id === apps.A.id && row.unit_key === 'cedar-restored')?.principal_id ?? null;
  o.callers = { initial: initialCallers.length === 1 ? initialCallers[0] : null, final: finalCallers };
  o.readyAfterReapproval = (await api('/v1/apps/' + apps.A.id, { key: d.admin, expect: 200 })).data.ready;
  const successful = [...Object.values(d.initial), o.updated, o.preview.duringRevoke, o.preview.duringRemoval, o.final, o.preview.after].filter(run => run?.completed);
  o.counts = { executions: successful.length, receipts: d.receipts.length, ledger: ledger.filter(row => row.state === 'committed').length };
  o.receipts = d.receipts;
  o.ledger = ledger;
  await page.goto(base + '/cockpit/workflows/' + apps.A.workflow);
  await testId(page, 'workflow-overview').waitFor().catch(() => {});
  await page.screenshot({ path: out + '/' + ids[1] + '.png' });
  save(ids[1] + '.observation.json', o);
  return judgeRestore(o);
}

// ---- Journey 3: a saved delegate becomes eligible after a role change -----------------------------
async function delegateJourney() {
  const account = async (name, role) => {
    const user = (await api('/v1/identity/users', { key: owner.api_key, method: 'POST', expect: 201, body: {
      email: name + '@example.test', display_name: name, role, invite: {},
    } })).data;
    secrets.push(user.invite?.plaintext_token);
    await api('/v1/identity/invites/redeem', { method: 'POST', expect: 200, body: { token: user.invite.plaintext_token } });
    return { id: user.id, email: name + '@example.test', name, key: await issueKey(user.id, name) };
  };
  const requester = await account('qa14484-requester', 'member');
  const delegate = await account('qa14484-delegate', 'enduser');
  const admin = await account('qa14484-admin', 'admin');
  const setup = '/v1/identity/me/setup';
  const facts = async () => {
    const { approver, updated_at } = (await api(setup, { key: requester.key, expect: 200 })).data;
    return { user_id: approver?.user_id ?? null, can_approve: approver?.can_approve, missing_permissions: approver?.missing_permissions, updated_at };
  };
  const approval = async (actor, workflowId) => {
    const row = (await api('/v1/attention', { key: actor.key, expect: 200 })).data.items
      .find(item => item.subject?.id === workflowId && item.reason === 'version_awaiting_approval');
    return row ? { id: row.id, reason: row.reason, waiting_on: row.waiting_on ?? null } : null;
  };
  step('delegate: workflow and schedule');
  // A real approval: a scheduled workflow whose version waits for an execution authority.
  const workflow = (await api('/v1/workflows', { key: requester.key, method: 'POST', expect: 201, body: {
    name: 'Synthetic inventory approval', slug: 'qa14484-inventory-approval',
    steps: [{ kind: 'transform', id: 'count', language: 'javascript', expression: 'return 17;' }],
  } })).data;
  const schedule = (await api('/v1/schedules', { key: requester.key, method: 'POST', expect: 201, body: {
    workflow_id: workflow.id, cron: '0 8 1 1 *', timezone: 'UTC', execution_mode: 'dev', input: {},
  } })).data;
  try {
    step('delegate: requester saves the delegate');
    const signedIn = await cockpit(requester.key, 'requester');
    fail(signedIn.principal === requester.id, 'the Cockpit signed in ' + signedIn.principal + ' instead of the requester');
    const page = signedIn.page;
    await page.goto(base + '/cockpit/settings?area=setup');
    await testId(page, 'settings-setup-change-approver').click();
    await testId(page, 'setup-approver-teammate').click();
    await testId(page, 'setup-approver-email').fill(delegate.email);
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === setup),
      testId(page, 'setup-approver-apply').click(),
    ]);
    const warning = testId(page, 'settings-setup-cannot-approve');
    await warning.waitFor().catch(() => {});
    const o = { delegate: delegate.id, saveHttp: saved.status() };
    o.before = { settings: await facts(), warningVisible: await warning.isVisible(), attention: await approval(requester, workflow.id) };
    await page.screenshot({ path: out + '/' + ids[2] + '-before.png' });
    step('delegate: administrator role change');
    // A separate administrator promotes the delegate to Member in People.
    const adminSession = await cockpit(admin.key, 'admin');
    const adminPage = adminSession.page;
    await adminPage.goto(base + '/cockpit/settings?area=people');
    await adminPage.getByText(delegate.name, { exact: true }).filter({ visible: true }).first().click();
    await testId(adminPage, 'people-role').click();
    await testId(adminPage, 'people-role-member').click();
    const [changed] = await Promise.all([
      adminPage.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/v1/identity/users/' + delegate.id),
      testId(adminPage, 'people-role-save').click(),
    ]);
    o.roleHttp = changed.status();
    o.delegateRole = (await api('/v1/identity/whoami', { key: delegate.key, expect: 200 })).data.role_name;
    await adminPage.screenshot({ path: out + '/' + ids[2] + '-role.png' });
    step('delegate: read-back');
    // Read the same open approval again; the routing may take a moment to reach the attention list.
    await page.reload();
    await testId(page, 'settings-setup-approver-status').waitFor().catch(() => {});
    const deadline = Date.now() + 15000;
    do {
      o.after = { settings: await facts(), warningVisible: await warning.isVisible(), attention: await approval(requester, workflow.id),
        delegateView: await approval(delegate, workflow.id) };
      if (o.after.attention?.waiting_on?.user_id === delegate.id) break;
      await delay(500);
    } while (Date.now() < deadline);
    await page.screenshot({ path: out + '/' + ids[2] + '.png' });
    save(ids[2] + '.observation.json', o);
    return judgeDelegate(o);
  } finally {
    await api('/v1/schedules/' + schedule.id, { key: requester.key, method: 'PUT', body: { paused: true } }).catch(() => {});
  }
}

const journeys = [inspectionJourney, restoreJourney, delegateJourney];
// The product callers belong to this workspace: the bearer providers name its slug.
const workspace = 'Synthetic QA14484 cockpit workspace';
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14484-owner@example.test', tenant_name: workspace, llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key, env.QA_BOOTSTRAP_KEY);
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    step('');
    let row;
    try { row = await journeys[index](); }
    catch (error) {
      const pages = (browser?.contexts() ?? []).flatMap(context => context.pages());
      for (const [n, page] of pages.entries()) await page.screenshot({ path: out + '/' + id + '-interrupted-' + n + '.png' }).catch(() => {});
      row = { status: 'failed', expected: expected[index], actual: (stage ? stage + ': ' : '') + String(error.message).split('\n')[0] };
    }
    attempts.push({ id, ...row, evidence: [id + '.observation.json', id + '.png'] });
  }
} catch (error) {
  for (const [index, id] of ids.entries())
    if (selected.includes(id) && !attempts.some(row => row.id === id))
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: 'Setup did not complete: ' + String(error.message).split('\n')[0] });
} finally {
  await browser?.close();
  deployment?.receiver.closeAllConnections();
  deployment?.receiver.close();
}
const status = attempts.some(row => row.status === 'failed') ? 'failed' : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
save('browser-calls.json', { calls: browserCalls, rateLimitedSignIns });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions, attempts, verdict_before_log_check: status });
