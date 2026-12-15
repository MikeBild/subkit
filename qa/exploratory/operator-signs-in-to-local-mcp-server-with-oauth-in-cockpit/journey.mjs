import assert from 'node:assert/strict';
// QA-11 AC-1 (part 3, MCP column "OAuth"): a self-hosted Workspace administrator adds an MCP server
// running on their own computer in the Cockpit, at localhost, 127.0.0.2 and [::1], with sign-in
// "With account"; the MCP server names its own authorization server, which runs locally on
// http://localhost:<port>. The administrator signs in once in the browser, tests the connection and
// expects SubKit to renew the sign-in on its own after the access token expired, without
// server.public_base_url (features/QA-11-1330-local-connectors-ui-chat/spec.md, design.md next to it).
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected results, fixed before the run, from the product docs at the pinned commit
// (apps/engine/src/http/reference/local-servers.en.md):
//   L31-33 local hosts: "`localhost`", "every other address that starts with `127.`", "`[::1]`"
//   L38 "The only exception is the local authorization server that a local MCP server names for its OAuth sign-in."
//   L50 "Leave the sign-in at “None”. That is the default for local addresses."
//   L51 "Save. SubKit checks the connection and lists the server’s tools."
//   L62 "**OAuth (MCP):** The MCP server names its own authorization server, which may also run locally,
//        for example on `http://localhost:9000`. Sign in once in the browser. After that, SubKit renews
//        the sign-in on its own, even when `server.public_base_url` is not set."
//   L64 "A local one on `localhost` works over `http`."
// Independent channels: the local MCP server's and authorization server's own request log
// (qa/lib/local-fixture.mjs, qa/lib/local-oauth.mjs), a readback and tool listing with the key of a
// second administrator, and the Engine log (verify-log.py).
// The verdict is the pure decide() of decide.mjs over the recorded observations.
import { observeSavedConnector } from './saved-connector.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { MATRIX, EXPECTATION, FLIPPED, addressOf, decide, receivedOf, renewedOf } from './decide.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
const fixturePort = Number(env.QA_FIXTURE_PORT);
const fixtureLog = env.QA_FIXTURE_LOG;
const token = readFileSync(env.QA_FIXTURE_TOKEN_FILE, 'utf8').trim();
if (!fixturePort || !fixtureLog) throw new Error('QA_FIXTURE_PORT and QA_FIXTURE_LOG are required');
export const ID = 'operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit';
const accessTtl = Number(env.QA_ACCESS_TTL_SECONDS);
if (!accessTtl) throw new Error('QA_ACCESS_TTL_SECONDS is required');
const JOURNEY = ID;
// QA_FLIP_EXPECTATION=1 runs the mutation check live: the verdict must then be `failed`.
const expectation = env.QA_FLIP_EXPECTATION === '1' ? FLIPPED : EXPECTATION;
const now = () => new Date().toISOString();
const PIN = JSON.parse(readFileSync(new URL('../../coverage/release-pin.json', import.meta.url), 'utf8')).commit;
const DOC = 'apps/engine/src/http/reference/local-servers.en.md';
const report = { started: now(), surface: 'Cockpit (Chromium) and HTTP', journey: JOURNEY,
  persona: 'Workspace administrator', http: [], cockpit_tests: [], attempts: [] };
const row = {
  id: JOURNEY, status: 'inconclusive',
  persona: 'Workspace administrator',
  goal: 'The administrator connects an MCP server running on their own computer in the Cockpit, at localhost, 127.x and [::1], signs in once at its local authorization server, and SubKit keeps the sign-in alive on its own.',
  action: [
    '1. Use a local workspace with server.public_base_url unset. Start an HTTP MCP server at /mcp/oauth that advertises an OAuth authorization server on localhost at a second HTTP port.',
    '2. In Cockpit, open Connectors, choose Add connector, then Set up by hand and MCP server. Enter a name and the MCP address using HTTP, localhost, the MCP port and /mcp/oauth.',
    '3. Choose Next, With account, Next and Connect. Completing the dialog starts the account sign-in.',
    '4. After the sign-in response, choose Test connection. With a second administrator’s API key, read the saved connector using GET /v1/connectors/{id} and check its address and sign-in type.',
    '5. If sign-in succeeds, list the tools. List them again after the access token expires and check the local servers’ request logs for a renewal.',
    '6. Repeat with 127.0.0.2 and [::1] as the MCP host, keeping the same ports and authorization server.',
  ].join('\n'),
  expected_urls: [`https://github.com/MikeBild/subkit/blob/${PIN}/${DOC}#L62-L64`],
  contract: 'features/QA-11-1330-local-connectors-ui-chat/spec.md AC-1; apps/engine/src/http/reference/local-servers.en.md#L31-L64',
  expected: 'The MCP server names its own authorization server, which may also run locally. Sign in once in the browser. After that, SubKit renews the sign-in on its own, even when server.public_base_url is not set. (Each local address is saved, signed in and tested in the Cockpit; the readback shows the stored config and the tools; the local MCP server receives the issued token; after expiry the token is renewed without a second browser sign-in.)',
  checks: [],
};
report.attempts.push(row);

