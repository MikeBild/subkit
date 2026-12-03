import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { isolatedEngineOrigin } from './isolated-engine-origin.mjs';
import { PIN } from '../../release-pin.mjs';

const { QA_BASE: base, QA_RUNTIME: runtime, QA_EVIDENCE: evidence } = process.env;

const engineFixture = await isolatedEngineOrigin(runtime, base);
const engineOrigin = engineFixture.origin;
const connectionPaths = new Set(['/v1/categories', '/v1/intake/default-category']);
const marker = randomUUID().slice(0, 8);
const category = 'field-notes-' + marker;
const excerpt = 'Élodie recorded the selected Zürich reading.';
const rest = 'A second article paragraph describes the calibrated sample and the next scheduled review.';
const report = { release: PIN.tag, planned: 1, results: [], stage: 'fixture setup',
  browserSurface: 'Released Manifest V3 extension, native Chrome keyboard command, released popup in its worker-opened tab' };
const server = createServer((req, res) => {
  const slug = req.url.slice(1);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (!['selection', 'new-category', 'whole-page', 'reconnect'].includes(slug)) {
    res.writeHead(404).end();
    return;
  }
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Clipper ${slug} ${marker}</title>
    <meta name="author" content="QA fixture author"><meta property="article:published_time" content="2024-10-15T09:30:00Z">
    <nav>Excluded navigation link</nav><main><article><h1>Clipper ${slug} ${marker}</h1>
    <p id="excerpt">${excerpt}</p><p>${rest} Read the <a href="/reference">fixture reference</a> before filing the record.</p>
    </article></main><aside>Excluded recommendations panel</aside></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const fixtureBase = 'http://127.0.0.1:' + server.address().port;
let operator, context, readerBrowser;
// Evidence quality rule 1: every operation the journey claims is recorded with its
// route, status and client-side time window, then matched against the timestamped
// Engine log by check-engine-log.py.
report.window = { started_at: new Date().toISOString() };
report.engineClaims = [];
const claim = (surface, operation, method, path, status, started) => report.engineClaims.push({
  surface, operation, method, path, status, started_at: started, finished_at: new Date().toISOString() });
// Browser-side operations the journey asserts, per surface.
const CLAIMED = [
  { surface: 'clipper-options', method: 'GET', path: /^\/v1\/(?:categories|intake\/default-category)$/, operation: 'connection check' },
  { surface: 'clipper-popup', method: 'POST', path: /^\/v1\/intake\//, operation: 'collect clip' },
  { surface: 'cockpit', method: 'GET', path: /^\/v1\/intake\/items(?:\/[^/]+)?$/, operation: 'curator reads item' },
  { surface: 'cockpit', method: 'POST', path: /^\/v1\/intake\/proposals\/[^/]+\/confirm$/, operation: 'curator confirms proposal' },
];
function traceClaims(page, surface, origin) {
  const started = new Map();
  page.on('request', request => started.set(request, new Date().toISOString()));
  page.on('response', response => {
    const request = response.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return;
    const rule = CLAIMED.find(entry => entry.surface === surface && entry.method === request.method()
      && entry.path.test(url.pathname));
    if (rule) claim(surface, rule.operation, request.method(), url.pathname, response.status(),
      started.get(request) ?? report.window.started_at);
  });
}

async function api(path, expected, options = {}) {
  const { method = 'GET', key = operator, body, operation } = options;
  const started = new Date().toISOString();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body) });
  if (operation) claim('http', operation, method, path.split('?')[0], response.status, started);
  assert.equal(response.status, expected, method + ' ' + path);
  return response.json();
}
async function loginKey(userId, name, scopes) {
  return (await api('/v1/identity/api-keys', 201, { method: 'POST', body: {
    owner_kind: 'user', owner_id: userId, name, scopes,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  } })).plaintext_key;
}
const shot = (page, name) => page.screenshot({ path: evidence + '/' + name + '.png',
  mask: [page.locator('input[type=password]')] });
const save = () => writeFileSync(evidence + '/receipts.json', JSON.stringify(report, null, 2) + '\n');

