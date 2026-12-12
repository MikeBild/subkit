// Shared steps of the QA-12 attention-overview journeys (features/QA-12-1331-attention-overview/spec.md):
// a local workspace administrator with a session and API keys, an independent reader key, HTTP
// connectors to the local synthetic vendor (qa/lib/retiring-vendor.mjs), an approved one-step request
// workflow, and readers for GET /v1/attention, the Cockpit overview rows and the Engine log.
// The pure helpers at the top are unit-tested in attention-journey.test.mjs.
import { startIssuer } from './oidc-issuer.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// ---- pure helpers -------------------------------------------------------------------------------

export function revisionApplied(lines, revision) {
  return lines.some(line => {
    try {
      const event = JSON.parse(line);
      return event.action === 'revision.applied' && event.revision === revision;
    } catch { return false; }
  });
}

export function deprecationEvent(lines, connectorId) {
  for (const line of lines) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event?.action === 'connector.endpoint.deprecated' && event.connector_id === connectorId) {
      return { connector_id: event.connector_id, sunset: event.sunset ?? null };
    }
  }
  return null;
}

export const attentionItem = (body, connectorId) => (body?.items ?? []).find(item => item.id === `connector:${connectorId}`) ?? null;

export const rowByName = (rows, name) => rows.find(row => row.name === name) ?? null;

// A Cockpit reading after a step counts only when the overview has loaded (its list or its empty
// state is rendered, no skeleton), the target is where the step put it, and the reading equals the
// previous one: a half-rendered page must not be taken for the Cockpit's answer.
export function settledReading(previous, current, placed) {
  return Boolean(current?.loaded) && placed(current.state) && Boolean(previous?.loaded)
    && JSON.stringify(previous.state) === JSON.stringify(current.state);
}

// Whether the overview list has loaded (pages/overview.tsx: attention-list or attention-empty, and
// no attention-list-loading skeleton). Runs in the page.
export const overviewLoaded = page => page.evaluate(() =>
  Boolean(document.querySelector('[data-testid="attention-list"],[data-testid="attention-empty"]'))
  && !document.querySelector('[data-testid="attention-list-loading"]'));

export const isTerminal = status => !['queued', 'pending', 'running'].includes(status);

// ---- the journey's shell ------------------------------------------------------------------------

