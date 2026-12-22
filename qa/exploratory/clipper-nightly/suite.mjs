// Nightly Web Clipper suite: documented end-user journeys against the released
// Manifest V3 extension and the released Engine, on a disposable Linux runner.
//
// Every journey quotes the user guide sentence it tests (web-clipper.en.md at the
// release commit), drives the real extension UI (native shortcut, native context
// menu, popup tab, options page, native permission prompt), reads the effect back
// over Engine HTTP as a separate administrator, and records each Engine call it
// claims so check-journeys.py can match it against the timestamped Engine log.
//
// Verdicts: passed, failed (a documented promise did not hold), blocked (setup or
// harness prerequisite missing; never a product statement).
import { openManualSettings } from './manual-settings.mjs';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { isolatedEngineOrigin } from '../clipper-hosted/isolated-engine-origin.mjs';

const env = process.env;
const base = env.QA_BASE;
const runtime = env.QA_RUNTIME;
const evidence = env.QA_EVIDENCE;
const release = { tag: env.QA_RELEASE_TAG, version: env.QA_VERSION, commit: env.QA_PRODUCT_COMMIT };
const guide = readFileSync(env.QA_GUIDE_PATH, 'utf8').split('\n');
const guideUrl = `https://github.com/MikeBild/subkit/blob/${release.commit}/apps/engine/src/http/reference/web-clipper.en.md`;
const JOURNEY_TIMEOUT_MS = Number(env.QA_JOURNEY_TIMEOUT_SECONDS || 100) * 1000;
const SUITE_DEADLINE = Date.now() + Number(env.QA_SUITE_BUDGET_SECONDS || 540) * 1000;
const ONLY = (env.QA_ONLY_JOURNEYS || '').split(',').filter(Boolean);
const marker = randomUUID().slice(0, 8);

const EN = {
  permissionDenied: 'Allow access to this engine to save the connection.',
  connectionVerified: 'Connection checked. Categories loaded and collection permission confirmed.',
  invalidEngine: 'Use an HTTPS address or HTTP on localhost.',
  retryPending: 'Saving is not confirmed yet. Retry; your draft remains available.',
  needsSettings: 'Set an engine address and API key first. After a browser restart, enter the key again.',
  categoryMessages: ['Choose a valid category before collecting.', 'Enter a valid category.'],
  notKnowledge: 'Not yet admitted as knowledge or a skill.',
  menuPage: 'Save page to SubKit',
  menuSelection: 'Save selection to SubKit',
  tryAgain: 'Try again',
};
const DE = {
  connectionVerified: 'Verbindung geprüft. Kategorien geladen und Sammelrecht bestätigt.',
  menuPage: 'Seite in SubKit sichern',
  save: 'Sammeln',
};

const report = {
  schema_version: 1, suite: 'nightly-web-clipper-linux', release, marker,
  window: { started_at: new Date().toISOString() }, stage: 'fixture setup', journeys: [],
  guide: guideUrl,
};
const save = () => writeFileSync(join(evidence, 'receipts.json'), JSON.stringify(report, null, 2) + '\n');

class ProductFailure extends Error { constructor(message, details) { super(message); this.name = 'ProductFailure'; this.details = details; } }
class Blocked extends Error { constructor(message, details) { super(message); this.name = 'Blocked'; this.details = details; } }
let current;
function check(condition, message, details) {
  if (!condition) throw new ProductFailure(message, details);
}
function soft(condition, message, details) {
  if (!condition) current.deviations.push({ message, ...(details === undefined ? {} : { details }) });
  return Boolean(condition);
}
async function observe(promise, message) {
  try { return await promise; } catch (error) {
    if (error?.name === 'TimeoutError') throw new ProductFailure(message + ' (not observed in time)');
    throw error;
  }
}
// A promise created before the action that settles it; never left unhandled.
function guard(promise) { promise.catch(() => {}); return promise; }
function shortText(value, limit = 300) { return typeof value === 'string' ? value.slice(0, limit) : value; }

// ---------- Engine origin with an outage switch and request size accounting ----------
const outage = { active: false, refused: [] };
const postSizes = [];
const engineFixture = await isolatedEngineOrigin(runtime, base, {
  intercept(incoming, response) {
    const path = incoming.url.split('?')[0];
    if (outage.active) {
      outage.refused.push({ method: incoming.method, path, at: new Date().toISOString() });
      incoming.socket.destroy();
      return true;
    }
    if (incoming.method === 'POST' && path === '/v1/intake/items') {
      const entry = { at: new Date().toISOString(), bytes: 0 };
      postSizes.push(entry);
      incoming.on('data', chunk => { entry.bytes += chunk.length; });
      response.on('finish', () => { entry.status = response.statusCode; entry.finished = new Date().toISOString(); });
    }
    return false;
  },
});
const engineOrigin = engineFixture.origin;