async function observeOptionalHostPrompt(attempt, observeOnly = false) {
  try {
    const raw = execFileSync(
      '/usr/bin/python3',
      ['qa/exploratory/clipper-hosted/approve_optional_host_permission.py', engineOrigin, evidence, String(attempt), ...(observeOnly ? ['--observe-only'] : [])],
      { timeout: 7000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const receipt = JSON.parse(raw);
    // The helper intentionally returns only structural prompt facts and a cropped
    // prompt image name; credentials, raw labels and desktop-wide frames are absent.
    return receipt;
  } catch (error) {
    return { backend: 'atspi', status: 'helper_failed', clicked: false, reason: error.code ?? error.name };
  }
}

try {
  const bootstrap = await api('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'reader@clipper.example.test',
    tenant_name: 'Synthetic hosted clipper QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  operator = bootstrap.api_key;
  const collector = await api('/v1/identity/users', 201, { method: 'POST', body: {
    email: 'collector@clipper.example.test', display_name: 'Collector', role: 'member', invite: {},
  } });
  await api('/v1/identity/invites/redeem', 200, { method: 'POST', key: null, body: { token: collector.invite.plaintext_token } });
  assert.notEqual(collector.id, bootstrap.user_id);
  const clipKey = await loginKey(collector.id, 'Web Clipper', ['intake:read', 'intake:write']);
  const readerKey = await loginKey(bootstrap.user_id, 'Cockpit curator');
  const observer = await api('/v1/identity/users', 201, { method: 'POST', body: {
    email: 'observer@clipper.example.test', display_name: 'Independent observer', role: 'member', invite: {},
  } });
  await api('/v1/identity/invites/redeem', 200, {method:'POST',key:null,body:{token:observer.invite.plaintext_token}});
  const observerKey=await loginKey(observer.id,'Observer readback');

  report.stage = 'install released extension';
  context = await chromium.launchPersistentContext(runtime + '/chromium-profile', {
    channel: 'chromium', headless: false, ignoreDefaultArgs: ['--disable-extensions'],
    env: engineFixture.browser.env,
    args: [...engineFixture.browser.args, '--load-extension=' + runtime + '/extension', '--window-size=1200,850', '--lang=en-US', '--force-renderer-accessibility'],
  });
  report.stage = 'verify native browser accessibility';
  execFileSync('/usr/bin/python3', [
    'qa/exploratory/clipper-hosted/native-browser-preflight.py', evidence + '/native-browser-preflight.json',
  ], { timeout: 15000 });
  report.stage = 'verify released extension';
  const health = await context.pages()[0].goto(engineOrigin + '/ready');
  assert.equal(health?.status(), 200, 'Chromium must trust the fixture TLS endpoint');
  report.fixtureOrigin = { origin: engineOrigin, listeners: engineFixture.verify(), rejectedForeignIpv6Ports: engineFixture.rejectedForeignIpv6Ports, chromiumReadyStatus: health.status() };
  const worker = context.serviceWorkers().find(w => w.url().endsWith('/service-worker.js'))
    ?? await context.waitForEvent('serviceworker', { predicate: w => w.url().endsWith('/service-worker.js'), timeout: 15000 });
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  const extensionUrl = worker.url().split('/').slice(0, 3).join('/');
  assert.equal(manifest.name, 'SubKit Clipper');
  assert.equal(manifest.version, report.release.slice(1));
  report.browser = { version: context.browser().version(), extensionVersion: manifest.version, manifestVersion: manifest.manifest_version };
  // The released content script answers capture messages with a returned Promise,
  // which Chromium delivers only from 148 on (MikeBild/subkit#707). Fail closed below it.
  report.browser.minimumMajor = 148;
  report.stage = 'verify browser supports Promise message responses';
  assert.ok(Number(report.browser.version.split('.')[0]) >= report.browser.minimumMajor,
    'Browser below Chromium 148 cannot exercise the released capture path');

  report.stage = 'verify synthetic collector permissions independently';
  const [, preference] = await Promise.all([
    api('/v1/categories', 200, { key: clipKey }),
    api('/v1/intake/default-category', 200, { key: clipKey }),
  ]);
  assert.equal(preference.can_collect, true);
  report.collectorPreflight = { origin: engineOrigin, categoriesStatus: 200, preferenceStatus: 200, canCollect: true };

  const options = await context.newPage();
  const pending = [];
  let observation;
  function connectionRecord(request, event) {
    const url = new URL(request.url());
    if (url.origin !== engineOrigin || !connectionPaths.has(url.pathname)) return null;
    const trace = { event, method: request.method(), path: url.pathname };
    observation?.network.push(trace);
    return trace;
  }
  traceClaims(options, 'clipper-options', engineOrigin);
  options.on('request', request => connectionRecord(request, 'request'));
  options.on('requestfailed', request => {
    const trace = connectionRecord(request, 'failed');
    if (trace) trace.networkError = request.failure()?.errorText;
  });
  options.on('response', response => {
    const trace = connectionRecord(response.request(), 'response');
    if (!trace) return;
    trace.status = response.status();
    pending.push(Promise.all([
      response.headerValue('access-control-allow-origin'),
      response.headerValue('access-control-allow-headers'),
    ]).then(([origin, headers]) => Object.assign(trace, { corsAllowOrigin: origin, corsAllowHeaders: headers })));
  });
  options.on('pageerror', error => observation?.errors.push({ type: 'pageerror', name: error.name }));
  options.on('console', message => {
    if (/CORS policy|access-control-allow-origin/i.test(message.text())) {
      observation?.errors.push({ type: 'cors-console' });
    }
  });
  // The fresh profile reads install-config asynchronously before populating fields.
  await Promise.all([
    options.waitForResponse(response => response.url() === extensionUrl + '/install-config.json'),
    options.goto(extensionUrl + '/options.html'),
  ]);
  await options.evaluate(() => {
    const form = document.querySelector('#settings-form');
    form.dataset.qaSubmits = '0';
    form.addEventListener('submit', event => {
      form.dataset.qaTrustedSubmit = String(event.isTrusted);
      form.dataset.qaActiveGesture = String(navigator.userActivation.isActive);
      form.dataset.qaSubmits = String(Number(form.dataset.qaSubmits) + 1);
    }, { capture: true });
  });

  async function connectionState() {
    return options.evaluate(async origin => {
      const form = document.querySelector('#settings-form');
      const status = document.querySelector('#status');
      const local = await chrome.storage.local.get('settings');
      const session = await chrome.storage.session.get('apiKey');
      let grant = null;
      let grantCheckError;
      try {
        grant = await chrome.permissions.contains({ origins: [origin + '/*'] });
      } catch (error) {
        grantCheckError = error.name;
      }
      return {
        submits: Number(form.dataset.qaSubmits),
        trustedSubmit: form.dataset.qaTrustedSubmit === 'true',
        activeGesture: form.dataset.qaActiveGesture === 'true',
        formValid: [...form.elements].every(field => !field.validity || field.validity.valid),
        engineInputMatches: document.querySelector('#engine-url').value === origin,
        keyInputPresent: Boolean(document.querySelector('#api-key').value),
        grant, grantCheckError,
        savedEngineMatches: local.settings?.engineUrl === origin,
        sessionKeyPresent: Boolean(session.apiKey),
        localKeyPresent: Boolean(local.settings?.apiKey),
        status: status.textContent?.trim(),
      };
    }, engineOrigin);
  }

  async function connect(key, expectError, label) {
    observation = { step: label, network: [], errors: [], nativeAllowClicks: 0, nativePromptAttempts: [] };
    (report.connections ??= []).push(observation);
    await options.bringToFront();
    await options.locator('#language').selectOption('en');
    await options.locator('#engine-url').fill(engineOrigin);
    await options.locator('#api-key').fill(key);
    observation.before = await connectionState();
    assert.ok(observation.before.formValid && observation.before.engineInputMatches && observation.before.keyInputPresent,
      'Connection form lost the fixture URL or credential before submission');
    if (observation.before.grant === false) {
      engineFixture.verify();
      observation.nativeBeforeSubmit = await observeOptionalHostPrompt(0, true);
      save();
      assert.ok(observation.nativeBeforeSubmit.chromeApplications > 0,
        'Chrome native accessibility unavailable before connection; permission prompt cannot be verified');
    }
    await options.locator('button[type=submit]').click();
    // This is a browser-page image with its password field masked. A matching,
    // cropped native-prompt capture is written only by the scoped AT-SPI observer.
    await shot(options, label + '-submitted');
    const end = Date.now() + 18000;
    let confirmed = false;
    let nextNativePromptProbeAt = 0;
    try {
      while (Date.now() < end) {
        observation.after = await connectionState();
        const state = observation.after;
        const expectedStatus = expectError ? /invalid or expired/i : /connection checked.*collection permission confirmed/i;
        if (state.submits > observation.before.submits && expectedStatus.test(state.status)) {
          confirmed = true;
          break;
        }
        if (
          state.grant === false && state.trustedSubmit && state.activeGesture &&
          observation.nativeAllowClicks === 0 &&
          state.submits > observation.before.submits &&
          observation.nativePromptAttempts.length < 8 &&
          Date.now() >= nextNativePromptProbeAt
        ) {
          nextNativePromptProbeAt = Date.now() + 1_500;
          engineFixture.verify();
          const receipt = await observeOptionalHostPrompt(observation.nativePromptAttempts.length + 1);
          observation.nativePromptAttempts.push(receipt);
          if (receipt.clicked === true) observation.nativeAllowClicks++;
        }
        await delay(350);
      }
      assert.ok(confirmed, 'Connection result was unconfirmed; see the connection observations');
      assert.ok(observation.after.trustedSubmit && observation.after.activeGesture,
        'Options submission did not have a trusted active gesture');
      if (!expectError) {
        assert.ok(observation.after.grant && observation.after.sessionKeyPresent && observation.after.savedEngineMatches);
        if (!observation.before.grant) assert.equal(observation.nativeAllowClicks, 1);
      }
      return observation.after.status;
    } finally {
      await Promise.allSettled(pending.splice(0));
      await shot(options, confirmed ? label : label + '-unconfirmed');
      save();
    }
  }
  report.stage = 'connect using released options and native permission prompt';
  report.initialConnection = await connect(clipKey, false, 'settings-initial-connection');

  report.stage = 'sign in to Cockpit as a separate reader';
  readerBrowser = await chromium.launch({ channel: 'chromium' });
  const reader = await readerBrowser.newPage({ locale: 'en-US' });
  traceClaims(reader, 'cockpit', new URL(base).origin);
  await reader.goto(base);
  await reader.getByTestId('auth-provider-api-key').click();
  const field = reader.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(readerKey);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await reader.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await reader.evaluate(async () => (await fetch('/v1/cockpit/bootstrap')).status), 200);
  const skip = reader.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) await skip.click();

  async function collect({ slug, selection = false, note, choose, reconnect }) {
    const item = { goal: slug, status: 'running' };
    let popup;
    report.results.push(item);
    report.stage = slug;
    try {
      const source = fixtureBase + '/' + slug;
      const title = 'Clipper ' + slug + ' ' + marker;
      if (reconnect) {
        item.beforeCorrection = await connect('synthetic-invalid-clipper-key', true, 'settings-invalid-key');
        item.afterCorrection = await connect(clipKey, false, 'settings-corrected-key');
      }
      const fixturePage = await context.newPage();
      await fixturePage.goto(source);
      if (selection) {
        const chosenText = await fixturePage.locator('#excerpt').evaluate(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const selected = getSelection();
          selected.removeAllRanges();
          selected.addRange(range);
          return selected.toString();
        });
        assert.equal(chosenText, excerpt);
      }
      const command = await worker.evaluate(async () => (await chrome.commands.getAll())
        .find(entry => entry.name === 'capture-current-page')?.shortcut);
      assert.match(command ?? '', /^(?:Alt\+Shift|Shift\+Alt)\+K$/i, 'released Chrome capture command must be assigned');
      await fixturePage.bringToFront();
      const windows=execFileSync('xdotool',['search','--onlyvisible','--name',title],{encoding:'utf8',timeout:3000})
        .trim().split(/\s+/);
      assert.equal(windows.length,1,'select the unique visible Chrome fixture window');
      // A real desktop activates the window through its window manager; the
      // released worker resolves the target as the active tab of the last
      // focused Chrome window, so that window must be the fixture's.
      item.focus = { windowManager: Boolean(process.env.QA_X_WINDOW_MANAGER) };
      try {
        execFileSync('xdotool',['windowactivate','--sync',windows[0]],{timeout:3000,stdio:'ignore'});
        item.focus.method = 'windowactivate';
      } catch {
        execFileSync('xdotool',['windowfocus','--sync',windows[0]],{timeout:3000});
        item.focus.method = 'windowfocus';
      }
      // Diagnostics only: never abort before the native shortcut is pressed.
      const activeTarget = () => worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        return tab ? { id: tab.id, windowId: tab.windowId } : null;
      });
      try {
        const cdp = await context.newCDPSession(fixturePage);
        const { windowId: fixtureWindow } = await cdp.send('Browser.getWindowForTarget');
        await cdp.detach();
        item.focus.fixtureWindowId = fixtureWindow;
        item.focus.activeBefore = await activeTarget();
        if (item.focus.activeBefore?.windowId !== fixtureWindow) {
          // Setup only: the equivalent of the user clicking into the page window.
          await worker.evaluate(async id => { await chrome.windows.update(id, { focused: true }); }, fixtureWindow);
          await delay(300);
          item.focus.extensionWindowFocusFallback = true;
          item.focus.activeAfterFallback = await activeTarget();
        }
      } catch (error) {
        item.focus.diagnosticError = String(error.message).split('\n')[0];
      }
      const created=context.waitForEvent('page',{timeout:10000});
      execFileSync('xdotool',['key','--clearmodifiers','alt+shift+k'],{timeout:3000});
      popup=await created;
      traceClaims(popup, 'clipper-popup', engineOrigin);
      await popup.waitForURL(url=>url.href.startsWith(extensionUrl+'/popup.html'),{timeout:10000});
      item.capture={method:'native browser shortcut',serviceWorker:true,selection,shortcut:command};
      await popup.locator('#save').waitFor({ timeout: 10000 });
      await popup.waitForFunction(() => !document.querySelector('#save').disabled);
      assert.equal(await popup.locator('#title').inputValue(), title);
      const preview = await popup.locator('#content').inputValue();
      assert.ok(preview.includes(excerpt));
      if (selection) assert.equal(preview.trim(), excerpt);
      else {
        assert.ok(preview.includes(rest));
        assert.ok(preview.includes(fixtureBase + '/reference'));
        assert.ok(!preview.includes('Excluded navigation') && !preview.includes('Excluded recommendations'));
      }
      const picker = popup.locator('#category');
      const defaultCategory = await picker.inputValue();
      if (choose === 'new') {
        await picker.selectOption('__new__');
        await popup.locator('#category-name').fill(category);
      } else if (choose === 'existing') {
        assert.notEqual(defaultCategory, category);
        await picker.selectOption(category);
      } else {
        assert.equal(defaultCategory, 'inbox');
      }
      if (note) await popup.locator('#note').fill(note);
      await shot(popup, slug + '-preview');
      await popup.locator('#save').click();
      await popup.locator('#saved-clip').waitFor({ timeout: 15000 });
      item.submitted = true;
      await shot(popup, slug + '-collected');

      const stored = await reader.evaluate(async ({ title }) => {
        const list = await (await fetch('/v1/intake/items')).json();
        const matching = list.items.filter(x => x.title === title);
        if (matching.length !== 1) return { count: matching.length };
        const detail = await (await fetch('/v1/intake/items/' + matching[0].id)).json();
        return { count: 1, id: detail.id, body: detail.body, category: detail.category,
          title: detail.title, note: detail.note, state: detail.state, source: detail.original_snapshot.source_url,
          sourceAuthor: detail.original_snapshot.source_author, publishedAt: detail.original_snapshot.published_at,
          origin: detail.original_snapshot.origin, collectorId: detail.collected_by.id };
      }, { title });
      assert.equal(stored.count, 1);
      assert.equal(stored.title, title);
      assert.equal(stored.state, 'collected');
      assert.equal(stored.source, source);
      assert.equal(stored.collectorId, collector.id);
      if (!selection) {
        assert.equal(stored.sourceAuthor, 'QA fixture author');
        assert.ok(stored.publishedAt?.startsWith('2024-10-15'));
      }
      assert.equal(stored.body.trim(), preview.trim());
      assert.equal(stored.category, choose ? category : 'inbox');
      if (note) assert.equal(stored.note, note);
      await reader.goto(base + '/cockpit/intake/' + stored.id);
      await reader.getByText(excerpt, { exact: selection }).first().waitFor({ timeout: 10000 });
      // The released item page shows the source as the "Address" fact and keeps the
      // "Open original page" link inside the item menu
      // (apps/cockpit/src/features/knowledge/inbox.tsx L820-L828, L957 at f42b9ea).
      // At 1280x720 the side panel is collapsed. Open it like a user (header toggle,
      // aria-expanded) and select its Details tab (side-panel.tsx L215-L230, L602).
      const sideToggle = reader.getByTestId('side-panel-toggle');
      if (await sideToggle.getAttribute('aria-expanded') !== 'true') await sideToggle.click();
      await reader.getByTestId('side-panel-tab-details').click();
      await reader.getByTestId('kn-facts').getByText(source, { exact: true }).waitFor({ timeout: 10000 });
      await shot(reader, slug + '-curator-address');
      // The collector's note is verified through the independent HTTP readback above.
      // The released item page has no note rendering (inbox.tsx at f42b9ea) and the
      // guide (web-clipper.en.md L107) promises no curator display, so its Cockpit
      // visibility is recorded as an observation, not asserted.
      if (note) item.cockpitShowsNote = await reader.getByText(note, { exact: true }).count() > 0;
      const session=await reader.evaluate(async()=> (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id);
      assert.equal(session,bootstrap.user_id);
      item.receiver=stored;
      item.preselectedCategory=defaultCategory;
      await shot(reader, slug + '-curator-original');

      const search=async()=> (await api('/v1/knowledge-sources/search?q='+encodeURIComponent(title),200,{key:observerKey,operation:'observer searches knowledge'}))
        .hits.filter(hit=>hit.source_name===title);
      assert.equal((await search()).length,0);
      item.promotion={searchBefore:0,proposalSetup:'released API prepares a deterministic proposal from the actual clip'};
      const proposed=await api('/v1/intake/proposals',201,{method:'POST',key:readerKey,operation:'prepare proposal (API)',body:{
        item_ids:[stored.id],title,body:stored.body,target:{name:title},
      }});
      const proposalPath='/v1/intake/proposals/'+proposed.id;
      await reader.goto(base+'/cockpit/intake/'+stored.id+'?tab=review&proposal='+proposed.id);
      const card=reader.getByTestId('intake-proposal-'+proposed.id);
      await card.getByText(excerpt,{exact:true}).first().waitFor();
      await shot(reader,slug+'-curator-review');
      const action='intake-proposal-'+proposed.id+'-confirm';
      await reader.getByTestId(action).click();
      const [confirmation]=await Promise.all([
        reader.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname===proposalPath+'/confirm'),
        reader.getByTestId(action+'-dialog-confirm').click(),
      ]);
      item.promotion.confirmationHttp=confirmation.status();
      assert.equal(confirmation.status(),200);
      const confirmed=await api(proposalPath,200,{key:observerKey,operation:'observer reads proposal'});
      assert.equal(confirmed.status,'confirmed');
      const knowledge=await api('/v1/knowledge-sources/'+confirmed.confirmed_target_id+'/content',200,{key:observerKey,operation:'observer reads knowledge'});
      const hits=await search();
      assert.equal(hits.length,1);
      assert.equal(hits[0].knowledge_source_id,confirmed.confirmed_target_id);
      assert.equal(knowledge.documents.map(x=>x.content).join('\n').trim(),excerpt);
      Object.assign(item.promotion,{observerMatches:true,searchAfter:hits.length,sourceId:confirmed.confirmed_target_id});
      await reader.goto(base+'/cockpit/intake/'+stored.id+'?tab=history');
      // History rows render "Confirmed" plus an optional " · title" (inbox.tsx L925-L926).
      await reader.getByText(/^Confirmed(?: · .*)?$/).first().waitFor();
      await shot(reader,slug+'-confirmed-history');
      item.status = 'passed';
    } catch (error) {
      item.status = 'failed';
      item.error = String(error.message).split('\n')[0];
      // Synthetic fixture values only: keep the failing harness line and the
      // compared values so a deviation can be judged without a rerun.
      item.failedAt = String(error.stack ?? '').split('\n').find(line => line.includes('journey.mjs:'))
        ?.replace(/^.*journey\.mjs:/, 'journey.mjs:').replace(/\)$/, '');
      if (error.code === 'ERR_ASSERTION') {
        item.assertion = { operator: error.operator,
          actual: JSON.stringify(error.actual)?.slice(0, 600), expected: JSON.stringify(error.expected)?.slice(0, 600) };
      }
      if (popup && !popup.isClosed()) {
        await shot(popup, slug + '-failure-popup').catch(() => {});
        // The worker opens popup.html?tab=<id> only after its own capture failed.
        const failedTab = new URL(popup.url()).searchParams.get('tab');
        item.popupOpenedAfterWorkerCaptureFailure = failedTab !== null;
        if (failedTab !== null) {
          item.workerTargetTab = await worker.evaluate(async ({ id, source }) => {
            try {
              const tab = await chrome.tabs.get(Number(id));
              // url is visible only with an activeTab grant on that tab.
              return { id: tab.id, windowId: tab.windowId, urlVisible: typeof tab.url === 'string',
                isFixtureSource: tab.url === source, isExtensionPage: tab.url?.startsWith(chrome.runtime.getURL('')) ?? null };
            } catch (error) { return { id: Number(id), error: error.message }; }
          }, { id: failedTab, source: fixtureBase + '/' + slug }).catch(error => ({ error: error.message }));
        }
      }
      if (item.submitted) await shot(reader, slug + '-failure-curator').catch(() => {});
      item.workerCaptureError = await worker.evaluate(async () =>
        (await chrome.storage.local.get('captureError')).captureError?.message ?? null).catch(() => 'unreadable');
      item.classification='unclassified_journey_failure';
      if (!item.submitted && item.focus && item.focus.diagnosticError === undefined
          && item.focus.activeBefore?.windowId !== item.focus.fixtureWindowId
          && item.focus.activeAfterFallback?.windowId !== item.focus.fixtureWindowId) {
        // The shortcut target window could not be established: setup block, not a product result.
        item.status = 'blocked';
        item.classification = 'harness_or_setup_block';
      }
    } finally {
      save();
    }
  }
  await collect({slug:'selection',selection:true,choose:'new',note:'Keep this for the synthetic audit.'});
  report.status = report.results.length === report.planned && report.results.every(item => item.status === 'passed') ? 'passed'
    : report.results.some(item => item.status === 'failed') ? 'failed' : 'blocked';
} catch (error) {
  report.status = 'blocked';
  report.classification='harness_or_setup_block';
  report.error = String(error.message).split('\n')[0];
} finally {
  report.window.finished_at = new Date().toISOString();
  await readerBrowser?.close();
  await context?.close();
  await engineFixture.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  save();
}
console.log(JSON.stringify({ status: report.status, stage: report.stage, outcomes: report.results.map(item => [item.goal, item.status]) }));
process.exitCode = report.status === 'passed' ? 0 : 1;