const now = () => new Date().toISOString();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function engineClient(base, report) {
  async function http(path, { method = 'GET', key, body, headers = {} } = {}) {
    const response = await fetch(base + path, {
      method, signal: AbortSignal.timeout(20000),
      headers: { connection: 'close', ...(key ? { authorization: 'Bearer ' + key } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => null);
    report.http.push({ at: now(), method, path: new URL(path, base).pathname, status: response.status, trace_id: response.headers.get('x-trace-id'), code: result?.code ?? null });
    return { status: response.status, result, response };
  }
  return { http };
}

// Only route, status and trace ID enter the receipt. Query strings, cookies and
// the identity provider's authorization code stay inside the browser session.
function observeBrowser(page, base, report, recordStream = false) {
  report.browser ??= [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== base || !(url.pathname.endsWith('/v1/attention')
      || url.pathname.startsWith('/v1/identity/login/')
      || (recordStream && url.pathname.endsWith('/v1/cockpit/events/stream')))) return;
    report.browser.push({ at: now(), method: response.request().method(), path: url.pathname,
      status: response.status(), trace_id: response.headers()['x-trace-id'] });
  });
}

export async function overviewPage({ browser, base, admin, language = 'en', recordStream = false }) {
  const context = await browser.newContext({ locale: language === 'de' ? 'de-DE' : 'en-US', timezoneId: 'UTC',
    viewport: { width: Number(process.env.QA_VIEWPORT_WIDTH ?? 1280), height: 900 } });
  await context.addCookies(admin.cookies);
  const page = await context.newPage();
  observeBrowser(page, base, admin.report, recordStream);
  page.setDefaultTimeout(15000);
  return { context, page };
}

export async function openAttentionSurface(page) {
  const overview = page.getByTestId('nav-overview');
  const toggle = page.getByTestId('sidebar-trigger');
  const inbox = page.getByTestId('nav-intake');
  await overview.or(toggle).or(inbox).first().waitFor({ state: 'attached' });
  if (await overview.count() || await toggle.count()) {
    return { surface: 'overview', readRows: () => overviewRows(page), isLoaded: () => overviewLoaded(page) };
  }
  await inbox.click();
  await page.getByTestId('inbox-page').waitFor();
  // Both callers seed connector incidents before opening the collection.
  const readRows = () => inboxRows(page);
  return { surface: 'inbox', readRows, isLoaded: async () => (await readRows()).length > 0 };
}

export async function openOverviewNavigation(page, surface = 'overview') {
  if (surface === 'inbox') {
    await page.getByTestId('nav-intake').waitFor({ state: 'visible' });
    return async () => {};
  }
  const toggle = page.getByTestId('sidebar-trigger');
  const nav = page.getByTestId('nav-overview');
  const hidden = !await nav.isVisible();
  const collapsed = await toggle.getAttribute('aria-expanded') === 'false';
  if (collapsed) await toggle.click();
  await nav.waitFor({ state: 'visible' });
  return async () => {
    if (!collapsed) return;
    if (hidden) {
      await page.keyboard.press('Escape');
      await nav.waitFor({ state: 'hidden' });
    } else {
      await toggle.click();
    }
  };
}

// Runs inside Chromium. An absent badge means zero only when its navigation
// link is visible. Sample more frequently than 50 ms so scheduler jitter can
// be measured against the fixed maximum gap in the receipt.
export function renderedOverviewCount(options = false) {
  const sample = options === true || options.sample === true;
  const selector = options.surface === 'inbox' ? 'nav-intake' : 'nav-overview';
  function read() {
    const nav = document.querySelector('[data-testid="' + selector + '"]');
    if (!nav?.checkVisibility()) return null;
    const badge = nav.querySelector('[data-testid="' + selector + '-count"]');
    if (!badge) return 0;
    return badge.checkVisibility() && /^\d+$/.test(badge.innerText.trim()) ? Number(badge.innerText.trim()) : null;
  }
  if (sample) {
    const capture = () => window.__qaBadge.push({ t: Date.now(), v: read() });
    window.__qaBadge = [];
    capture();
    window.__qaBadgeTimer = setInterval(capture, 8);
  }
  return read();
}

// Bootstrap only configures the isolated server. All browser actions and the
// administrator's API key derive from the subsequent local OIDC session.
export async function workspaceAdmin(options) {
  const email = 'admin@attention.example.test';
  const issuer = await startIssuer({ browserLogin: { email, redirectOrigin: options.base } });
  try {
    return await signInAdmin(options, email, issuer.url);
  } finally {
    options.report.issuer_events = issuer.events.map(({ event }) => event);
    await issuer.close();
  }
}

async function signInAdmin({ http, browser, base, report, label, check }, email, issuer) {
  const initialized = await http('/v1/bootstrap/complete', { method: 'POST', body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: email,
    tenant_name: 'Attention QA', llm_provider: 'mock', llm_api_key: 'mock' } });
  check('F-1 initialize synthetic workspace', 200, initialized.status);
  const owner = initialized.result;
  const tenant = await http('/v1/identity/tenants/' + owner.tenant_id, { key: owner.api_key });
  check('F-1 read initialized tenant', 200, tenant.status);
  for (const [setting, value] of [
    ['server.public_base_url', base],
    ['auth.providers', [
      { protocol: 'api_key', id: 'api-key', label: 'SubKit API key' },
      { protocol: 'oidc', id: 'qa-oidc', label: 'QA identity provider', issuer_url: issuer,
        client_id: 'qa-desktop-fixture', scopes: 'openid profile email', tenant_slug: tenant.result.slug,
        signup_policy: 'existing_tenant', link_by_email: true },
    ]],
  ]) {
    const saved = await http('/v1/settings/' + setting, { method: 'PUT', key: owner.api_key, body: { value } });
    check('F-1 configure ' + setting, 200, saved.status);
  }
  const settings = await http('/v1/settings', { key: owner.api_key });
  const revision = settings.result?.active_revision;
  check('F-1 read OIDC provider revision', true, settings.status === 200 && Number.isInteger(revision));
  for (let attempt = 0; attempt < 40 && !revisionApplied(engineLogLines(process.env.QA_ENGINE_LOG), revision); attempt++) await pause(250);
  check('F-1 OIDC provider revision applied', true, revisionApplied(engineLogLines(process.env.QA_ENGINE_LOG), revision));
  const login = await browser.newPage({ locale: 'en-US' });
  observeBrowser(login, base, report);
  let cookies;
  let cockpit;
  try {
    await login.goto(base + '/v1/identity/login/start');
    await login.getByTestId('auth-provider-sso').click();
    await login.waitForURL(url => url.origin === issuer && url.pathname === '/authorize');
    await login.getByTestId('qa-oidc-continue').click();
    await login.waitForURL(url => url.origin === base && url.pathname.startsWith('/cockpit'));
    cockpit = new URL(login.url()).pathname;
    cookies = await login.context().cookies(base);
  } finally {
    await login.close();
  }
  const prefix = cockpit.match(/^\/cockpit\/i\/[^/]+/)?.[0];
  const apiPrefix = prefix ? prefix + '/api' : '';
  const cookie = cookies.map(c => c.name + '=' + c.value).join('; ');
  const session = { cookie, origin: base };
  const boot = await http(apiPrefix + '/v1/cockpit/bootstrap', { headers: session });
  check('F-2 OIDC session belongs to the workspace administrator', [200, 'admin', owner.user_id],
    [boot.status, boot.result?.principal?.role_name, boot.result?.principal?.id]);
  const csrf = boot.result?.csrf_token ?? '';
  const issued = await http(apiPrefix + '/v1/identity/api-keys', { method: 'POST', headers: { ...session, 'x-subkit-csrf': csrf },
    body: { owner_kind: 'user', owner_id: boot.result?.principal?.id, name: label } });
  check('F-3 POST /v1/identity/api-keys', 201, issued.status);
  const key = issued.result.plaintext_key;
  const reader = await http('/v1/identity/users', { method: 'POST', key, body: {
    email: `reader-${randomUUID().slice(0, 8)}@attention-qa.example`, display_name: 'QA-12 independent reader', role: 'admin' } });
  const readerKey = (await http('/v1/identity/api-keys', { method: 'POST', key,
    body: { owner_kind: 'user', owner_id: reader.result?.id, name: 'QA-12 reader' } })).result?.plaintext_key;
  const who = await http('/v1/identity/whoami', { key: readerKey });
  check('F-4 independent reader key', [200, true], [who.status, who.status === 200 && who.result?.id !== boot.result?.principal?.id]);
  // The vendor is a synthetic server on this computer's loopback: request steps reach it only with
  // the workspace's egress mode set to permissive (as in qa/exploratory/vault-connector-rotation).
  const egress = await http('/v1/settings/egress.mode', { method: 'PUT', key, body: { value: 'permissive' } });
  check('F-4b PUT /v1/settings/egress.mode permissive', true, egress.status >= 200 && egress.status < 300);
  return { key, readerKey, prefix: apiPrefix, session, csrf, cockpit, cookie, cookies, report };
}