// ---------- Synthetic fixture pages ----------
const pages = new Map();
const assets = new Map();
const fixtureServer = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (assets.has(path)) {
    const asset = assets.get(path);
    res.writeHead(200, { 'content-type': asset.type, 'content-length': asset.body.length }).end(asset.body);
    return;
  }
  const page = pages.get(path);
  if (!page) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(page.headers || {}) }).end(page.html);
});
await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
const fixtureBase = 'http://127.0.0.1:' + fixtureServer.address().port;
function article(slug, { title, paragraphs, extra = '', head = '' }) {
  const path = '/' + slug + '-' + marker;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
    <meta name="author" content="QA fixture author"><meta property="article:published_time" content="2024-10-15T09:30:00Z">${head}</head>
    <body><nav>Excluded navigation link ${marker}</nav><main><article><h1>${title}</h1>
    ${paragraphs.map((p, i) => `<p id="p${i}">${p}</p>`).join('\n')}${extra}</article></main>
    <aside>Excluded recommendations panel ${marker}</aside></body></html>`;
  pages.set(path, { html });
  return { url: fixtureBase + path, title };
}
function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
function png(width, height) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2; header[10] = 0; header[11] = 0; header[12] = 0;
  const rows = [];
  for (let y = 0; y < height; y++) rows.push(Buffer.from([0]), randomBytes(width * 3));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- Engine HTTP (independent readback identity) ----------
let operator;
function claim(operation, method, path, status, started, surface) {
  current?.claims.push({ surface, operation, method, path, status, started_at: started, finished_at: new Date().toISOString() });
}
async function api(path, expected, options = {}) {
  const { method = 'GET', key = operator, body, operation } = options;
  const started = new Date().toISOString();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body) });
  if (operation) claim(operation, method, path.split('?')[0], response.status, started, 'http');
  if (response.status !== expected) throw new Blocked(`${method} ${path.split('?')[0]} returned ${response.status}, setup expected ${expected}`);
  return response.json();
}
async function itemsWithTitle(title) {
  const list = await api('/v1/intake/items', 200, { operation: 'readback lists inbox' });
  return (list.items || []).filter(item => item.title === title);
}
async function itemDetail(id) {
  return api('/v1/intake/items/' + id, 200, { operation: 'readback reads item' });
}

// ---------- Browser ----------
let context, worker, extensionUrl, options;
const profile = join(runtime, 'chromium-profile');
function opName(method, path) {
  if (method === 'POST' && path === '/v1/intake/items') return 'clipper collects';
  if (path === '/v1/categories') return 'clipper loads categories';
  if (path === '/v1/intake/default-category') return 'clipper checks collection permission';
  return method + ' ' + path;
}
function trace(page) {
  const started = new Map();
  page.on('request', request => started.set(request, new Date().toISOString()));
  page.on('response', response => {
    const request = response.request();
    let url;
    try { url = new URL(request.url()); } catch { return; }
    if (url.origin !== engineOrigin || !url.pathname.startsWith('/v1/')) return;
    const surface = page.url().includes('/popup.html') ? 'clipper-popup'
      : page.url().includes('/options.html') ? 'clipper-options' : 'browser-tab';
    claim(opName(request.method(), url.pathname), request.method(), url.pathname, response.status(),
      started.get(request) ?? new Date().toISOString(), surface);
  });
}
async function launch() {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: false, ignoreDefaultArgs: ['--disable-extensions'],
    env: engineFixture.browser.env, locale: 'en-US',
    args: [...engineFixture.browser.args, '--load-extension=' + join(runtime, 'extension'),
      '--window-size=1200,850', '--lang=en-US', '--force-renderer-accessibility'],
  });
  context.setDefaultTimeout(15000);
  context.on('page', trace);
  for (const page of context.pages()) trace(page);
  worker = context.serviceWorkers().find(w => w.url().endsWith('/service-worker.js'))
    ?? await context.waitForEvent('serviceworker', { predicate: w => w.url().endsWith('/service-worker.js'), timeout: 15000 });
  extensionUrl = worker.url().split('/').slice(0, 3).join('/');
}
// The released settings page reads install-config.json only while no engine
// address is saved (options.ts initialize), so only a fresh profile waits for it.
async function openOptions({ fresh = false } = {}) {
  options = await context.newPage();
  if (fresh) {
    await Promise.all([
      options.waitForResponse(response => response.url() === extensionUrl + '/install-config.json'),
      options.goto(extensionUrl + '/options.html'),
    ]);
  } else {
    await options.goto(extensionUrl + '/options.html');
    await options.waitForFunction(() => document.querySelector('#engine-url').value, null, { timeout: 8000 }).catch(() => {});
  }
  return options;
}
const shot = async (page, name) => {
  const file = current ? `${current.id}--${name}.png` : `${name}.png`;
  await page.screenshot({ path: join(evidence, file), mask: [page.locator('input[type=password]')] });
  current?.screenshots.push(file);
  return file;
};
function native(args, timeout = 15000) {
  try {
    return JSON.parse(execFileSync('/usr/bin/python3', ['qa/exploratory/clipper-nightly/native_ui.py', ...args],
      { timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch (error) {
    return { status: 'helper_failed', reason: error.code ?? error.name };
  }
}
let approveAttempt = 0;
function approvePrompt() {
  try {
    return JSON.parse(execFileSync('/usr/bin/python3', ['qa/exploratory/clipper-hosted/approve_optional_host_permission.py',
      engineOrigin, evidence, String(++approveAttempt)], { timeout: 8000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch (error) {
    return { status: 'helper_failed', clicked: false, reason: error.code ?? error.name };
  }
}
async function optionsState() {
  return options.evaluate(async origin => {
    const local = await chrome.storage.local.get(null);
    const session = await chrome.storage.session.get('apiKey');
    let grant = null;
    try { grant = await chrome.permissions.contains({ origins: [origin + '/*'] }); } catch {}
    return {
      status: document.querySelector('#status')?.textContent?.trim() ?? '',
      statusError: document.querySelector('#status')?.dataset.error === 'true',
      lang: document.documentElement.lang,
      languageSelect: document.querySelector('#language')?.value,
      engineField: document.querySelector('#engine-url')?.value,
      keyFieldFilled: Boolean(document.querySelector('#api-key')?.value),
      savedEngine: local.settings?.engineUrl ?? null,
      savedLanguage: local.settings?.language ?? null,
      sessionKey: Boolean(session.apiKey),
      localHoldsKey: JSON.stringify(local).includes('"apiKey"'),
      grant,
    };
  }, engineOrigin);
}
// Fill and submit the released settings form like a user. Answers Chrome's native
// host prompt with Allow when it appears. Resolves with the final options state.
async function submitConnection({ key, language = 'en', engine = engineOrigin, until, allowPrompt = true, timeout = 20000 }) {
  await options.bringToFront();
  await options.locator('#language').selectOption(language);
  if ((await options.locator('#engine-url').inputValue()) !== engine) await options.locator('#engine-url').fill(engine);
  await openManualSettings(options);
  await options.locator('#api-key').fill(key);
  activeKey = key;
  await options.evaluate(() => { document.querySelector('#status').textContent = ''; });
  await options.locator('#settings-form #save-key').click();
  const end = Date.now() + timeout;
  const prompts = [];
  let state;
  while (Date.now() < end) {
    state = await optionsState();
    if (until(state)) return { state, prompts };
    if (allowPrompt && state.grant === false && prompts.filter(p => p.clicked).length === 0 && prompts.length < 6) {
      prompts.push(approvePrompt());
    }
    await delay(400);
  }
  return { state, prompts, timedOut: true };
}
let clipKey, readOnlyKey, collectorCockpitKey, collectorId, activeKey;
async function ensureConnected() {
  if (!options || options.isClosed()) await openOptions();
  let state = await optionsState();
  if (activeKey === clipKey && state.sessionKey && state.savedEngine === engineOrigin && state.savedLanguage === 'en' && state.grant) return;
  await options.reload();
  const result = await submitConnection({ key: clipKey, until: s => s.status === EN.connectionVerified });
  if (result.timedOut) throw new Blocked('Could not restore the Clipper connection before the journey', { status: result.state?.status, prompts: result.prompts });
}
function focusWindow(title) {
  const windows = execFileSync('xdotool', ['search', '--onlyvisible', '--name', title], { encoding: 'utf8', timeout: 3000 })
    .trim().split(/\s+/).filter(Boolean);
  if (windows.length !== 1) throw new Blocked('Expected one visible Chrome window for the fixture page', { windows: windows.length });
  try { execFileSync('xdotool', ['windowactivate', '--sync', windows[0]], { timeout: 3000, stdio: 'ignore' }); }
  catch { execFileSync('xdotool', ['windowfocus', '--sync', windows[0]], { timeout: 3000 }); }
}
async function focusFixture(page, title) {
  await page.bringToFront();
  focusWindow(title);
  // The released worker targets the active tab of the last focused window.
  const cdp = await context.newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.detach();
  const active = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab ? tab.windowId : null;
  });
  if (active !== windowId) {
    await worker.evaluate(async id => { await chrome.windows.update(id, { focused: true }); }, windowId);
    await delay(300);
    current.focusFallback = true;
  }
}
async function openFixture(fixture, select) {
  const page = await context.newPage();
  await page.goto(fixture.url);
  if (select) {
    const chosen = await page.locator(select).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      return getSelection().toString();
    });
    if (!chosen.trim()) throw new Blocked('Fixture selection is empty');
  }
  return page;
}
async function popupFrom(created, how) {
  const popup = await observe(created, `${how} did not open the Clipper popup tab`);
  await observe(popup.waitForURL(url => url.href.startsWith(extensionUrl + '/popup.html'), { timeout: 10000 }),
    `${how} opened a tab that is not the Clipper popup`);
  await observe(popup.waitForFunction(() => {
    const saveButton = document.querySelector('#save');
    const status = document.querySelector('#status')?.textContent.trim();
    const title = document.querySelector('#title')?.value;
    return Boolean(status) || (title && saveButton && !saveButton.disabled);
  }, null, { timeout: 15000 }), `Popup after ${how} never became ready or showed a message`);
  // Let categories and the connection check settle.
  await popup.waitForFunction(() => document.querySelector('#category')?.value !== '' ||
    document.querySelector('#status')?.textContent.trim(), null, { timeout: 8000 }).catch(() => {});
  return popup;
}
// Toolbar path (guide: "In the toolbar, select the SubKit Clipper icon"). The action
// popup is a browser bubble, not a tab, so the driver does not see it as a page (run
// 45401786867). It is reached the way extension pages reach each other: the released
// settings page reads the open popup view through chrome.extension.getViews({type:'popup'}).
// Opening: chrome.action.openPopup() from the worker first; if that popup has no capture
// (no activeTab grant), the real click through Chrome's Extensions menu (AT-SPI).
const bubble = {
  count: () => options.evaluate(() => chrome.extension.getViews({ type: 'popup' }).length),
  state: () => options.evaluate(() => {
    const [view] = chrome.extension.getViews({ type: 'popup' });
    if (!view) return null;
    const q = s => view.document.querySelector(s);
    return { title: q('#title').value, content: q('#content').value, status: q('#status').textContent.trim(),
      statusError: q('#status').dataset.error === 'true', saveDisabled: q('#save').disabled, saved: !q('#saved-clip').hidden,
      category: q('#category').value, note: q('#note').value, focused: view.document.hasFocus(),
      route: view.location.search.replace(/[0-9a-z_-]{8,}/gi, '<id>') };
  }),
  focus: selector => options.evaluate(sel => { chrome.extension.getViews({ type: 'popup' })[0]?.document.querySelector(sel)?.focus(); }, selector),
  setValue: (selector, value) => options.evaluate(([sel, val]) => {
    const element = chrome.extension.getViews({ type: 'popup' })[0].document.querySelector(sel);
    element.value = val;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, [selector, value]),
  click: selector => options.evaluate(sel => { chrome.extension.getViews({ type: 'popup' })[0].document.querySelector(sel).click(); }, selector),
};
async function screen(name) {
  const file = `${current.id}--${name}.png`;
  try {
    execFileSync('import', ['-window', 'root', join(evidence, file)], { timeout: 8000, stdio: 'ignore' });
    current.screenshots.push(file);
  } catch {}
}
async function toolbarCapture(page, title) {
  const attempts = [];
  current.notes.toolbar = attempts;
  for (const via of ['chrome.action.openPopup', 'extensions-menu-click']) {
    await focusFixture(page, title);
    const attempt = { via };
    attempts.push(attempt);
    if (via === 'chrome.action.openPopup') {
      const opened = await worker.evaluate(async () => {
        try { await chrome.action.openPopup(); return { ok: true }; }
        catch (error) { return { ok: false, error: String(error?.message ?? error) }; }
      });
      Object.assign(attempt, opened);
      if (!opened.ok) continue;
    } else {
      const clicked = native(['toolbar', 'SubKit Clipper', '--timeout', '6']);
      Object.assign(attempt, { native: clicked });
      if (clicked.status !== 'clicked') continue;
    }
    let state = null;
    for (let i = 0; i < 40; i++) {
      state = await bubble.state().catch(() => null);
      if (state && (state.title || state.status) && (state.category || state.status)) break;
      await delay(250);
    }
    attempt.popupView = Boolean(state);
    if (state) Object.assign(attempt, { title: state.title, status: shortText(state.status), route: state.route });
    if (state?.title) return attempt;
    await screen(via.replace(/\W+/g, '-') + '-no-capture');
    execFileSync('xdotool', ['key', 'Escape'], { timeout: 3000 });
    await delay(500);
  }
  throw new Blocked('The toolbar popup could not be opened with a capture by either path', attempts);
}
async function shortcutCapture(page, title) {
  const command = await worker.evaluate(async () => (await chrome.commands.getAll())
    .find(entry => entry.name === 'capture-current-page')?.shortcut);
  if (!/^(?:Alt\+Shift|Shift\+Alt)\+K$/i.test(command ?? '')) throw new Blocked('Released capture shortcut is not assigned', { command });
  await focusFixture(page, title);
  const created = guard(context.waitForEvent('page', { timeout: 12000 }));
  execFileSync('xdotool', ['key', '--clearmodifiers', 'alt+shift+k'], { timeout: 3000 });
  return popupFrom(created, 'Alt+Shift+K');
}
async function rightClick(page, selector, title) {
  await focusFixture(page, title);
  const box = await page.locator(selector).boundingBox();
  await page.mouse.click(box.x + Math.min(20, box.width / 2), box.y + box.height / 2, { button: 'right' });
}
async function menuCapture(page, selector, title, item) {
  await rightClick(page, selector, title);
  const created = guard(context.waitForEvent('page', { timeout: 12000 }));
  const menu = native(['menu-item', item, '--timeout', '6']);
  current.contextMenu = { item, status: menu.status, visibleItems: menu.visibleMenuItems };
  if (menu.status !== 'clicked') {
    execFileSync('xdotool', ['key', 'Escape'], { timeout: 3000 });
    if (!menu.visibleMenuItems?.length) throw new Blocked('Native context menu not reachable through accessibility', menu);
    throw new ProductFailure(`Context menu does not offer "${item}"`, { visible: menu.visibleMenuItems });
  }
  return popupFrom(created, `context menu "${item}"`);
}
async function popupState(popup) {
  return popup.evaluate(() => {
    const q = s => document.querySelector(s);
    return {
      title: q('#title').value, content: q('#content').value, status: q('#status').textContent.trim(),
      statusError: q('#status').dataset.error === 'true', saveText: q('#save').textContent.trim(),
      saveDisabled: q('#save').disabled, saved: !q('#saved-clip').hidden, category: q('#category').value,
      categories: [...q('#category').options].map(o => o.value), author: q('#author').value,
      publishedAt: q('#published-at').value, reviewHidden: q('#review').hidden,
      diagnostics: q('#capture-diagnostics').hidden ? '' : q('#capture-diagnostics').textContent.trim(),
      lang: document.documentElement.lang,
    };
  });
}
// Waits for the outcome of this click only: a saved clip, or a status the popup
// (re)wrote after the click. A message left over from an earlier attempt does not count.
async function armStatusWatch(popup) {
  await popup.evaluate(() => {
    window.__qaStatusWrites = 0;
    window.__qaStatusObserver?.disconnect();
    window.__qaStatusObserver = new MutationObserver(() => { window.__qaStatusWrites += 1; });
    window.__qaStatusObserver.observe(document.querySelector('#status'), { childList: true, characterData: true, subtree: true });
  });
}
async function collect(popup) {
  await armStatusWatch(popup);
  await popup.locator('#save').click();
  await observe(popup.waitForFunction(() => !document.querySelector('#saved-clip').hidden ||
    (window.__qaStatusWrites > 0 && document.querySelector('#status').dataset.error === 'true'), null, { timeout: 15000 }),
  'Collect finished with neither a saved clip nor a message');
  return popupState(popup);
}
function forbidCollect(started, reason, status) {
  current.forbid.push({ method: 'POST', path_regex: '/v1/intake/items', ...(status ? { status } : {}),
    reason, started_at: started, finished_at: new Date().toISOString() });
}
function profileHolds(secret) {
  const needle = Buffer.from(secret);
  const hits = [];
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      let fd;
      try { fd = openSync(path, 'r'); } catch { continue; }
      try {
        const stat = fstatSync(fd);
        if (stat.isDirectory()) { closeSync(fd); fd = undefined; walk(path); }
        else if (stat.size < 64 * 1024 * 1024 && readFileSync(fd).includes(needle)) hits.push(path.slice(profile.length + 1));
      } catch {} finally { if (fd !== undefined) closeSync(fd); }
    }
  };
  walk(profile);
  return hits;
}

// ---------- Journeys ----------
// Each `basis` entry is an exact sentence from the released guide; it is checked
// against the guide at the release commit before the journey runs.
const journeys = [
  {
    id: 'clipper-connect-denied-host-access-then-allowed',
    goal: 'A collector saves the connection, refuses Chrome’s access prompt and sees the documented reason, then saves again, allows access and gets a checked connection.',
    basis: ['7. Allow access when Chrome asks for it.', 'The Web Clipper checks the connection, loads your categories and confirms that the key may save items.',
      '| "Allow access to this engine to save the connection." | Save again and allow access when Chrome asks. |'],
    requiredOps: ['clipper loads categories', 'clipper checks collection permission'],
    setupConnection: false,
    async run(j) {
      const before = await optionsState();
      if (before.grant !== false) throw new Blocked('Fresh profile already holds the engine host permission', before);
      const started = new Date().toISOString();
      await options.bringToFront();
      await options.locator('#language').selectOption('en');
      await options.locator('#engine-url').fill(engineOrigin);
      await openManualSettings(options);
      await options.locator('#api-key').fill(clipKey);
      await options.locator('#settings-form #save-key').click();
      const deny = native(['permission', engineOrigin, 'deny', '--timeout', '8']);
      j.notes.denyPrompt = deny;
      if (deny.status !== 'clicked') throw new Blocked('Native host access prompt could not be refused', deny);
      await observe(options.waitForFunction(text => document.querySelector('#status').textContent.trim() === text,
        EN.permissionDenied, { timeout: 10000 }), 'Refusing access did not show the documented message');
      const denied = await optionsState();
      await shot(options, 'access-refused');
      j.notes.afterDeny = { status: denied.status, savedEngine: Boolean(denied.savedEngine), sessionKey: denied.sessionKey, grant: denied.grant };
      soft(denied.grant === false, 'Host access is granted although the prompt was refused');
      soft(!denied.savedEngine && !denied.sessionKey, 'The connection was saved although access was refused', j.notes.afterDeny);
      j.forbid.push({ method: 'GET', path_regex: '/v1/categories', reason: 'no connection check without host access',
        started_at: started, finished_at: new Date().toISOString() });
      const allowed = await submitConnection({ key: clipKey, until: s => s.status === EN.connectionVerified });
      j.notes.allowPrompts = allowed.prompts.map(p => ({ status: p.status, clicked: p.clicked, screenshot: p.screenshot }));
      await shot(options, 'access-allowed');
      check(!allowed.timedOut, 'Allowing access did not end with the checked connection message', { status: allowed.state?.status });
      check(allowed.state.grant && allowed.state.sessionKey && allowed.state.savedEngine === engineOrigin,
        'Connection is not saved after access was allowed', allowed.state);
    },
  },
  {
    id: 'clipper-rejects-unsupported-engine-address',
    goal: 'A collector enters a plain-HTTP remote address and an address with a query; the settings refuse both with the documented message, ask for no browser access and keep the working connection.',
    basis: ['| "Use an HTTPS address or HTTP on localhost." | Use `https://`, or `http://` only with `localhost`, `127.0.0.1` or `[::1]`. The address must not contain a user name, a password, a `?query` or a `#fragment`. |'],
    async run(j) {
      const before = await optionsState();
      j.notes.attempts = [];
      for (const address of ['http://clipper-docs.example.test', engineOrigin + '/?team=qa']) {
        await options.reload();
        // Changing the address empties the required key field (options.ts input
        // listener), so the collector pastes the key again, as for any new address.
        await options.locator('#engine-url').fill(address);
        await openManualSettings(options);
        await options.locator('#api-key').fill(clipKey);
        await options.evaluate(() => { document.querySelector('#status').textContent = ''; });
        await options.locator('#settings-form #save-key').click();
        const prompt = native(['permission', new URL(address).origin, 'count', '--timeout', '2']);
        await options.waitForFunction(() => document.querySelector('#status').textContent.trim(), null, { timeout: 8000 }).catch(() => {});
        const after = await optionsState();
        j.notes.attempts.push({ kind: address.startsWith('http:') ? 'plain-http-remote' : 'https-with-query',
          status: after.status, promptCount: prompt.promptCount ?? null, promptHelper: prompt.status });
        await shot(options, address.startsWith('http:') ? 'plain-http-refused' : 'query-refused');
        soft(after.status === EN.invalidEngine, 'Unsupported address did not show the documented message', { address, status: after.status });
        soft(prompt.status === 'counted' && prompt.promptCount === 0, 'An unsupported address triggered a browser access prompt', prompt);
        soft(after.savedEngine === before.savedEngine && after.sessionKey, 'The saved connection changed after a refused address', after);
      }
      await options.reload();
    },
  },
  {
    id: 'clipper-shortcut-collects-clean-article-with-source-facts',
    goal: 'With no selection, Alt+Shift+K captures the article as Markdown without navigation and recommendations, with absolute links, author and publish date, and Collect stores exactly that in the default inbox category.',
    basis: ['- **A page:** the main article text as Markdown, links as absolute addresses, without navigation and recommendations.',
      'It also keeps the source address, author and publish date when the page provides them.',
      'On success, the popup says for example "Collected: research. Not yet admitted as knowledge or a skill." **Review in chat** starts the review right away.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const fixture = article('article', { title: `Clipper article ${marker}`, paragraphs: [
        'Field calibration notes from the Zürich lab, København office and 東京 team 🚀 with Ελληνικά and العربية text.',
        'Read the <a href="/reference/guide">calibration reference</a> before filing the record.',
        'The final paragraph closes the article body.'] });
      const page = await openFixture(fixture);
      const popup = await shortcutCapture(page, fixture.title);
      await popup.locator('#capture-details summary').click();
      const preview = await popupState(popup);
      await shot(popup, 'preview');
      check(preview.title === fixture.title, 'Captured title differs from the page', { title: preview.title });
      soft(preview.content.includes('Zürich lab, København office and 東京 team 🚀 with Ελληνικά and العربية'), 'Non-Latin text or emoji changed in the capture');
      soft(preview.content.includes(fixture.url.split('/').slice(0, 3).join('/') + '/reference/guide'), 'Relative link is not an absolute address in the Markdown');
      soft(!preview.content.includes('Excluded navigation') && !preview.content.includes('Excluded recommendations'), 'Navigation or recommendations were captured');
      soft(preview.author === 'QA fixture author', 'Details do not show the page author', { author: preview.author });
      soft(preview.publishedAt.startsWith('2024-10-15'), 'Details do not show the publish date', { publishedAt: preview.publishedAt });
      check(preview.category === 'inbox', 'Default category is not the inbox', { category: preview.category });
      const done = await collect(popup);
      await shot(popup, 'collected');
      check(done.saved && done.status === `Collected: inbox. ${EN.notKnowledge}`, 'Collect did not confirm with the documented message', { status: done.status });
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Inbox does not hold exactly one item for the page', { count: items.length });
      const item = await itemDetail(items[0].id);
      j.notes.readback = { category: item.category, state: item.state, collector: item.collected_by?.id === collectorId,
        source: item.original_snapshot?.source_url === fixture.url, author: item.original_snapshot?.source_author,
        publishedAt: item.original_snapshot?.published_at, bodyMatchesPreview: item.body?.trim() === preview.content.trim() };
      check(item.body?.trim() === preview.content.trim(), 'Stored body differs from the previewed Markdown');
      check(item.original_snapshot?.source_url === fixture.url, 'Stored source address differs');
      soft(item.original_snapshot?.source_author === 'QA fixture author', 'Stored author missing');
      soft(String(item.original_snapshot?.published_at ?? '').startsWith('2024-10-15'), 'Stored publish date missing');
      check(item.category === 'inbox' && item.collected_by?.id === collectorId, 'Stored category or collector differs', j.notes.readback);
    },
  },
  {
    id: 'clipper-context-menu-saves-only-the-selection',
    goal: 'A collector selects one paragraph, right-clicks and chooses “Save selection to SubKit”; only the selected text, with its link as an absolute address, is collected.',
    basis: ['It is quicker to right-click and select **Save page to SubKit** or **Save selection to SubKit**, or to press **Alt+Shift+K**. Change the shortcut at `chrome://extensions/shortcuts`.',
      '- **A selection:** only the selected text. From the toolbar or the shortcut, the Web Clipper uses your selection if there is one, otherwise the whole article.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const fixture = article('selection', { title: `Clipper selection ${marker}`, paragraphs: [
        'Opening paragraph that must stay out of the clip.',
        'Selected finding: the <strong>sensor drift</strong> is explained in the <a href="/notes/drift">drift note</a>.',
        'Closing paragraph that must stay out of the clip.'] });
      const page = await openFixture(fixture, '#p1');
      const popup = await menuCapture(page, '#p1', fixture.title, EN.menuSelection);
      const preview = await popupState(popup);
      await shot(popup, 'preview');
      check(preview.content.includes('Selected finding') && preview.content.includes('sensor drift'), 'Selected text is missing from the capture');
      check(!preview.content.includes('Opening paragraph') && !preview.content.includes('Closing paragraph'), 'Text outside the selection was captured');
      soft(preview.content.includes(fixtureBase + '/notes/drift'), 'Link in the selection is not an absolute address');
      const done = await collect(popup);
      await shot(popup, 'collected');
      check(done.saved, 'Selection was not collected', { status: done.status });
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Inbox does not hold exactly one item for the selection', { count: items.length });
      const item = await itemDetail(items[0].id);
      check(item.body.trim() === preview.content.trim(), 'Stored body differs from the captured selection');
      check(!item.body.includes('Opening paragraph'), 'Stored body contains text outside the selection');
    },
  },
  {
    id: 'clipper-new-category-validated-then-reused',
    goal: 'A collector types an invalid new category name and gets the documented validation message with nothing saved, then saves under a valid new name and picks that category again for the next page.',
    basis: ['4. Pick a **Category**, or select **New category**. Names use lowercase letters, digits and hyphens, up to 40 characters.',
      '| "Choose a valid category before collecting." or "Enter a valid category." | Use lowercase letters, digits and hyphens, at most 40 characters. |'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const category = 'field-notes-' + marker;
      // The guide joins nearly the same text into one open item, so the two pages share no wording.
      const first = article('category-a', { title: `Clipper category A ${marker}`, paragraphs: ['Beekeepers on the northern slopes move their hives to the lime trees in early July and weigh every frame before the harvest.'] });
      const second = article('category-b', { title: `Clipper category B ${marker}`, paragraphs: ['The harbor crane lost its hydraulic pressure at noon, so the crew unloaded the grain barge with conveyor belts until the valve was replaced.'] });
      let page = await openFixture(first);
      let popup = await shortcutCapture(page, first.title);
      await popup.locator('#category').selectOption('__new__');
      await popup.locator('#category-name').fill('Field Notes!');
      const invalidStart = new Date().toISOString();
      await armStatusWatch(popup);
      await popup.locator('#save').click();
      await popup.waitForFunction(() => window.__qaStatusWrites > 0, null, { timeout: 8000 }).catch(() => {});
      await delay(500);
      const invalid = await popupState(popup);
      await shot(popup, 'invalid-name');
      j.notes.invalidName = { status: invalid.status, saved: invalid.saved };
      forbidCollect(invalidStart, 'invalid category name must not be sent');
      soft(EN.categoryMessages.includes(invalid.status), 'Invalid category name did not show a documented validation message', { status: invalid.status });
      check(!invalid.saved, 'A clip with an invalid category name was collected');
      await popup.locator('#category-name').fill(category);
      const done = await collect(popup);
      await shot(popup, 'new-category-collected');
      check(done.saved && done.status.startsWith(`Collected: ${category}.`), 'Valid new category was not collected', { status: done.status });
      page = await openFixture(second);
      popup = await shortcutCapture(page, second.title);
      const picker = await popupState(popup);
      check(picker.categories.includes(category), 'The new category is not offered for the next page', { categories: picker.categories });
      await popup.locator('#category').selectOption(category);
      const reused = await collect(popup);
      await shot(popup, 'category-reused');
      check(reused.saved, 'Collecting into the reused category failed', { status: reused.status });
      for (const fixture of [first, second]) {
        const items = await itemsWithTitle(fixture.title);
        check(items.length === 1, 'Inbox does not hold exactly one item per page', { title: fixture.title, count: items.length });
        const item = await itemDetail(items[0].id);
        check(item.category === category, 'Stored category differs', { category: item.category });
      }
      const invalidItems = (await itemsWithTitle(first.title)).length;
      check(invalidItems === 1, 'The invalid attempt created an extra item', { count: invalidItems });
    },
  },
  {
    id: 'clipper-edited-clip-keeps-original-capture',
    goal: 'A collector edits title and Markdown under “Details and edit content” and collects; the item holds the edits while the engine keeps the original captured snapshot.',
    basis: ['6. Optional: open **Details and edit content** to see author and date and to edit the Markdown.',
      '- **Originals stay:** the engine keeps the original captured snapshot. Later edits do not overwrite it, and the item stays linked to the knowledge or skill made from it.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const fixture = article('edit', { title: `Clipper edit ${marker}`, paragraphs: ['Original captured sentence for the edit journey.'] });
      const page = await openFixture(fixture);
      const popup = await shortcutCapture(page, fixture.title);
      await popup.locator('#capture-details summary').click();
      const original = await popupState(popup);
      const editedTitle = `Clipper edited ${marker}`;
      const editedLine = `Collector correction ${marker}.`;
      await popup.locator('#title').fill(editedTitle);
      await popup.locator('#content').fill(original.content + '\n\n' + editedLine);
      await shot(popup, 'edited');
      const done = await collect(popup);
      await shot(popup, 'collected');
      check(done.saved, 'Edited clip was not collected', { status: done.status });
      const items = await itemsWithTitle(editedTitle);
      check(items.length === 1, 'Inbox does not hold the edited item', { count: items.length });
      const item = await itemDetail(items[0].id);
      j.notes.readback = { titleEdited: item.title === editedTitle, bodyEdited: item.body.includes(editedLine),
        snapshotTitle: item.original_snapshot?.title === original.title,
        snapshotBodyOriginal: item.original_snapshot?.body?.trim() === original.content.trim() };
      check(item.title === editedTitle && item.body.includes(editedLine), 'Stored item lacks the edits', j.notes.readback);
      check(item.original_snapshot?.body?.trim() === original.content.trim() && !item.original_snapshot.body.includes(editedLine),
        'Original captured snapshot was not kept unchanged', j.notes.readback);
      soft(item.original_snapshot?.title === original.title, 'Original captured title was not kept', j.notes.readback);
    },
  },
  {
    id: 'clipper-image-links-kept-without-upload',
    goal: 'A page with a large image is collected; the image stays a link with an absolute address and no image bytes are sent to the engine.',
    basis: ['It also keeps the source address, author and publish date when the page provides them. Image links stay in the text; the Web Clipper uploads no image files and no screenshots.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const image = png(600, 600);
      const path = '/assets/chart-' + marker + '.png';
      assets.set(path, { type: 'image/png', body: image });
      const fixture = article('image', { title: `Clipper image ${marker}`, paragraphs: ['The chart below shows the calibration curve.'],
        extra: `<figure><img src="${path}" alt="Calibration chart ${marker}" width="600" height="600"><figcaption>Calibration chart</figcaption></figure><p>Text after the chart.</p>` });
      const page = await openFixture(fixture);
      await page.waitForFunction(() => document.querySelector('img').complete);
      const popup = await shortcutCapture(page, fixture.title);
      const start = postSizes.length;
      const started = new Date().toISOString();
      const done = await collect(popup);
      await shot(popup, 'collected');
      check(done.saved, 'Page with an image was not collected', { status: done.status });
      const sent = postSizes.slice(start);
      j.notes.image = { bytes: image.length, collectRequests: sent.length, collectRequestBytes: sent.map(s => s.bytes) };
      j.forbid.push({ method: 'POST', path_regex: '/v1/(?!intake/items$).*', reason: 'no upload besides the clip itself',
        started_at: started, finished_at: new Date().toISOString() });
      check(sent.length === 1 && sent[0].bytes < image.length / 10, 'Collect sent more than the Markdown clip', j.notes.image);
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Inbox does not hold the item', { count: items.length });
      const item = await itemDetail(items[0].id);
      check(item.body.includes(fixtureBase + path), 'Image link with an absolute address is missing from the stored text');
    },
  },
  {
    id: 'clipper-redacts-credentials-before-saving',
    goal: 'A page shows an access token, a cloud key, a private key and a signed link; after collecting, none of the credential values is stored.',
    basis: ['- **Credentials are redacted:** before saving, SubKit replaces recognizable credentials (API keys, tokens, private keys, signed-link signatures) with a marker. The values are never stored. Personal data is kept, so don\'t clip pages that show passwords or keys.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const alnum = (n, set) => Array.from({ length: n }, () => set[randomInt(set.length)]).join('');
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
      const secrets = {
        token: 'gh' + 'p_' + alnum(36, letters),
        cloudKey: 'AK' + 'IA' + alnum(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'),
        privateKey: randomBytes(48).toString('base64'),
        signature: randomBytes(32).toString('hex'),
      };
      const pem = `-----BEGIN ${'PRIVATE'} KEY-----\n${secrets.privateKey}\n-----END ${'PRIVATE'} KEY-----`;
      const fixture = article('credentials', { title: `Clipper credentials ${marker}`, paragraphs: [
        `Deployment token for the lab: ${secrets.token}`,
        `Cloud access key id: ${secrets.cloudKey}`,
        `Download the <a href="https://files.example.test/report.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&amp;X-Amz-Signature=${secrets.signature}">signed report</a>.`,
        'Contact person: Dana Example, lab coordinator.'],
        extra: `<pre>${pem}</pre>` });
      const page = await openFixture(fixture);
      const popup = await shortcutCapture(page, fixture.title);
      const preview = await popupState(popup);
      const exercised = Object.fromEntries(Object.entries(secrets).map(([k, v]) => [k, preview.content.includes(v)]));
      j.notes.capturedBeforeSave = exercised;
      j.notes.tokenSentenceCaptured = preview.content.includes('Deployment token for the lab');
      if (!Object.values(exercised).some(Boolean)) throw new Blocked('No credential reached the capture; the check would be empty', exercised);
      const done = await collect(popup);
      await shot(popup, 'collected');
      check(done.saved, 'Page with credentials was not collected', { status: done.status });
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Inbox does not hold the item', { count: items.length });
      const stored = JSON.stringify(await itemDetail(items[0].id));
      const leaked = Object.entries(secrets).filter(([k, v]) => exercised[k] && stored.includes(v)).map(([k]) => k);
      j.notes.storedCredentialKinds = leaked;
      j.notes.personalDataKept = stored.includes('Dana Example');
      check(leaked.length === 0, 'Credential values were stored', { kinds: leaked });
      soft(j.notes.personalDataKept, 'Personal data was removed although the guide says it is kept');
    },
  },
  {
    id: 'clipper-review-in-chat-opens-the-collected-item',
    goal: 'After collecting, “Review in chat” opens the engine chat for exactly the item that was collected.',
    basis: ['On success, the popup says for example "Collected: research. Not yet admitted as knowledge or a skill." **Review in chat** starts the review right away.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const fixture = article('review', { title: `Clipper review ${marker}`, paragraphs: ['A finding to review in chat.'] });
      const page = await openFixture(fixture);
      const popup = await shortcutCapture(page, fixture.title);
      const done = await collect(popup);
      check(done.saved && !done.reviewHidden, 'Review in chat is not offered after collecting', { status: done.status, reviewHidden: done.reviewHidden });
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Inbox does not hold the item', { count: items.length });
      const opened = guard(context.waitForEvent('page', { timeout: 10000 }));
      await popup.locator('#review').click();
      // The tab URL as created by the extension (before any sign-in redirect), read
      // through the extension's own tabs API, which sees URLs of its granted engine host.
      let created;
      for (let i = 0; i < 40 && !created; i++) {
        created = await worker.evaluate(async prefix => (await chrome.tabs.query({}))
          .map(tab => tab.pendingUrl || tab.url).find(url => url?.startsWith(prefix)), engineOrigin + '/cockpit/chat/new');
        if (!created) await delay(250);
      }
      check(created, 'Review in chat did not open the engine chat');
      const chatUrl = new URL(created);
      const chat = await opened.catch(() => undefined);
      if (chat) {
        // The chat tab may redirect (sign-in); screenshot once it settled.
        await chat.waitForLoadState('load').catch(() => {});
        await delay(1000);
        await shot(chat, 'chat-opened').catch(async () => { await delay(1500); await shot(chat, 'chat-opened').catch(() => {}); });
      }
      j.notes.chat = { path: chatUrl.pathname, itemMatches: chatUrl.searchParams.get('intake_item_ids') === items[0].id,
        referenceMatches: chatUrl.searchParams.get('references') === 'intake_item:' + items[0].id, hasPrompt: Boolean(chatUrl.searchParams.get('prompt')) };
      check(j.notes.chat.itemMatches && j.notes.chat.referenceMatches, 'Chat opened for a different or no item', j.notes.chat);
      await itemDetail(items[0].id);
    },
  },
  {
    id: 'clipper-toolbar-popup-collects-with-a-note',
    goal: 'A collector opens the Web Clipper from its toolbar icon on an article, writes why it is interesting and collects; the item keeps the note.',
    basis: ['1. In the toolbar, select the "SubKit Clipper" icon.', '3. Optional: fill in **Why is this interesting?**.', '7. Select **Collect**.'],
    requiredOps: ['clipper collects', 'readback reads item'],
    async run(j) {
      const fixture = article('toolbar', { title: `Clipper toolbar ${marker}`, paragraphs: ['A finding opened from the toolbar icon.'] });
      const page = await openFixture(fixture);
      const opened = await toolbarCapture(page, fixture.title);
      const preview = await bubble.state();
      check(preview.title === fixture.title && preview.content.includes('opened from the toolbar icon'), 'Toolbar popup did not capture the current page', { title: preview.title });
      const note = `Useful for the calibration review ${marker}.`;
      // Real keystrokes into the focused popup bubble; DOM input only if the bubble lacks focus.
      await bubble.focus('#note');
      execFileSync('xdotool', ['type', '--delay', '20', note], { timeout: 10000 });
      await delay(300);
      j.notes.noteInput = (await bubble.state())?.note === note ? 'keyboard' : 'dom';
      if (j.notes.noteInput === 'dom') await bubble.setValue('#note', note);
      await screen('toolbar-popup-with-note');
      const writesBefore = Date.now();
      const sentBefore = postSizes.length;
      await bubble.click('#save');
      let done;
      for (let i = 0; i < 60; i++) {
        done = await bubble.state().catch(() => null);
        if (!done || done.saved || done.statusError) break;
        await delay(250);
      }
      await screen('collected');
      // The bubble is invisible to the driver's network events; the collect request is
      // observed at the isolated engine origin instead and labeled that way.
      for (const sent of postSizes.slice(sentBefore).filter(entry => entry.finished)) {
        j.claims.push({ surface: 'clipper-toolbar-popup (observed at engine origin)', operation: 'clipper collects',
          method: 'POST', path: '/v1/intake/items', status: sent.status, started_at: sent.at, finished_at: sent.finished });
      }
      j.notes.collect = { saved: done?.saved, status: shortText(done?.status), ms: Date.now() - writesBefore, openedVia: opened.via };
      check(done?.saved, 'Collect from the toolbar popup failed', j.notes.collect);
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Inbox does not hold the item', { count: items.length });
      const item = await itemDetail(items[0].id);
      j.notes.readback = { note: item.note === note, source: item.original_snapshot?.source_url === fixture.url };
      check(item.note === note, 'Stored item lacks the note', j.notes.readback);
      check(item.original_snapshot?.source_url === fixture.url, 'Stored source address differs');
    },
  },
  {
    id: 'clipper-same-page-is-never-collected-twice',
    goal: 'A collector collects a page, captures the same page again while its item is still open and selects Collect; SubKit adds the capture to that item and the inbox still holds one item.',
    basis: ['If you collect a page whose item is still open in the **Inbox**, SubKit adds the new capture to that item instead of creating another one.'],
    requiredOps: ['clipper collects', 'readback lists inbox'],
    async run(j) {
      const fixture = article('duplicate', { title: `Clipper duplicate ${marker}`, paragraphs: ['A page the collector saves twice by mistake.'] });
      const page = await openFixture(fixture);
      let popup = await shortcutCapture(page, fixture.title);
      const first = await collect(popup);
      check(first.saved, 'First collect failed', { status: first.status });
      const [original] = await itemsWithTitle(fixture.title);
      check(original, 'The first capture is not in the inbox');
      await popup.close();
      popup = await shortcutCapture(page, fixture.title);
      const second = await collect(popup);
      await shot(popup, 'second-attempt');
      const items = await itemsWithTitle(fixture.title);
      j.notes.result = { status: second.status, saved: second.saved, items: items.length, sameItem: items[0]?.id === original.id };
      check(second.saved, 'The second capture of an open item was not accepted', j.notes.result);
      check(items.length === 1, 'The same page was collected twice', j.notes.result);
      check(items[0].id === original.id, 'The second capture replaced the open item instead of joining it', j.notes.result);
    },
  },
  {
    id: 'clipper-unreachable-engine-keeps-draft-and-retries-once',
    goal: 'The engine is unreachable when the collector selects Collect; the popup keeps the draft with the documented retry message, and after the engine is back, Try again stores exactly one item.',
    basis: ['If saving fails, your draft stays in the Web Clipper. Trying again never creates a second item.',
      '| "Saving is not confirmed yet. Retry; your draft remains available." | The network or the engine failed. Select **Try again**. |'],
    requiredOps: ['clipper collects', 'readback lists inbox'],
    async run(j) {
      const fixture = article('offline', { title: `Clipper offline ${marker}`, paragraphs: ['A page collected while the engine is unreachable.'] });
      const page = await openFixture(fixture);
      const popup = await shortcutCapture(page, fixture.title);
      const ready = await popupState(popup);
      check(!ready.saveDisabled, 'Collect is not available before the outage', ready);
      const started = new Date().toISOString();
      const refusedBefore = outage.refused.length;
      outage.active = true;
      let failed;
      try {
        failed = await collect(popup);
      } finally {
        outage.active = false;
      }
      await shot(popup, 'engine-unreachable');
      j.notes.outage = { refusedRequests: outage.refused.slice(refusedBefore).map(r => r.method + ' ' + r.path), status: failed.status, button: failed.saveText };
      forbidCollect(started, 'nothing may reach the engine during the outage');
      if (!j.notes.outage.refusedRequests.length) throw new Blocked('The outage switch refused no request', j.notes.outage);
      const during = await itemsWithTitle(fixture.title);
      check(during.length === 0, 'An item exists although the engine was unreachable', { count: during.length });
      check(!failed.saved && failed.status === EN.retryPending, 'Outage did not show the documented retry message', j.notes.outage);
      soft(failed.saveText === EN.tryAgain, 'Collect button does not offer Try again', { button: failed.saveText });
      const draftKept = await worker.evaluate(async url => Object.values(await chrome.storage.local.get(null))
        .some(value => value && typeof value === 'object' && value.captureUrl === url), fixture.url);
      j.notes.draftKept = draftKept;
      check(draftKept, 'The draft is not kept after the failed save');
      j.forbid.at(-1).finished_at = new Date().toISOString();
      const retried = await collect(popup);
      await shot(popup, 'retried');
      check(retried.saved, 'Try again after the engine returned did not collect', { status: retried.status });
      const items = await itemsWithTitle(fixture.title);
      check(items.length === 1, 'Retry did not store exactly one item', { count: items.length });
    },
  },
  {
    id: 'clipper-key-without-collect-right-is-refused-with-guidance',
    goal: 'A collector saves a key that can only view collected items; settings and popup name the missing intake:write right, Collect stores nothing, and the draft stays.',
    basis: ['| "The API key lacks intake:read. …" or "… lacks intake:write. …" | Create a key with the **Web Clipper** preset under **API access**. Your draft stays. |'],
    requiredOps: ['clipper checks collection permission'],
    async run(j) {
      const result = await submitConnection({ key: readOnlyKey, until: s => s.statusError && /lacks intake:write/.test(s.status) || s.status === EN.connectionVerified });
      await shot(options, 'settings-read-only-key');
      j.notes.settingsStatus = shortText(result.state?.status);
      soft(/lacks intake:write/.test(result.state?.status ?? ''), 'Settings do not name the missing intake:write right', { status: result.state?.status });
      const fixture = article('read-only', { title: `Clipper read-only ${marker}`, paragraphs: ['A page the read-only key cannot collect.'] });
      const page = await openFixture(fixture);
      const started = new Date().toISOString();
      const popup = await shortcutCapture(page, fixture.title);
      let state = await popupState(popup);
      if (!state.saveDisabled) state = await collect(popup);
      await shot(popup, 'popup-read-only-key');
      forbidCollect(started, 'a key without intake:write must not store a clip', 201);
      j.notes.popup = { status: shortText(state.status), saved: state.saved };
      check(!state.saved, 'A key without intake:write collected a clip');
      soft(/lacks intake:write/.test(state.status), 'Popup does not name the missing intake:write right', j.notes.popup);
      const draftKept = await worker.evaluate(async url => Object.values(await chrome.storage.local.get(null))
        .some(value => value && typeof value === 'object' && value.captureUrl === url), fixture.url);
      check(draftKept, 'The draft is not kept');
      check((await itemsWithTitle(fixture.title)).length === 0, 'An item exists for the refused clip');
    },
  },
  {
    id: 'clipper-help-opens-the-guide-on-the-engine',
    goal: 'Help in the settings and in the popup opens the Web Clipper chapter on the connected engine for a collector signed in to that engine.',
    basis: ['The Web Clipper shows messages in the selected language. **Help** in the popup and in the settings opens this chapter on your engine.'],
    async run(j) {
      const chapter = page => page.getByRole('heading', { name: 'Collect web pages with the Web Clipper' }).first()
        .waitFor({ timeout: 12000 }).then(() => true, () => false);
      const openHelp = async () => {
        await options.reload();
        const help = options.locator('#help');
        await observe(help.waitFor({ state: 'visible', timeout: 8000 }), 'Settings show no Help link');
        const opened = guard(context.waitForEvent('page', { timeout: 10000 }));
        await help.click();
        const tab = await observe(opened, 'Help did not open a tab');
        await tab.waitForLoadState('domcontentloaded').catch(() => {});
        return tab;
      };
      let guidePage = await openHelp();
      j.notes.helpUrl = new URL(guidePage.url()).pathname;
      check(guidePage.url().startsWith(engineOrigin + '/'), 'Help opened a page outside the connected engine', { url: j.notes.helpUrl });
      let shown = await chapter(guidePage);
      j.notes.signedOutLanding = shown ? 'chapter' : await guidePage.getByTestId('auth-provider-api-key').count() ? 'sign-in' : 'other';
      if (!shown) {
        // The guide chapter lives in the Cockpit; a collector signs in to the engine first.
        await shot(guidePage, 'help-signed-out');
        if (j.notes.signedOutLanding !== 'sign-in') throw new ProductFailure('Help page shows neither the chapter nor a sign-in', { path: j.notes.helpUrl });
        await guidePage.getByTestId('auth-provider-api-key').click();
        const field = guidePage.locator('input[name=api_key]').filter({ visible: true }).first();
        await field.fill(collectorCockpitKey);
        await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
        await guidePage.waitForURL(/\/cockpit(?:[/?#]|$)/, { timeout: 15000 }).catch(() => {});
        // A first Cockpit sign-in shows the setup questions; the collector selects “Not now”.
        const skip = guidePage.getByTestId('setup-skip');
        j.notes.setupShown = await skip.waitFor({ timeout: 5000 }).then(() => true, () => false);
        if (j.notes.setupShown) await skip.click();
        shown = await chapter(guidePage);
        j.notes.afterSignIn = shown ? 'chapter' : new URL(guidePage.url()).pathname;
        if (!shown) {
          guidePage = await openHelp();
          shown = await chapter(guidePage);
        }
      }
      await shot(guidePage, 'help-page');
      check(shown, 'Help page does not show the Web Clipper chapter', { path: new URL(guidePage.url()).pathname });
      const fixture = article('help', { title: `Clipper help ${marker}`, paragraphs: ['Page used to open the popup for its Help link.'] });
      const page = await openFixture(fixture);
      const popup = await shortcutCapture(page, fixture.title);
      const popupHelp = await popup.locator('#help').getAttribute('href');
      j.notes.popupHelpMatches = popupHelp === guidePage.url();
      soft(popupHelp === guidePage.url(), 'Popup Help points to a different page than the settings Help', { popup: popupHelp && new URL(popupHelp).pathname });
    },
  },
  {
    id: 'clipper-shows-the-selected-language',
    goal: 'The settings show the language that is selected; after choosing Deutsch, the settings status, the popup and the context menu use German.',
    basis: ['The Web Clipper shows messages in the selected language. **Help** in the popup and in the settings opens this chapter on your engine.'],
    async run(j) {
      j.notes.freshProfile = report.freshOptions;
      if (report.freshOptions?.screenshot) j.screenshots.push(report.freshOptions.screenshot);
      soft(report.freshOptions && report.freshOptions.lang === report.freshOptions.languageSelect,
        'On first open the settings display one language while another is selected', report.freshOptions);
      await options.reload();
      const result = await submitConnection({ key: clipKey, language: 'de', until: s => s.status === DE.connectionVerified || (s.statusError && s.status) });
      await shot(options, 'settings-german');
      j.notes.settingsStatus = shortText(result.state?.status);
      soft(result.state?.status === DE.connectionVerified, 'Settings status is not German after choosing Deutsch', { status: result.state?.status });
      const fixture = article('language', { title: `Clipper language ${marker}`, paragraphs: ['Page used to check the German interface.'] });
      const page = await openFixture(fixture);
      await rightClick(page, '#p0', fixture.title);
      const menu = native(['menu-item', DE.menuPage, '--observe', '--timeout', '5']);
      execFileSync('xdotool', ['key', 'Escape'], { timeout: 3000 });
      j.notes.contextMenu = { status: menu.status, visibleItems: menu.visibleMenuItems };
      if (!menu.visibleMenuItems?.length) throw new Blocked('Native context menu not reachable through accessibility', menu);
      soft(menu.status === 'found', 'Context menu is not German', j.notes.contextMenu);
      const popup = await shortcutCapture(page, fixture.title);
      const state = await popupState(popup);
      await shot(popup, 'popup-german');
      j.notes.popup = { lang: state.lang, saveText: state.saveText };
      soft(state.saveText === DE.save && state.lang === 'de', 'Popup is not German', j.notes.popup);
    },
  },
  {
    id: 'clipper-key-is-session-only-across-browser-restart',
    goal: 'After a browser restart the settings keep the engine address and language but not the API key; the popup asks for the key, nothing is collected, and the key was never written to the profile on disk.',
    basis: ['After a browser restart, paste the key again; "Privacy" explains why.',
      '- **Your API key** sits only in the browser\'s session storage and is never written to your device. That is why you paste it again after a browser restart or a reload of the extension. A key from the **Web Clipper** preset only views and edits collected items (`intake:read`, `intake:write`), including other people\'s clips in this workspace. Revoke it in the Cockpit when you no longer need it.',
      '| "Set an engine address and API key first. …" or "Set an engine address before capturing." | Enter both in the settings (⚙) and save. After a browser restart, paste the key again. |'],
    restartsBrowser: true,
    async run(j) {
      const before = await optionsState();
      j.notes.beforeRestart = { localHoldsKey: before.localHoldsKey, sessionKey: before.sessionKey };
      await context.close();
      context = undefined;
      activeKey = undefined;
      j.notes.profileFilesWithKey = profileHolds(clipKey).length;
      await launch();
      await openOptions();
      await options.waitForFunction(() => document.querySelector('#engine-url').value, null, { timeout: 8000 }).catch(() => {});
      const after = await optionsState();
      await shot(options, 'settings-after-restart');
      j.notes.afterRestart = { engineKept: after.engineField === engineOrigin, language: after.languageSelect, keyField: after.keyFieldFilled, sessionKey: after.sessionKey };
      check(after.engineField === engineOrigin && after.languageSelect === 'en', 'Engine address or language was not kept after the restart', j.notes.afterRestart);
      check(!after.sessionKey && !after.keyFieldFilled, 'API key survived the browser restart', j.notes.afterRestart);
      check(j.notes.profileFilesWithKey === 0 && !before.localHoldsKey, 'API key was written to the browser profile on disk', { files: j.notes.profileFilesWithKey });
      const fixture = article('restart', { title: `Clipper restart ${marker}`, paragraphs: ['Page captured right after the browser restart.'] });
      const page = await openFixture(fixture);
      const started = new Date().toISOString();
      const popup = await shortcutCapture(page, fixture.title);
      const state = await popupState(popup);
      await shot(popup, 'popup-after-restart');
      forbidCollect(started, 'no collect without a key');
      j.notes.popup = { status: shortText(state.status), saveDisabled: state.saveDisabled };
      check(state.saveDisabled, 'Collect is available without an API key');
      soft(state.status === EN.needsSettings, 'Popup does not ask for the key with the documented message', j.notes.popup);
    },
  },
];

// ---------- Runner ----------
function basisLines(basis) {
  return basis.map(sentence => {
    const index = guide.findIndex(line => line.includes(sentence));
    return { quote: sentence, line: index + 1 || null, url: index >= 0 ? `${guideUrl}#L${index + 1}` : null };
  });
}
async function closeExtraPages() {
  if (!context) return;
  for (const page of context.pages()) {
    if (page !== options && !page.isClosed()) await page.close().catch(() => {});
  }
}
async function runJourney(spec) {
  const j = { id: spec.id, goal: spec.goal, expected: basisLines(spec.basis), status: 'running', claims: [], forbid: [],
    requiredOps: spec.requiredOps || [], deviations: [], notes: {}, screenshots: [], window: { started_at: new Date().toISOString() } };
  current = j;
  report.journeys.push(j);
  save();
  let timer;
  try {
    if (j.expected.some(entry => !entry.line)) throw new Blocked('Quoted guide sentence is not in the guide at this release', j.expected.filter(e => !e.line));
    if (Date.now() > SUITE_DEADLINE) throw new Blocked('Suite time budget used up before this journey');
    if (spec.setupConnection !== false) await ensureConnected();
    const timeout = guard(new Promise((_, reject) => { timer = setTimeout(() => reject(new Blocked(`Journey exceeded ${JOURNEY_TIMEOUT_MS / 1000} s`)), JOURNEY_TIMEOUT_MS); }));
    await Promise.race([guard(spec.run(j)), timeout]);
    j.status = j.deviations.length ? 'failed' : 'passed';
  } catch (error) {
    j.status = error instanceof ProductFailure ? 'failed' : 'blocked';
    j.classification = error instanceof ProductFailure ? 'documented_promise_not_met'
      : error instanceof Blocked ? 'harness_or_setup_block' : 'harness_error';
    j.error = String(error.message).split('\n')[0].slice(0, 400);
    if (error.details !== undefined) j.errorDetails = error.details;
    j.failedAt = String(error.stack ?? '').split('\n').find(line => line.includes('suite.mjs:'))?.replace(/^.*suite\.mjs:/, 'suite.mjs:').replace(/\)$/, '');
    for (const page of context?.pages() ?? []) {
      if (page.url().includes('/popup.html') || page.url().includes('/options.html')) {
        await page.screenshot({ path: join(evidence, `${j.id}--failure-${context.pages().indexOf(page)}.png`),
          mask: [page.locator('input[type=password]')] }).then(() => j.screenshots.push(`${j.id}--failure-${context.pages().indexOf(page)}.png`), () => {});
      }
    }
  } finally {
    clearTimeout(timer);
    if (j.status === 'failed' && j.deviations.length && !j.error) j.classification = 'documented_promise_not_met';
    outage.active = false;
    await closeExtraPages();
    j.window.finished_at = new Date().toISOString();
    current = undefined;
    save();
  }
}

try {
  report.stage = 'bootstrap engine and identities';
  const bootstrap = await api('/v1/bootstrap/complete', 200, { method: 'POST', key: null, body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'curator@clipper.example.test',
    tenant_name: 'Synthetic nightly clipper QA', llm_provider: 'mock', llm_api_key: 'mock' } });
  operator = bootstrap.api_key;
  const collector = await api('/v1/identity/users', 201, { method: 'POST', body: {
    email: 'collector@clipper.example.test', display_name: 'Collector', role: 'member', invite: {} } });
  await api('/v1/identity/invites/redeem', 200, { method: 'POST', key: null, body: { token: collector.invite.plaintext_token } });
  collectorId = collector.id;
  const expires = new Date(Date.now() + 60 * 60_000).toISOString();
  clipKey = (await api('/v1/identity/api-keys', 201, { method: 'POST', body: { owner_kind: 'user', owner_id: collector.id,
    name: 'Web Clipper', scopes: ['intake:read', 'intake:write'], expires_at: expires } })).plaintext_key;
  readOnlyKey = (await api('/v1/identity/api-keys', 201, { method: 'POST', body: { owner_kind: 'user', owner_id: collector.id,
    name: 'Web Clipper read only', scopes: ['intake:read'], expires_at: expires } })).plaintext_key;
  collectorCockpitKey = (await api('/v1/identity/api-keys', 201, { method: 'POST', body: { owner_kind: 'user', owner_id: collector.id,
    name: 'Collector Cockpit sign-in', expires_at: expires } })).plaintext_key;

  report.stage = 'install released extension';
  await launch();
  execFileSync('/usr/bin/python3', ['qa/exploratory/clipper-hosted/native-browser-preflight.py', join(evidence, 'native-browser-preflight.json')], { timeout: 15000 });
  const ready = await context.pages()[0].goto(engineOrigin + '/ready');
  if (ready?.status() !== 200) throw new Blocked('Chromium does not trust the fixture TLS endpoint');
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  report.browser = { version: context.browser()?.version() ?? null, extensionName: manifest.name, extensionVersion: manifest.version };
  if (manifest.name !== 'SubKit Clipper' || manifest.version !== release.version) throw new Blocked('Loaded extension is not the released Clipper', report.browser);
  await openOptions({ fresh: true });
  // First-open observation for the language journey, before anything is saved.
  report.freshOptions = await options.evaluate(() => ({ lang: document.documentElement.lang, languageSelect: document.querySelector('#language').value,
    saveButton: document.querySelector('button[type=submit]').textContent.trim() }));
  // Shows the settings as a collector first sees them (API key field masked).
  // Evidence only: a failed screenshot must never block the suite (run 45398636300).
  await options.bringToFront();
  await delay(300);
  report.freshOptions.screenshot = await shot(options, 'clipper-shows-the-selected-language--fresh-settings')
    .catch(error => { report.freshOptions.screenshotError = String(error.message).split('\n')[0]; return null; });
  report.stage = 'journeys';
  save();
  for (const spec of journeys) {
    if (ONLY.length && !ONLY.includes(spec.id)) continue;
    await runJourney(spec);
  }
  const verdicts = report.journeys.map(j => j.status);
  report.status = verdicts.includes('blocked') ? 'incomplete' : 'complete';
} catch (error) {
  report.status = 'blocked';
  report.classification = 'harness_or_setup_block';
  report.error = String(error.message).split('\n')[0];
  if (error.details !== undefined) report.errorDetails = error.details;
} finally {
  report.window.finished_at = new Date().toISOString();
  report.outageRefusals = outage.refused.length;
  await context?.close().catch(() => {});
  await engineFixture.close();
  fixtureServer.closeAllConnections();
  await new Promise(resolve => fixtureServer.close(resolve));
  save();
}
console.log(JSON.stringify({ status: report.status, stage: report.stage, journeys: report.journeys.map(j => [j.id, j.status]) }));
// Every receipt is written; do not let a lingering browser or socket handle keep
// the process (and the job) alive (validation run 45396011626 hung here).
process.exit(report.status === 'complete' ? 0 : 1);
