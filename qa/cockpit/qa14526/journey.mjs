// QA-14526: runs the selected cockpit journeys on one server-mode Engine from the release pin and writes attempt.json
// (claimed HTTP calls, one attempt per journey) for the Engine-log check. Every effect is read back through a channel
// other than the one that caused it.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { cliLogoRequests, expected, ids, judgeActivatedSetting, judgeStaleLogo } from './cases.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS, runtime = env.QA_RUNTIME;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [], browserCalls = [];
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
  const bytes = Buffer.from(await res.arrayBuffer());
  let data = null;
  try { data = JSON.parse(bytes.toString('utf8')); } catch {}
  http.push({ method, path: path.split('?')[0], status: res.status });
  if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? ''));
  return { status: res.status, data, bytes };
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
async function launch() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : {}), args: ['--no-proxy-server'] });
  return browser;
}
/** Signs a person in to the Cockpit with an API key in a fresh browser context; the Cockpit's own /v1 calls are recorded. */
async function cockpit(key) {
  const context = await (await launch()).newContext({ locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', viewport: { width: 1280, height: 900 } });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base && url.pathname.startsWith('/v1/')) browserCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({ visible: true }).first();
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  return page;
}

let owner;
async function issueKey(ownerId, name) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}
/** A synthetic person, invited and redeemed over HTTP, with an API key of their own. */
async function invite(name, role) {
  const user = (await api('/v1/identity/users', { key: owner.api_key, method: 'POST', expect: 201, body: {
    email: name + '@example.test', display_name: name, role, invite: {},
  } })).data;
  secrets.push(user.invite?.plaintext_token);
  await api('/v1/identity/invites/redeem', { method: 'POST', expect: 200, body: { token: user.invite.plaintext_token } });
  return issueKey(user.id, name + ' independent readback');
}

// ---- Journey 1: an obsolete logo revision leaves the exported file alone ----------------------------------
const branding = '/v1/tenant/branding';
/** What a logo file or answer is: its hash and, for a PNG, the edges from its IHDR header. */
function image(bytes) {
  const png = bytes.length > 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  return { sha256: createHash('sha256').update(bytes).digest('hex'), png,
    width: png ? bytes.readUInt32BE(16) : null, height: png ? bytes.readUInt32BE(20) : null };
}
async function staleLogoJourney() {
  const o = {}, since = new Date().toISOString();
  const folder = runtime + '/qa14526-export', destination = folder + '/exported-logo.png';
  mkdirSync(folder + '/home', { recursive: true });
  fail(env.QA_CLI, 'QA_CLI (the signed release CLI) is not set');
  step('logo: accounts');
  const editor = await issueKey(owner.user_id, 'qa14526 logo editor');
  const member = await invite('qa14526-logo-reader', 'member');
  const publish = async (revision, fixture) => (await api(branding, { key: editor, method: 'PUT', expect: 200, body: {
    revision, display_name: null, subtitle: 'Synthetic logo revision', palette: 'teal', logos: {
      light: { operation: 'replace', mime_type: 'image/jpeg',
        content_base64: readFileSync(new URL('../../exploratory/branding/' + fixture + '.jpg', import.meta.url)).toString('base64') },
      dark: { operation: 'keep' } },
  } })).data.revision;
  const download = async revision => {
    const res = await api(branding + '/logo?theme=light&revision=' + revision, { key: member });
    return { status: res.status, ...(res.status === 200 ? image(res.bytes) : { code: res.data?.code ?? null }) };
  };
  const exportLogo = revision => {
    const child = spawnSync(env.QA_CLI, ['branding', 'logo', 'light', '--revision', String(revision), '--output', destination, '--json'], {
      cwd: folder, encoding: 'utf8', timeout: 30000,
      env: { PATH: env.PATH, HOME: folder + '/home', SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: editor, NO_COLOR: '1', NO_UPDATE_CHECK: '1' } });
    if (child.error) throw child.error;
    const words = value => value.replaceAll(folder, '<folder>').trim().slice(0, 500);
    return { exit: child.status, stdout: words(child.stdout), stderr: words(child.stderr) };
  };
  const local = () => existsSync(destination) ? image(readFileSync(destination)) : null;
  step('logo: publish and export the first logo');
  const first = (await api(branding, { key: editor, expect: 200 })).data.revision;
  const obsolete = await publish(first, 'light');
  o.originalHttp = await download(obsolete);
  o.originalCli = exportLogo(obsolete);
  o.before = local();
  step('logo: publish the second logo');
  o.revisions = { obsolete, current: await publish(obsolete, 'dark') };
  step('logo: export the obsolete revision to the same file');
  o.obsoleteCli = exportLogo(obsolete);
  o.afterObsolete = local();
  o.obsoleteHttp = await download(obsolete);
  step('logo: export the current revision');
  o.currentCli = exportLogo(o.revisions.current);
  o.currentLocal = local();
  o.currentHttp = await download(o.revisions.current);
  // The Engine writes its log while it answers; give the last line a moment.
  for (let i = 0; i < 20; i++) {
    o.cliStatuses = cliLogoRequests(readFileSync(runtime + '/engine.raw', 'utf8'), since);
    if (o.cliStatuses.length >= 3) break;
    await delay(250);
  }
  step('logo: installed Cockpit of the member');
  const page = await cockpit(member);
  // The workspace logo lives in the installed Cockpit; the browser rail holds the workspace switcher instead.
  const installation = await page.evaluate(async () => {
    const { csrf_token } = await (await fetch('/v1/cockpit/bootstrap')).json();
    const res = await fetch('/v1/cockpit/installations', { method: 'POST', headers: { 'content-type': 'application/json', 'x-subkit-csrf': csrf_token }, body: '{}' });
    return { status: res.status, url: (await res.json()).start_url };
  });
  fail(installation.status === 200, 'installing the Cockpit answered HTTP ' + installation.status);
  await page.goto(base + installation.url);
  await page.getByTestId('cockpit-wordmark-name').filter({ visible: true }).first().waitFor();
  const logo = page.getByTestId('cockpit-wordmark-icon').locator('img').filter({ visible: true }).first();
  const visible = await logo.waitFor().then(() => true, () => false);
  o.cockpit = { visible: false, revision: null, sha256: null };
  if (visible) {
    const shown = await logo.evaluate(async element => {
      await element.decode();
      const bytes = new Uint8Array(await (await fetch(element.currentSrc)).arrayBuffer());
      return { src: element.currentSrc, drawn: element.naturalWidth > 0, bytes: [...bytes] };
    });
    o.cockpit = { visible: shown.drawn, revision: Number(new URL(shown.src).searchParams.get('revision')), sha256: image(Buffer.from(shown.bytes)).sha256 };
  }
  await page.screenshot({ path: out + '/' + ids[0] + '.png' });
  save(ids[0] + '.observation.json', o);
  return judgeStaleLogo(o);
}

// ---- Journey 2: a setting activated in the Cockpit holds after a reload -----------------------------------
const setting = 'llm.context_1m';
async function activatedSettingJourney() {
  const o = {};
  step('setting: accounts');
  const administrator = await issueKey(owner.user_id, 'qa14526 settings administrator');
  const observer = await invite('qa14526-settings-observer', 'admin');
  const engine = async () => {
    const { value } = (await api('/v1/settings/' + setting, { key: observer, expect: 200 })).data;
    const state = (await api('/v1/settings/runtime', { key: observer, expect: 200 })).data;
    return { value, active: state.active_revision, saved: state.saved_revision };
  };
  step('setting: open it in the Cockpit');
  const page = await cockpit(administrator);
  const toggle = page.locator('[data-setting-path="' + setting + '"]').getByRole('switch');
  const shown = async () => (await toggle.getAttribute('aria-checked')) === 'true';
  await page.getByTestId('nav-settings').filter({ visible: true }).first().click();
  await page.getByTestId('settings-area-nav-expert').filter({ visible: true }).first().click();
  await page.getByTestId('settings-section-link-llm').filter({ visible: true }).first().click();
  await toggle.waitFor();
  o.before = { ...await engine(), shown: await shown() };
  step('setting: change, save and activate it');
  await toggle.click();
  await page.screenshot({ path: out + '/' + ids[1] + '-changed.png' });
  const answered = (method, path) => page.waitForResponse(res => res.request().method() === method && path.test(new URL(res.url()).pathname));
  const activation = /\/v1\/settings\/revisions\/(\d+)\/activate$/;
  const [patched, activated] = await Promise.all([
    answered('PATCH', /\/v1\/settings$/),
    // A refused save is followed by no activation; the verdict then names the save.
    answered('POST', activation).catch(() => null),
    page.getByTestId('settings-save').click(),
  ]);
  o.save = { patch: patched.status(), saved: patched.ok() ? (await patched.json()).saved_revision : null,
    activate: activated?.status() ?? null, activated: activated ? Number(new URL(activated.url()).pathname.match(activation)[1]) : null };
  step('setting: read the Engine');
  for (let i = 0; i < 30; i++) {
    o.after = await engine();
    if (o.after.value === true && o.after.active === o.save.saved) break;
    await delay(1000);
  }
  step('setting: reload the Cockpit');
  await page.getByTestId('settings-save').waitFor({ state: 'hidden' }).catch(() => {});
  await page.reload();
  await toggle.waitFor();
  o.reloaded = { shown: await shown() };
  o.final = await engine();
  await toggle.scrollIntoViewIfNeeded();
  await page.screenshot({ path: out + '/' + ids[1] + '.png' });
  save(ids[1] + '.observation.json', o);
  return judgeActivatedSetting(o);
}

const journeys = [staleLogoJourney, activatedSettingJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: [200, 201], body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14526-owner@example.test', tenant_name: 'Synthetic QA14526 workspace', llm_provider: 'mock', llm_api_key: 'mock',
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
    for (const context of browser?.contexts() ?? []) await context.close().catch(() => {});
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
save('browser-calls.json', { calls: browserCalls });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions: [], attempts, verdict_before_log_check: status });
