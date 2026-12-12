import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export const isolatedCase = 'cockpit-source-view-query-isolated-first-navigation';
const now = () => new Date().toISOString();
const collection = page => page.locator('[data-slot="collection"]');
const names = page => collection(page).locator('li button span[title]').allInnerTexts();

async function monitor(page, report, phase, origin) {
  const network = await page.context().newCDPSession(page);
  const requests = new Map();
  // Chrome may deliver responseReceivedExtraInfo before requestWillBeSent; keep it until the request is known.
  const early = new Map();
  network.on('Network.requestWillBeSent', event => {
    requests.set(event.requestId, event);
    const pending = early.get(event.requestId);
    if (pending) { early.delete(event.requestId); record(pending); }
  });
  // ExtraInfo carries the wire status (304 on revalidation); Playwright exposes 200.
  // Cache-only responses have no wire event and must not require an Engine log.
  network.on('Network.responseReceivedExtraInfo', event => {
    if (!requests.has(event.requestId)) early.set(event.requestId, event);
    else record(event);
  });
  function record(event) {
    const request = requests.get(event.requestId);
    if (new URL(request.request.url).origin !== origin) return;
    const retry = Object.entries(event.headers).find(([name]) => name.toLowerCase() === 'retry-after');
    report.http.push({ at: now(), phase, path: new URL(request.request.url).pathname,
      method: request.request.method, status: event.statusCode, resourceType: request.type,
      retryAfter: retry?.[1] ?? null, requestId: event.requestId, started: request.wallTime });
  }
  await network.send('Network.enable');
  page.on('response', response => {
    const request = response.request();
    (report.browserHttp ??= []).push({ at: now(), phase, path: new URL(response.url()).pathname,
      method: request.method(), status: response.status(), resourceType: request.resourceType(),
      retryAfter: response.headers()['retry-after'] ?? null, timing: request.timing() });
  });
  page.on('requestfailed', request => {
    (report.requestFailures ??= []).push({ at: now(), phase, url: request.url(), error: request.failure()?.errorText });
  });
  page.on('pageerror', error => (report.pageErrors ??= []).push({ at: now(), phase, error: error.message }));
  return network;
}

// No readiness helper that reloads: the observation must stand on its first document.
export async function measureFirstNavigation({ page, copiedUrl, expectedName, report, observation, screenshot, timeout = 10000 }) {
  observation.started = now();
  observation.copiedUrl = copiedUrl;
  const network = await monitor(page, report, 'measurement', new URL(copiedUrl).origin);
  await network.send('Page.enable');
  observation.documents = [];
  const onDocument = ({ frame }) => {
    if (!frame.parentId) observation.documents.push({ at: now(), url: frame.url, loaderId: frame.loaderId });
  };
  network.on('Page.frameNavigated', onDocument);
  try {
    const response = await page.goto(copiedUrl, { waitUntil: 'load', timeout });
    observation.documentStatus = response?.status();
    observation.url = page.url();
    await collection(page).getByRole('button', { name: expectedName, exact: true }).waitFor({ timeout });
    observation.query = await collection(page).getByRole('searchbox').inputValue();
    observation.shown = await names(page);
    assert.equal(observation.documentStatus, 200);
    assert.equal(page.url(), copiedUrl);
    assert.equal(observation.query, 'Raw source');
    assert.deepEqual(observation.shown, [expectedName]);
    assert.equal(report.http.filter(x => x.phase === 'measurement' && x.status === 429).length, 0, 'First navigation received 429');
  } finally {
    try {
      await screenshot();
      observation.screenshotCaptured = true;
    } finally {
      network.off('Page.frameNavigated', onDocument);
      observation.finished = now();
      observation.url = page.url();
      observation.reloads = Math.max(0, observation.documents.length - 1);
    }
  }
  assert.equal(observation.documents.length, 1, 'Expected one main-frame document through the first screenshot');
  assert.equal(observation.url, copiedUrl);
}