class Deviation extends Error {}
function check(id, expected, actual, holds = JSON.stringify(expected) === JSON.stringify(actual)) {
  row.checks.push({ id, expected, actual, holds });
  if (!holds) {
    row.deviation = { row: id, expected, actual };
    throw new Deviation(id);
  }
}

async function http(path, { method = 'GET', key, body, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { connection: 'close', ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), method, path: new URL(path, base).pathname, status: response.status, code: result?.code ?? null });
  return { status: response.status, result, response };
}

const fixtureRequests = () => readFileSync(fixtureLog, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));

const linesSince = since => fixtureRequests().filter(r => r.ts >= since);

const launchSecret = readFileSync(env.QA_LOCAL_LAUNCH, 'utf8').trim();
const TENANT = 'Synthetic local workspace';
async function localSession(label) {
  const local = await http('/v1/identity/local-session', { method: 'POST', headers: { 'x-subkit-launch-secret': launchSecret },
    body: { device_id: randomUUID(), device_label: label, owner: { name: TENANT } } });
  const cookie = local.response.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  return { status: local.status, cookie, cockpit: local.result?.cockpit_path,
    prefix: '/cockpit/i/' + local.result?.installation_id + '/api' };
}

function observeAccountSignIn(page) {
  // Completing the creation dialog starts sign-in. Both responses can precede
  // the dialog click settling, including a fast local callback.
  const started = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === base && response.request().method() === 'POST' &&
      /\/v1\/connectors\/[^/]+\/mcp\/authorize$/.test(url.pathname);
  });
  const callback = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === base && url.pathname === '/v1/connectors/mcp/oauth/callback';
  }, { timeout: 30000 });
  // A refused start has no callback. Attach rejection handlers immediately;
  // awaiting the original promises below still reports their errors.
  started.catch(() => {});
  callback.catch(() => {});
  return { started, callback };
}

async function connectAccount(page, seen, label, index, cellStart, events, connectorId, connectorsUrl) {
  const startResponse = await events.started;
  assert.ok(new URL(startResponse.url()).pathname.endsWith('/v1/connectors/' + connectorId + '/mcp/authorize'));
  const start = await startResponse.json().catch(() => null);
  const signInOf = (asLines, back) => ({ start: startResponse.status(), back_in_cockpit: back,
    authorize: asLines.filter(r => r.endpoint === 'authorize' && r.status === 302).length,
    code_exchanged: asLines.filter(r => r.endpoint === 'token' && r.grant_type === 'authorization_code' && r.status === 200).length });
  if (startResponse.status() !== 200) {
    // Capture the refusal before Test connection changes the visible alert.
    await page.waitForTimeout(1500);
    seen.sign_in_refusal = { code: start?.code ?? null, message: start?.message ?? null,
      shown: (await page.locator('[data-sonner-toast], [role="alert"]').allInnerTexts().catch(() => [])).map(t => t.trim()).filter(Boolean) };
    seen.oauth_requests = linesSince(cellStart).filter(r => r.kind === 'oauth');
    seen.signed_in = signInOf(seen.oauth_requests, false);
    await page.screenshot({ path: `${env.QA_RESULTS}/connector-${index + 1}-sign-in.jpg`, type: 'jpeg', quality: 70 });
    return null;
  }
  const callbackResponse = await events.callback;
  report.callbacks = [...(report.callbacks ?? []), { cell: label, status: callbackResponse.status(), location: callbackResponse.headers().location ? new URL(callbackResponse.headers().location, base).pathname : null }];
  const signedIn = now();
  const detail = new URL(connectorsUrl + '/' + connectorId);
  await page.waitForURL(u => u.origin === detail.origin && u.pathname === detail.pathname,
    { waitUntil: 'commit', timeout: 30000 });
  await page.getByTestId('connector-test').waitFor({ state: 'visible' });
  const asLines = linesSince(cellStart).filter(r => r.kind === 'oauth');
  seen.signed_in = signInOf(asLines, new URL(page.url()).pathname.includes('/connectors/'));
  const firstIssue = asLines.find(r => r.endpoint === 'token' && r.grant_type === 'authorization_code' && r.status === 200);
  seen.oauth_requests = asLines;
  return { signedIn, firstIssue };
}