export async function createConnector({ http, key, check }, { name, slug, baseUrl }) {
  const created = await http('/v1/connectors', { method: 'POST', key, body: {
    slug, name, driver: 'http', auth_type: 'none', environment: 'dev', base_url: baseUrl } });
  check(`F-5 POST /v1/connectors ${slug}`, 201, created.status);
  return created.result.id;
}

// A one-step GET request workflow through the connector, approved by the administrator's session
// (activate-draft with the authority preview's digest), then run once and awaited.
export async function runApprovedRequest({ http, admin, check }, { connectorId, path, slug }) {
  const draft = await http('/v1/workflows/drafts', { method: 'POST', key: admin.key, body: { definition: {
    name: `QA-12 ${slug}`, slug, steps: [{ id: 'read', kind: 'request', method: 'GET', connector_id: connectorId, path }] } } });
  check(`F-6 POST /v1/workflows/drafts ${slug}`, 201, draft.status);
  const workflow = '/v1/workflows/' + draft.result.workflow_id;
  const preview = await http(`${workflow}/versions/${draft.result.version_id}/authority-preview?environment=dev`, { key: admin.key });
  const approved = await http(admin.prefix + workflow + '/activate-draft', { method: 'POST',
    headers: { ...admin.session, 'x-subkit-csrf': admin.csrf }, body: { workflow_version_id: draft.result.version_id,
      expected_current_version_id: null, expected_manifest_digest: preview.result?.digest, execution_environment: 'dev' } });
  check(`F-7 approve ${slug} (activate-draft)`, 200, approved.status);
  const started = await http('/v1/executions', { method: 'POST', key: admin.key, body: {
    source: 'saved', workflow_id: draft.result.workflow_id, input: {}, idempotency_key: `qa12-${slug}-${randomUUID()}` } });
  check(`F-8 POST /v1/executions ${slug}`, [true], [[200, 201, 202].includes(started.status)]);
  const execution = '/v1/executions/' + started.result.execution_id;
  for (let attempt = 0; attempt < 60; attempt++) {
    const detail = await http(execution, { key: admin.key });
    if (isTerminal(detail.result?.status)) {
      const steps = await http(execution + '/steps', { key: admin.key });
      const step = (steps.result?.items ?? []).find(item => item.step_key === 'read');
      return { execution_id: started.result.execution_id, status: detail.result.status, step_status: step?.status ?? null,
        step_error: step?.error?.code ?? null };
    }
    await pause(300);
  }
  throw new Error(`execution of ${slug} did not settle`);
}

