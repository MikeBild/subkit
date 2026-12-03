// QA-11 AC-1 (part 2, MCP column "header"): a self-hosted Workspace administrator adds an MCP server
// running on their own computer in the Cockpit, at localhost, 127.0.0.2 and [::1], with an API key
// sent in a header they name (X-API-Key), tests each connection in the Cockpit and expects the stored
// configuration and the server's tool list in an independent API readback
// (features/QA-11-1330-local-connectors-ui-chat/spec.md, design.md next to it).
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected results, fixed before the run, from the product docs at the pinned commit
// (apps/engine/src/http/reference/local-servers.en.md):
//   L31-33 local hosts: "`localhost`", "every other address that starts with `127.`", "`[::1]`"
//   L36 "Both `http://` and `https://` work, with any port, for example `http://localhost:8931/mcp`"
//   L49 "Choose MCP and enter `http://localhost:8931/mcp` as the address."
//   L50 "Leave the sign-in at “None”. That is the default for local addresses."
//   L51 "Save. SubKit checks the connection and lists the server’s tools."
//   L61 "**API key:** SubKit sends the key as `Authorization: Bearer <key>` or in a header you name,
//        for example `X-API-Key`."
// Independent channels: the local MCP server's own request log (qa/lib/local-fixture.mjs), a
// readback and tool listing with the key of a second administrator, and the Engine log (verify-log.py).
// The verdict is the pure decide() of decide.mjs over the recorded observations.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { MATRIX, EXPECTATION, FLIPPED, HEADER_NAME, addressOf, decide, receivedOf } from './decide.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
const fixturePort = Number(env.QA_FIXTURE_PORT);
const fixtureLog = env.QA_FIXTURE_LOG;
const token = readFileSync(env.QA_FIXTURE_TOKEN_FILE, 'utf8').trim();
if (!fixturePort || !fixtureLog) throw new Error('QA_FIXTURE_PORT and QA_FIXTURE_LOG are required');
export const ID = 'operator-connects-local-mcp-server-with-sign-in-in-cockpit';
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
  goal: 'The administrator connects an MCP server running on their own computer in the Cockpit, at localhost, 127.x and [::1], with an API key in a header they name, and it works.',
  action: "Cockpit: Connectors > Add connector > Set up by hand > MCP server with http://<localhost|127.0.0.2|[::1]>:<port>/mcp/header, sign-in With key > Custom header X-API-Key, Connect, then Test connection; a second administrator's key reads each connector and its tools back and the local MCP server's own request log is checked.",
  expected_urls: [`https://github.com/MikeBild/subkit/blob/${PIN}/${DOC}#L61`],
  contract: 'features/QA-11-1330-local-connectors-ui-chat/spec.md AC-1; apps/engine/src/http/reference/local-servers.en.md#L31-L61',
  expected: 'API key: SubKit sends the key in a header you name, for example X-API-Key. Save. SubKit checks the connection and lists the server’s tools. (Each local address is saved and tested in the Cockpit; the readback shows the stored config and the tools; the local MCP server receives the calls with the key in X-API-Key.)',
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

const launchSecret = readFileSync(env.QA_LOCAL_LAUNCH, 'utf8').trim();
const TENANT = 'Synthetic local workspace';
async function localSession(label) {
  const local = await http('/v1/identity/local-session', { method: 'POST', headers: { 'x-subkit-launch-secret': launchSecret },
    body: { device_id: randomUUID(), device_label: label, owner: { name: TENANT } } });
  const cookie = local.response.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  return { status: local.status, cookie, cockpit: local.result?.cockpit_path,
    prefix: '/cockpit/i/' + local.result?.installation_id + '/api' };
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
  for (const [index, cell] of MATRIX.entries()) {
    const label = `${cell.host} ${cell.signIn}`;
    const name = `QA-11 local MCP ${index + 1} ${cell.host.replace(/[[\]]/g, '')} ${cell.signIn}`;
    const address = addressOf(cell, fixturePort);
    const seen = { cell, preselected: null, saved: null, test: null, readback: null, tools: null, received: null };
    observed.cells.push(seen);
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
    // Which sign-in card the Cockpit preselects for this address.
    seen.preselected = await page.evaluate(() => {
      const on = v => ['true', 'checked', 'on', 'active'].includes(String(v));
      const picked = ['account', 'key', 'none'].filter(way => {
        const e = document.querySelector(`[data-testid="create-connector-signin-${way}"]`);
        return e && ['aria-pressed', 'aria-checked', 'aria-selected', 'data-state', 'data-selected'].some(a => on(e.getAttribute(a)));
      });
      return picked.length === 1 ? picked[0] : picked;
    });
    await page.getByTestId('create-connector-signin-key').click();
    await page.getByTestId('create-connector-signin-key-mode-header').click();
    await page.locator('#create-connector-header-name').fill(HEADER_NAME);
    await page.locator('#create-connector-secret').fill(token);
    await page.getByTestId('create-connector-next').click();
    // The save may already reach the server ("SubKit checks the connection"): the window opens here.
    const window = now();
    const created = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/v1\/connectors$/.test(new URL(r.url()).pathname));
    await page.getByTestId('create-connector-next').click();
    const createdResponse = await created;
    const connector = await createdResponse.json().catch(() => null);
    seen.saved = createdResponse.status();
    if (!connector?.id) continue;
    await page.getByTestId('connector-test').waitFor();
    const tested = page.waitForResponse(r => r.request().method() === 'POST' && /\/v1\/connectors\/[^/]+\/test$/.test(new URL(r.url()).pathname));
    await page.getByTestId('connector-test').click();
    const testResponse = await tested;
    const probe = await testResponse.json().catch(() => null);
    seen.test = { status: testResponse.status(), ok: probe?.ok ?? null };
    report.cockpit_tests.push({ cell: label, connector_id: connector.id, status: testResponse.status(), ok: probe?.ok ?? null, code: probe?.error?.code ?? probe?.code ?? null });
    await page.screenshot({ path: `${env.QA_RESULTS}/connector-${index + 1}.jpg`, type: 'jpeg', quality: 70 });

    // Independent readback and tool listing with the second administrator's key.
    const readback = await http('/v1/connectors/' + connector.id, { key: readerKey });
    seen.readback = { status: readback.status, driver: readback.result?.driver ?? null,
      base_url: readback.result?.base_url ?? null, auth_type: readback.result?.auth_type ?? null };
    seen.stored_config = readback.result?.config ?? null;
    const inspected = await http('/v1/connectors/' + connector.id + '/mcp/inspect', { method: 'POST', key: readerKey });
    seen.tools = { status: inspected.status, tools: (inspected.result?.tools ?? []).map(t => t.name) };

    // The local MCP server's own log: every call at this address since the save.
    const requests = fixtureRequests().filter(r => r.kind === 'mcp' && r.ts >= window && r.host === `${cell.host}:${fixturePort}`);
    seen.fixture_requests = requests;
    seen.received = receivedOf(requests);
  }
  report.observed = observed;
  row.outcome_readback = 'C-4/C-5/C-6 per cell: ' + (observed?.cells ?? []).map(c => `${c.cell.host} ${c.cell.signIn}: readback ${c.readback?.auth_type ?? '-'} ${c.readback?.base_url ?? '-'}, tools ${(c.tools?.tools ?? []).join(',') || '-'}, server saw ${(c.received?.presented ?? []).join(',') || '-'} (refused ${c.received?.refused ?? '-'})`).join('; ');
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