async function testConnection(page, connectorId, label) {
  await page.getByTestId('connector-test').waitFor();
  const [testResponse] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/v1/connectors/${connectorId}/test`)),
    page.getByTestId('connector-test').click(),
  ]);
  const probe = await testResponse.json().catch(() => null);
  const test = { status: testResponse.status(), ok: probe?.ok ?? null };
  report.cockpit_tests.push({ cell: label, connector_id: connectorId, ...test, code: probe?.error?.code ?? probe?.code ?? null });
  return test;
}

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const owner = await localSession('QA-11 administrator');
  check('F-1 POST /v1/identity/local-session', 200, owner.status);
  const sessionHeaders = { cookie: owner.cookie, origin: base };
  const boot = await http(owner.prefix + '/v1/cockpit/bootstrap', { headers: sessionHeaders });
  check('F-2 GET /v1/cockpit/bootstrap role', [200, 'admin'], [boot.status, boot.result?.principal?.role_name]);
  const issued = await http(owner.prefix + '/v1/identity/api-keys', { method: 'POST',
    headers: { ...sessionHeaders, 'x-subkit-csrf': boot.result?.csrf_token ?? '' },
    body: { owner_kind: 'user', owner_id: boot.result?.principal?.id, name: 'QA-11 administrator' } });
  check('F-3 POST /v1/identity/api-keys', 201, issued.status);
  const key = issued.result.plaintext_key;
  // Independent reader: a second administrator with its own key reads the stored connectors.
  const readerUser = await http('/v1/identity/users', { method: 'POST', key, body: {
    email: 'qa11-reader@local-connectors-qa.example', display_name: 'QA-11 independent reader', role: 'admin' } });
  const readerKey = (await http('/v1/identity/api-keys', { method: 'POST', key,
    body: { owner_kind: 'user', owner_id: readerUser.result?.id, name: 'QA-11 connector reader' } })).result?.plaintext_key;
  const readerWho = await http('/v1/identity/whoami', { key: readerKey });
  check('F-4 independent reader key', [200, true], [readerWho.status, readerWho.status === 200 && readerWho.result?.id !== boot.result?.principal?.id]);
  const before = await http('/v1/connectors', { key: readerKey });
  check('F-5 no connector before the run', [200, 0], [before.status, before.result?.items?.length]);

  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1350, height: 900 } });
  const eq = owner.cookie.indexOf('=');
  await context.addCookies([{ name: owner.cookie.slice(0, eq), value: owner.cookie.slice(eq + 1), url: base }]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('response', r => {
    const url = new URL(r.url());
    if (url.origin === base && /\/v1\//.test(url.pathname)) report.http.push({ at: now(), method: r.request().method(), path: url.pathname, status: r.status(), channel: 'cockpit' });
  });
  await page.goto(base + owner.cockpit);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) { await skip.click(); await skip.waitFor({ state: 'hidden' }); }
  const connectorsUrl = base + owner.cockpit.replace(/\/?$/, '/') + 'connectors';

  const observed = { port: fixturePort, cells: [] };
  report.observed = observed;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  for (const [index, cell] of MATRIX.entries()) {
    const label = `${cell.host} ${cell.signIn}`;
    const name = `QA-11 local MCP OAuth ${index + 1} ${cell.host.replace(/[[\]]/g, '')}`;
    const address = addressOf(cell, fixturePort);
    const seen = { cell, preselected: null, saved: null, signed_in: null, test: null, readback: null, tools: null, received: null, renewed: null };
    observed.cells.push(seen);
    const cellStart = now();
    const at = host => r => r.host === `${host}:${fixturePort}`;
    await page.goto(connectorsUrl);
    await page.getByTestId('connectors-create').click();
    await page.getByTestId('create-connector-manual').click();
    await page.getByTestId('create-connector-target-mcp').click();
    const byAddress = page.getByTestId('create-connector-source-address');
    if (await byAddress.count()) await byAddress.click();
    await page.locator('#create-connector-name').fill(name);
    await page.locator('#create-connector-address').fill(address);
    await page.getByTestId('create-connector-next').click();
    await page.getByTestId('create-connector-signin-none').waitFor();
    seen.preselected = await page.evaluate(() => {
      const on = v => ['true', 'checked', 'on', 'active'].includes(String(v));
      const picked = ['account', 'key', 'none'].filter(way => {
        const e = document.querySelector(`[data-testid="create-connector-signin-${way}"]`);
        return e && ['aria-pressed', 'aria-checked', 'aria-selected', 'data-state', 'data-selected'].some(a => on(e.getAttribute(a)));
      });
      return picked.length === 1 ? picked[0] : picked;
    });
    await page.getByTestId('create-connector-signin-account').click();
    await page.getByTestId('create-connector-next').click();
    const signInEvents = observeAccountSignIn(page);
    seen.sign_in_control = 'create-connector-next';
    const [createdResponse] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/v1\/connectors$/.test(new URL(r.url()).pathname)),
      page.getByTestId('create-connector-next').click(),
    ]);
    const connector = await createdResponse.json().catch(() => null);
    seen.saved = createdResponse.status();
    if (!connector?.id) continue;

    const authorization = await observeSavedConnector(seen, {
      signIn: () => connectAccount(page, seen, label, index, cellStart, signInEvents, connector.id, connectorsUrl),
      testConnection: () => testConnection(page, connector.id, label),
      readConnector: () => http('/v1/connectors/' + connector.id, { key: readerKey }),
    });
    if (!authorization) continue;
    const { signedIn, firstIssue } = authorization;
    await page.screenshot({ path: `${env.QA_RESULTS}/connector-${index + 1}.jpg`, type: 'jpeg', quality: 70 });

    const inspected = await http('/v1/connectors/' + connector.id + '/mcp/inspect', { method: 'POST', key: readerKey });
    seen.tools = { status: inspected.status, tools: (inspected.result?.tools ?? []).map(t => t.name) };
    const mcpAfterSignIn = linesSince(signedIn).filter(r => r.kind === 'mcp' && at(cell.host)(r));
    seen.fixture_requests = mcpAfterSignIn;
    seen.received = receivedOf(mcpAfterSignIn);

    // Renewal: wait until the first access token expired, then the reader lists the tools again.
    const expires = firstIssue ? Date.parse(firstIssue.ts) + accessTtl * 1000 : Date.now();
    await sleep(Math.max(0, expires - Date.now()) + 2000);
    const expired = now();
    const again = await http('/v1/connectors/' + connector.id + '/mcp/inspect', { method: 'POST', key: readerKey });
    const cellLines = linesSince(cellStart);
    seen.renewal_requests = cellLines.filter(r => r.ts >= expired);
    seen.token_grants = cellLines.filter(r => r.kind === 'oauth' && r.endpoint === 'token');
    seen.renewal_inspect_started = expired;
    seen.renewed = renewedOf({
      inspected: { status: again.status, tools: (again.result?.tools ?? []).map(t => t.name) },
      cellLines, inspectedAfter: expired, mcpHost: `${cell.host}:${fixturePort}`, firstSerial: firstIssue?.serial,
    });
  }
  row.outcome_readback = 'C-3/C-4/C-5/C-6/C-7/C-8 per cell: ' + (observed?.cells ?? []).map(c => `${c.cell.host}: signed in ${JSON.stringify(c.signed_in)}, test ${JSON.stringify(c.test)}, readback ${c.readback?.auth_type ?? '-'} ${c.readback?.base_url ?? '-'}, tools ${(c.tools?.tools ?? []).join(',') || '-'}, server saw ${(c.received?.presented ?? []).join(',') || '-'}, renewal ${JSON.stringify(c.renewed)}`).join('; ');
  const verdict = decide(observed, expectation);
  row.checks.push(...verdict.checks);
  row.deviation = verdict.deviation;
  row.status = verdict.status;
  await context.close();
} catch (error) {
  if (error instanceof Deviation) row.status = row.deviation.row.startsWith('F-') ? 'inconclusive' : 'failed';
  else { row.status = 'inconclusive'; row.error = String(error.message).split('\n').slice(0, 6).join('\n').slice(0, 600); }
} finally {
  report.finished = now();
  report.verdict_before_log_check = row.status;
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