export async function connectorState({ http }, readerKey, connectorId) {
  const readback = await http('/v1/connectors/' + connectorId, { key: readerKey });
  const attention = await http('/v1/attention', { key: readerKey });
  return { readback: { status: readback.status, health_error_code: readback.result?.health_error_code ?? null },
    attention: attentionItem(attention.result, connectorId), attention_body: attention.result };
}

export const engineLogLines = file => readFileSync(file, 'utf8').split('\n').filter(Boolean);

// InboxPage maps attention subjects to Collection titles and status sentences to subtitles
// (apps/cockpit/src/features/inbox/model/inbox-items.ts). Opted-in journeys use this reader.
export async function inboxRows(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="inbox-page"] [data-slot="collection"] li[id*="-attention:connector:"]')]
    .map(e => {
      const title = e.querySelector('span[title]');
      const heading = title?.closest('button') ?? title?.parentElement;
      const sections = [];
      for (let p = e.parentElement; p; p = p.parentElement) if (p.dataset?.testid) sections.push(p.dataset.testid);
      return { testid: e.id, name: title?.textContent?.trim() ?? null,
        hint: heading?.nextElementSibling?.textContent?.trim() ?? null,
        text: e.innerText ?? [...e.querySelectorAll("span")].filter(part => !part.querySelector("span")).map(part => part.textContent).join("\n"), sections,
        attributes: Object.fromEntries([...e.attributes].map(a => [a.name, a.value])) };

    }));
}

// The Cockpit overview rows under "Needs you" (data-testid attention-item-<n>, pages/overview.tsx at
// the pinned commit): link text, hint and the whole visible row text including the badge.
export async function overviewRows(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid]')]
    .filter(e => /^attention-item-\d+$/.test(e.getAttribute('data-testid')))
    .map(e => {
      const id = e.getAttribute('data-testid');
      const sections = [];
      for (let p = e.parentElement; p; p = p.parentElement) if (p.dataset?.testid) sections.push(p.dataset.testid);
      return { testid: id, name: e.querySelector(`[data-testid="${id}-open"]`)?.textContent?.trim() ?? null,
        hint: e.querySelector(`[data-testid="${id}-text"]`)?.textContent?.trim() ?? null,
        text: e.innerText, sections, attributes: Object.fromEntries([...e.attributes].map(a => [a.name, a.value])) };
    }));
}

// Opens the selected surface (Overview by default) in a browser context with the session cookie, UI language and UTC clock and
// waits until every expected connector name is listed (or the time is up), then returns the rows.
export async function readOverview({ browser, base, admin, language, names, results, shot, surface = "overview" }) {
  const { page, context } = await overviewPage({ browser, base, admin, language });
  try {
    const path = surface === "inbox"
      ? (admin.cockpit.match(/^\/cockpit\/i\/[^/]+/)?.[0] ?? "/cockpit") + "/intake"
      : admin.cockpit;
    await page.goto(base + path);
    const skip = page.getByTestId('setup-skip');
    if (await skip.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) await skip.click();
    let rows = [];
    for (let attempt = 0; attempt < 20; attempt++) {
      rows = await (surface === "inbox" ? inboxRows(page) : overviewRows(page));
      if (names.every(name => rowByName(rows, name))) break;
      await pause(500);
      if (attempt % 6 === 5) await page.reload();
    }
    const lang = await page.evaluate(() => document.documentElement.lang);
    if (shot) await page.screenshot({ path: `${results}/${shot}-${language}.jpg`, type: 'jpeg', quality: 70 });
    return { lang, rows };
  } finally {
    await context.close();
  }
}