export async function runIsolated(env) {
  const base = env.QA_BASE, out = env.QA_RESULTS;
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const reservation = JSON.parse(readFileSync(out + '/reservation.json', 'utf8'));
  assert.deepEqual(reservation.selectedCases, [isolatedCase], 'Run the isolated comparison alone');
  const statePath = env.QA_RUNTIME + '/source-comparison-private.json';
  const preparing = env.QA_SOURCE_PHASE === 'prepare';
  assert.ok(preparing || env.QA_SOURCE_PHASE === 'measure');
  let state = preparing ? {} : JSON.parse(readFileSync(statePath, 'utf8'));
  const report = preparing ? { started: now(), http: [], attempts: [], surface: 'Isolated copied query first navigation' }
    : JSON.parse(readFileSync(out + '/attempt.json', 'utf8'));
  const phase = preparing ? 'preparation' : 'measurement';
  let browser;
  const api = async (path, method = 'GET', body, key) => {
    const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000), headers: {
      ...(key ? { authorization: 'Bearer ' + key } : { cookie: state.cookie ?? '', origin: base, 'x-subkit-csrf': state.csrf ?? '' }),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(path === '/v1/identity/local-session' ? { 'x-subkit-launch-secret': readFileSync(env.QA_LOCAL_LAUNCH, 'utf8').trim() } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    report.http.push({ at: now(), phase, path, method, status: response.status });
    assert.ok(response.ok, `${method} ${path}: ${response.status}`);
    return { data: await response.json(), response };
  };
  const row = { id: isolatedCase, expected: reservation.goals[isolatedCase], contract: reservation.doc_proof[isolatedCase], status: 'inconclusive' };
  try {
    if (preparing) {
      const local = await api('/v1/identity/local-session', 'POST', {
        device_id: '02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label: 'Isolated query comparison', owner: { name: 'Fixture owner' },
      });
      state.prefix = '/cockpit/i/' + local.data.installation_id;
      state.cookie = local.response.headers.getSetCookie()[0].split(';')[0];
      state.csrf = (await api(state.prefix + '/api/v1/cockpit/bootstrap')).data.csrf_token;
      state.actor = (await api(state.prefix + '/api/v1/identity/whoami')).data.id;
      const keyFor = async id => (await api(state.prefix + '/api/v1/identity/api-keys', 'POST', {
        owner_kind: 'user', owner_id: id, name: 'Isolated query comparison',
      })).data.plaintext_key;
      const author = await keyFor(state.actor);
      const member = (await api(state.prefix + '/api/v1/identity/users', 'POST', {
        email: 'isolated-query-reader@example.test', display_name: 'Independent reader', role: 'member', invite: {},
      })).data;
      await api('/v1/identity/invites/redeem', 'POST', { token: member.invite.plaintext_token });
      state.reader = await keyFor(member.id);
      state.member = member.id;
      for (const [slug, name] of [['raw-source-fixture', 'Raw source fixture'], ['query-control', 'Unrelated control']]) {
        const source = (await api('/v1/knowledge-sources/inline', 'POST', { slug, name, content: 'Synthetic comparison content.' }, author)).data;
        if (slug === 'raw-source-fixture') state.raw = source;
        else state.control = source;
      }
    }
    const actor = (await api(state.prefix + '/api/v1/identity/whoami')).data;
    assert.equal(actor.id, state.actor);
    const member = (await api('/v1/identity/whoami', 'GET', undefined, state.reader)).data;
    assert.equal(member.id, state.member);
    const inventory = (await api('/v1/knowledge-sources', 'GET', undefined, state.reader)).data.items;
    assert.ok(inventory.some(x => x.id === state.control.id));
    assert.deepEqual(inventory.filter(x => x.name.toLowerCase().includes('raw source')).map(x => x.id), [state.raw.id]);
    assert.equal((await api('/v1/knowledge-sources/' + state.raw.id, 'GET', undefined, state.reader)).data.name, state.raw.name);
    report[phase + 'Independent'] = { at: now(), actor: actor.id, member: member.id, inventory: inventory.map(x => ({ id: x.id, name: x.name })) };
    const { chromium } = createRequire(import.meta.url)('playwright');
    browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE || '/usr/bin/chromium', args: ['--no-sandbox'] });
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
    const [name, ...value] = state.cookie.split('=');
    await context.addCookies([{ name, value: value.join('='), url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    if (preparing) {
      await monitor(page, report, phase, new URL(base).origin);
      await page.goto(base + state.prefix + '/knowledge');
      const skip = page.getByTestId('setup-skip');
      await skip.or(collection(page).getByRole('searchbox')).first().waitFor();
      if (await skip.isVisible()) await skip.click();
      await collection(page).getByRole('button', { name: state.raw.name, exact: true }).waitFor();
      await collection(page).getByRole('searchbox').fill('Raw source');
      await page.waitForURL(url => url.searchParams.get('q') === 'Raw source');
      state.copiedUrl = page.url();
      assert.equal(new URL(state.copiedUrl).pathname, state.prefix + '/knowledge');
      assert.deepEqual(await names(page), [state.raw.name]);
      report.preparation = { copiedUrl: state.copiedUrl, finished: now() };
      writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 });
    } else {
      report.attempts.push(row);
      row.actual = {};
      row.evidence = ['isolated-first-view.jpg'];
      await measureFirstNavigation({ page, copiedUrl: state.copiedUrl, expectedName: state.raw.name, report, observation: row.actual,
        screenshot: () => page.screenshot({ path: out + '/isolated-first-view.jpg', type: 'jpeg', quality: 70 }) });
      row.status = 'passed';
    }
  } catch (error) {
    row.error = String(error.message);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
    if (!report.attempts.includes(row)) report.attempts.push(row);
    if (preparing) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    report.finished = now();
    report.verdict_before_log_check = preparing ? 'inconclusive' : row.status;
    writeFileSync(out + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
  }
}
