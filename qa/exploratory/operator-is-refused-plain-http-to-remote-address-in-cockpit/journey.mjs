// Address entry and persistence only: issue #1417, decision dce8d27e5.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { CASES, EXPECTATION, FLIPPED, decide } from './decide.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const env = process.env;
const base = env.QA_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw new Error('QA_BASE (loopback) is required');
const fixturePort = Number(env.QA_FIXTURE_PORT);
if (!fixturePort) throw new Error('QA_FIXTURE_PORT is required');
export const ID = 'operator-is-refused-plain-http-to-remote-address-in-cockpit';
const JOURNEY = ID;
// QA_FLIP_EXPECTATION=1 runs the mutation check live: the verdict must then be `failed`.
const expectation = env.QA_FLIP_EXPECTATION === '1' ? FLIPPED : EXPECTATION;
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Cockpit (Chromium) and HTTP', journey: JOURNEY,
  persona: 'Workspace administrator', http: [], attempts: [] };
const row = {
  id: JOURNEY, status: 'inconclusive',
  persona: 'Workspace administrator',
  goal: 'Save valid HTTP and HTTPS Web and MCP addresses, retaining local and invalid-address controls.',
  action: 'Enter synthetic example.test addresses in the Cockpit and read each saved connector with a second administrator key.',
  expected_urls: ['https://github.com/MikeBild/subkit/commit/dce8d27e5416996b2705ba4f02302ef144fa9679'],
  contract: 'Issue #1417: approved HTTP and HTTPS form behavior; historical QA-11 refusal superseded.',
  expected: 'Five valid addresses persist exactly; invalid Web and MCP addresses show validation and are not saved.',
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
  const owner = await localSession('QA-11 AC-2 administrator');
  check('F-1 POST /v1/identity/local-session', 200, owner.status);
  const sessionHeaders = { cookie: owner.cookie, origin: base };
  const boot = await http(owner.prefix + '/v1/cockpit/bootstrap', { headers: sessionHeaders });
  check('F-2 GET /v1/cockpit/bootstrap role', [200, 'admin'], [boot.status, boot.result?.principal?.role_name]);
  const issued = await http(owner.prefix + '/v1/identity/api-keys', { method: 'POST',
    headers: { ...sessionHeaders, 'x-subkit-csrf': boot.result?.csrf_token ?? '' },
    body: { owner_kind: 'user', owner_id: boot.result?.principal?.id, name: 'QA-11 AC-2 administrator' } });
  check('F-3 POST /v1/identity/api-keys', 201, issued.status);
  const key = issued.result.plaintext_key;
  // Independent reader: a second administrator with its own key reads the stored connectors.
  const readerUser = await http('/v1/identity/users', { method: 'POST', key, body: {
    email: 'qa11-ac2-reader@local-connectors-qa.example', display_name: 'QA-11 independent reader', role: 'admin' } });
  const readerKey = (await http('/v1/identity/api-keys', { method: 'POST', key,
    body: { owner_kind: 'user', owner_id: readerUser.result?.id, name: 'QA-11 connector reader' } })).result?.plaintext_key;
  const readerWho = await http('/v1/identity/whoami', { key: readerKey });
  check('F-4 independent reader key', [200, true], [readerWho.status, readerWho.status === 200 && readerWho.result?.id !== boot.result?.principal?.id]);
  const before = await http('/v1/connectors', { key: readerKey });
  check('F-5 no connector before the run', [200, 0], [before.status, before.result?.items?.length]);

  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1350, height: 900 } });
  const eq = owner.cookie.indexOf('=');
  await context.addCookies([{ name: owner.cookie.slice(0, eq), value: owner.cookie.slice(eq + 1), url: base }]);
  // Keep the real form, creation API and independent readback. Connection operations
  // are outside this case and must never reach a synthetic external service.
  report.network_isolation = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base || /\/connectors\/[^/]+\/(test|mcp\/(inspect|authorize)|oauth\/start)$/.test(url.pathname)) {
      report.network_isolation.push({ path: url.pathname, action: 'aborted' });
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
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

  const observed = { port: fixturePort, cases: [], connectors_after: null };
  for (const testCase of CASES) {
    const address = testCase.address.replace('PORT', String(fixturePort));
    await page.goto(connectorsUrl);
    await page.getByTestId('connectors-create').click();
    await page.getByTestId('create-connector-manual').click();
    await page.getByTestId('create-connector-target-' + testCase.target).click();
    await page.locator('#create-connector-name').fill('QA-11 ' + testCase.id);
    await page.locator('#create-connector-address').fill(address);
    await page.getByTestId('create-connector-next').click();
    const error = page.getByTestId('create-connector-dialog-error');
    const signIn = page.getByTestId('create-connector-signin-none');
    await Promise.race([error.waitFor(), signIn.waitFor()]).catch(() => null);
    const message = await error.isVisible() ? (await error.innerText()).trim() : null;
    const step = await signIn.isVisible() ? 'signin' : await page.locator('#create-connector-address').isVisible() ? 'service' : 'unknown';
    const seen = { id: testCase.id, address, message, step };
    observed.cases.push(seen);
    await page.screenshot({ path: `${env.QA_RESULTS}/${testCase.id}.jpg`, type: 'jpeg', quality: 70 });
    if (step === 'signin') {
      // Save through the ordinary form, then independently read the stored record.
      await signIn.click();
      await page.getByTestId('create-connector-next').click();
      const created = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/v1\/connectors$/.test(new URL(r.url()).pathname));
      await page.getByTestId('create-connector-next').click();
      const response = await created;
      seen.saved = response.status();
      const connector = await response.json();
      if (connector?.id) {
        const readback = await http('/v1/connectors/' + connector.id, { key: readerKey });
        seen.readback = { status: readback.status, base_url: readback.result?.base_url ?? null, driver: readback.result?.driver ?? null };
      }
      await page.locator('#create-connector-address').waitFor({ state: 'hidden' }).catch(() => null);
    }
  }
  const after = await http('/v1/connectors', { key: readerKey });
  observed.connectors_after = after.status === 200 ? after.result?.items?.length ?? null : null;
  observed.stored = (after.result?.items ?? []).map(item => item.base_url);
  report.observed = observed;
  row.outcome_readback = 'R-1/R-2: ' + (observed?.cases ?? []).map(c => `${c.address}: step ${c.step}, alert ${JSON.stringify(c.message)}`).join('; ') + `; stored after: ${JSON.stringify(observed?.stored ?? null)}`;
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
