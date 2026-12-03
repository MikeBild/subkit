// QA-11 AC-2: a self-hosted Workspace administrator types a plain http:// address of a remote
// (non-local) service into the web Cockpit's connector form and expects the documented refusal,
// while the same form accepts http:// to localhost (positive control)
// (features/QA-11-1330-local-connectors-ui-chat/spec.md, design.md next to it).
//
// Persona: "Workspace administrator" (qa/coverage/persona-role-map.v1.json, group administration).
// Expected message and sources: decide.mjs (fixed before the run).
// Independent channels: a readback with the key of a second administrator (no connector for the
// refused addresses) and the Engine log (verify-log.py: exactly one connector created, the control).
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
const PIN = JSON.parse(readFileSync(new URL('../../coverage/release-pin.json', import.meta.url), 'utf8')).commit;
const DOC = 'apps/engine/src/http/reference/local-servers.en.md';
const report = { started: now(), surface: 'Cockpit (Chromium) and HTTP', journey: JOURNEY,
  persona: 'Workspace administrator', http: [], attempts: [] };
const row = {
  id: JOURNEY, status: 'inconclusive',
  persona: 'Workspace administrator',
  goal: 'The administrator cannot connect a remote service over plain http in the web Cockpit, while http to localhost stays possible.',
  action: "Cockpit: Connectors > Add connector > Set up by hand with http://api.example.com (web service) and http://mcp.example.com/mcp (MCP server), then http://localhost:<port>/none as control; a second administrator's key lists the stored connectors.",
  expected_urls: [`https://github.com/MikeBild/subkit/blob/${PIN}/${DOC}#L36`,
    `https://github.com/MikeBild/subkit/blob/${PIN}/apps/cockpit/src/lib/i18n/create.ts#L50-L51`],
  contract: 'features/QA-11-1330-local-connectors-ui-chat/spec.md AC-2; apps/engine/src/http/reference/local-servers.en.md#L36; apps/cockpit/src/lib/i18n/create.ts#L50-L51',
  expected: 'Enter an address with https://. A local server such as localhost also works with http://. (The Cockpit refuses http:// to a remote address and stores nothing; http://localhost is accepted.)',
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

  const observed = { cases: [], connectors_after: null };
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
    observed.cases.push({ id: testCase.id, address, message, step });
    await page.screenshot({ path: `${env.QA_RESULTS}/${testCase.id}.jpg`, type: 'jpeg', quality: 70 });
    if (step === 'signin') {
      // The control (and a wrongly accepted remote address) is saved, so the readback can count it.
      await signIn.click();
      await page.getByTestId('create-connector-next').click();
      const created = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/v1\/connectors$/.test(new URL(r.url()).pathname));
      await page.getByTestId('create-connector-next').click();
      await created;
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
