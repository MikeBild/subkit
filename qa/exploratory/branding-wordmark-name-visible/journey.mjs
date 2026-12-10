// QA-2: a Workspace-Administrator saves a branding display name and expects it as the visible
// Cockpit wordmark in fresh light and dark sessions
// (features/QA-2-branding-wordmark-name-visible/spec.md, design.md next to it).
// Requests, fixture and expectations come from the reference harness
// qa/exploratory/branding/journey.mjs (lines 22-31, 34-40, 52-63, 64-80, 117-142). Only the
// journey 'branding-wordmark-name-visible' is in scope. Every row of the fixed table in design.md
// is checked in order; the first deviating row decides a failed attempt.
import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const env = process.env;
const base = env.QA_BASE;
const cli = env.QA_CLI;
if (!base || new URL(base).hostname !== '127.0.0.1' || !cli) throw new Error('QA_BASE (loopback) and QA_CLI are required');
const JOURNEY = 'branding-wordmark-name-visible';
const harness = new URL('../branding/', import.meta.url);
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Cockpit, CLI and HTTP', journey: JOURNEY, http: [], cli: [], attempts: [] };
const row = {
  id: JOURNEY, status: 'inconclusive',
  contract: 'features/QA-2-branding-wordmark-name-visible/spec.md; qa/exploratory/branding/journey.mjs#L142',
  expected: 'Der gespeicherte Branding-Anzeigename erscheint als sichtbare Wortmarke. (The saved branding display name is the visible wordmark in fresh signed-in Cockpit contexts.)',
  checks: [],
};
report.attempts.push(row);

class Deviation extends Error {}
// One row of the fixed table in design.md: id, expected value, actual value.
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

// Harness lines 34-40: the signed release CLI, `subkit branding <args>`.
function branding(key, args, input) {
  const r = spawnSync(cli, ['branding', ...args], { encoding: 'utf8', input, timeout: 30000,
    env: { ...env, HOME: env.QA_RUNTIME + '/home', SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1', NO_COLOR: '1' } });
  report.cli.push({ at: now(), args: ['branding', args[0]], exit: r.status });
  if (r.error || r.status !== 0) throw new Error('branding ' + args[0] + ' exit=' + r.status + ' ' + String(r.stderr || r.stdout).slice(0, 300));
  return JSON.parse(r.stdout);
}
const keep = { operation: 'keep' };
const logo = theme => ({ operation: 'replace', mime_type: 'image/jpeg',
  content_base64: readFileSync(new URL(theme + '.jpg', harness)).toString('base64') });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
// The standalone Engine (local_workspace) has no pending bootstrap token, so the fixture of harness
// lines 22-31 is created the local way: the launch secret opens a local owner session whose tenant
// display name is the owner name, "Synthetic workspace A" as in the harness. The persona is that
// owner (role admin).
const TENANT = 'Synthetic workspace A';
const launchSecret = readFileSync(env.QA_LOCAL_LAUNCH, 'utf8').trim();
async function localSession(label) {
  const local = await http('/v1/identity/local-session', { method: 'POST', headers: { 'x-subkit-launch-secret': launchSecret },
    body: { device_id: randomUUID(), device_label: label, owner: { name: TENANT } } });
  const cookie = local.response.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  return { status: local.status, cookie, cockpit: local.result?.cockpit_path,
    prefix: '/cockpit/i/' + local.result?.installation_id + '/api' };
}
// Harness lines 52-63: a fresh signed-in Cockpit context per color scheme (new device session).
async function cockpit(scheme) {
  const session = await localSession('QA-2 Cockpit ' + scheme);
  check('E-4 ' + scheme + ' POST /v1/identity/local-session', 200, session.status);
  const context = await browser.newContext({ locale: 'en-US', colorScheme: scheme, viewport: { width: 1350, height: 900 } });
  const [name, value] = [session.cookie.slice(0, session.cookie.indexOf('=')), session.cookie.slice(session.cookie.indexOf('=') + 1)];
  await context.addCookies([{ name, value, url: base }]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('response', r => {
    const url = new URL(r.url());
    if (url.origin === base && /\/v1\//.test(url.pathname)) report.http.push({ at: now(), method: r.request().method(), path: url.pathname, status: r.status(), channel: 'cockpit-' + scheme });
  });
  await page.goto(base + session.cockpit);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) { await skip.click(); await skip.waitFor({ state: 'hidden' }); }
  return { page, context, prefix: session.prefix };
}

try {
  const owner = await localSession('QA-2 administrator');
  check('F-1 POST /v1/identity/local-session', 200, owner.status);
  const sessionHeaders = { cookie: owner.cookie, origin: base };
  const boot = await http(owner.prefix + '/v1/cockpit/bootstrap', { headers: sessionHeaders });
  check('F-2 GET /v1/cockpit/bootstrap tenant and role', [200, TENANT, 'admin'],
    [boot.status, boot.result?.tenant?.display_name, boot.result?.principal?.role_name]);
  const issued = await http(owner.prefix + '/v1/identity/api-keys', { method: 'POST',
    headers: { ...sessionHeaders, 'x-subkit-csrf': boot.result?.csrf_token ?? '' },
    body: { owner_kind: 'user', owner_id: boot.result?.principal?.id, name: 'Branding QA administrator' } });
  check('F-3 POST /v1/identity/api-keys', 201, issued.status);
  const key = issued.result.plaintext_key;
  const who = await http('/v1/identity/whoami', { key });
  check('F-4 GET /v1/identity/whoami role', [200, 'admin'], [who.status, who.result?.role_name]);
  // Independent second channel (AC-3): another admin user with its own key reads the branding.
  const readerUser = await http('/v1/identity/users', { method: 'POST', key, body: {
    email: 'qa2-reader@branding-qa.example', display_name: 'QA-2 independent reader', role: 'admin' } });
  const readerKey = (await http('/v1/identity/api-keys', { method: 'POST', key,
    body: { owner_kind: 'user', owner_id: readerUser.result?.id, name: 'QA-2 branding reader' } })).result?.plaintext_key;
  const readerWho = await http('/v1/identity/whoami', { key: readerKey });
  check('F-5 independent reader key', [200, true], [readerWho.status, readerWho.status === 200 && readerWho.result?.id !== who.result?.id]);

  // Harness lines 117-118: the initial branding is unconfigured, CLI and HTTP agree.
  const initial = branding(key, ['get']);
  const initialHttp = await http('/v1/tenant/branding', { key });
  check('E-1 initial branding (CLI get = GET /v1/tenant/branding, configured false)',
    { equal: true, configured: false },
    { equal: JSON.stringify(initial) === JSON.stringify(initialHttp.result), configured: initial.configured });

  // Harness lines 123-126: the persona saves the display name through the CLI.
  const name = 'Juniper Lab';
  const saved = branding(key, ['update', '-'], JSON.stringify({ revision: initial.revision, display_name: name,
    subtitle: 'Synthetic design lab', palette: 'teal', logos: { light: logo('light'), dark: logo('dark') } }));
  check('E-2 branding update response', { revision: initial.revision + 1, display_name: name, palette: 'teal', logos: { light: true, dark: true } },
    { revision: saved.revision, display_name: saved.display_name, palette: saved.palette, logos: saved.logos });
  // Harness line 127 plus the independent reader (AC-3).
  const readback = await http('/v1/tenant/branding', { key });
  const independent = await http('/v1/tenant/branding', { key: readerKey });
  const again = branding(key, ['get']);
  const same = value => JSON.stringify(value) === JSON.stringify(saved);
  check('E-3 readback equals saved (GET admin key, GET reader key, CLI get)',
    { admin: true, reader: true, cli: true },
    { admin: same(readback.result), reader: same(independent.result), cli: same(again) });

  // Harness lines 128-142: fresh light and dark Cockpit sessions show the saved name.
  const wordmarks = {};
  row.wordmarks = wordmarks;
  for (const theme of ['light', 'dark']) {
    const { page, context, prefix } = await cockpit(theme);
    const view = await page.evaluate(async path => {
      const r = await fetch(path);
      const x = await r.json().catch(() => null);
      return { status: r.status, tenantName: x?.tenant?.display_name ?? null, brandingName: x?.branding?.display_name ?? null };
    }, prefix + '/v1/cockpit/bootstrap');
    check('E-5 ' + theme + ' GET /v1/cockpit/bootstrap', 200, view.status);
    const observation = { tenantName: view.tenantName, brandingName: view.brandingName };
    wordmarks[theme] = observation;
    const startup = observeBrowserStartup(page, new URL(base).origin);
    await page.reload();
    const mark = page.getByTestId('cockpit-wordmark-name');
    await startup(() => mark.waitFor(), observation);
    const visible = (await mark.innerText()).trim();
    const shown = await mark.isVisible();
    Object.assign(observation, { visible, shown });
    await page.screenshot({ path: env.QA_RESULTS + '/wordmark-' + theme + '.jpg', type: 'jpeg', quality: 70 });
    await context.close();
  }
  // Both themes are observed before the verdict, so the evidence names each theme's wordmark.
  for (const theme of ['light', 'dark']) check('E-6 ' + theme + ' visible cockpit-wordmark-name',
    { text: saved.display_name, visible: true }, { text: wordmarks[theme].visible, visible: wordmarks[theme].shown });
  row.status = 'passed';
} catch (error) {
  if (error instanceof Deviation) row.status = row.deviation.row.startsWith('F-') ? 'inconclusive' : 'failed';
  else { row.status = 'inconclusive'; row.error = String(error.message).split('\n').slice(0, 6).join('\n').slice(0, 600); }
} finally {
  report.finished = now();
  report.verdict_before_log_check = row.status;
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
