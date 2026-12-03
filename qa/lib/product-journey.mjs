// Shared steps for product-bearer-token journeys (QA-5 AC-0), reused by QA-7 and QA-8:
// owner session on the launcher's local Engine, a separate admin reader for independent
// readbacks, a published product workflow with a live execution authority, and the
// oidc_bearer provider plus product entry of the chapter "Product bearer tokens and caller budgets".
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export const CHAPTER_PATH = 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md';
/** Blob URL of the chapter at the pinned commit (never hard-coded: read from the pin file). */
export function chapterUrl(line) {
  const commit = JSON.parse(readFileSync(new URL('../coverage/release-pin.json', import.meta.url))).commit;
  return `https://github.com/MikeBild/subkit/blob/${commit}/${CHAPTER_PATH}#L${line}`;
}
export const now = () => new Date().toISOString();
export const UNAUTHORIZED = { code: 'unauthorized', error: 'unauthorized', message: 'invalid bearer token' };
/** True when a response body is exactly the documented 401 body of the chapter. */
export const isDocumentedRefusal = (status, body) =>
  status === 401 && JSON.stringify(Object.fromEntries(Object.entries(body ?? {}).sort())) ===
    JSON.stringify(Object.fromEntries(Object.entries(UNAUTHORIZED).sort()));

export function createJourney(id) {
  const base = process.env.QA_BASE;
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const report = { started: now(), surface: 'Engine HTTP API with the app user\'s bearer token', journey: id,
    http: [], executions: [], attempts: [] };
  let cookie, prefix, csrf;
  async function api(path, { method = 'GET', body, key, session, headers = {} } = {}) {
    const response = await fetch(base + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { connection: 'close', ...(body ? { 'content-type': 'application/json' } : {}),
        ...(key ? { authorization: 'Bearer ' + key } : {}),
        ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => null);
    report.http.push({ at: now(), method, path: new URL(path, base).pathname, status: response.status, code: result?.code ?? null });
    return { status: response.status, result, response };
  }
  async function ok(path, options, expected = [200]) {
    const { status, result } = await api(path, options);
    assert.ok([expected].flat().includes(status), (options?.method ?? 'GET') + ' ' + path + ' HTTP ' + status + ' ' + (result?.code ?? '') + ' ' + (result?.message ?? '') +
      (result?.details ? ' ' + JSON.stringify(result.details).slice(0, 300) : ''));
    return result;
  }

  /** Owner (local session plus API key) and an independent admin reader with its own key. */
  async function owner() {
    const local = await api('/v1/identity/local-session', { method: 'POST', headers: {
      'x-subkit-launch-secret': readFileSync(process.env.QA_LOCAL_LAUNCH, 'utf8').trim() },
      body: { device_id: randomUUID(), device_label: id, owner: { name: 'QA App Operator' } } });
    assert.equal(local.status, 200, 'local session HTTP ' + local.status);
    cookie = local.response.headers.getSetCookie()[0].split(';')[0];
    prefix = '/cockpit/i/' + local.result.installation_id + '/api';
    csrf = (await ok(prefix + '/v1/cockpit/bootstrap', { session: true })).csrf_token;
    const me = await ok(prefix + '/v1/identity/whoami', { session: true });
    const key = (await ok(prefix + '/v1/identity/api-keys', { session: true, method: 'POST',
      body: { name: 'QA app operator key', owner_kind: 'user', owner_id: me.id } }, [201])).plaintext_key;
    const readerUser = await ok('/v1/identity/users', { key, method: 'POST', body: {
      email: 'qa-usage-reader@example.test', display_name: 'QA workspace admin reading usage', role: 'admin' } }, [201]);
    const reader = (await ok('/v1/identity/api-keys', { key, method: 'POST', body: {
      owner_kind: 'user', owner_id: readerUser.id, name: 'QA independent reader' } }, [201])).plaintext_key;
    const whoami = await ok('/v1/identity/whoami', { key });
    return { key, reader, ownerId: me.id, readerId: readerUser.id, whoami };
  }

  /** A saved product workflow (transform only) with an active version and a live authority. */
  async function publishProductWorkflow(key, product, extra = {}) {
    const marker = 'product-run-' + randomUUID().slice(0, 8);
    const draft = await ok('/v1/workflows/drafts', { key, method: 'POST', body: { definition: {
      name: 'QA product greeting', slug: 'qa-product-greeting', product_id: product,
      required_caller_kind: 'user',
      input_schema: { type: 'object', required: ['note'], properties: { note: { type: 'string' } } },
      steps: [{ id: 'receipt', kind: 'transform', language: 'javascript',
        expression: `return {result_markdown: "${marker}: " + input.input.note};` }],
      ...(typeof extra === 'function' ? extra(marker) : extra),
    } } }, [201]);
    await activate(key, draft);
    return { id: draft.workflow_id, marker };
  }

  /** The owner's human-session approval of a saved draft: a live execution authority that activates it. */
  async function activate(key, draft, environment = 'prod') {
    const path = '/v1/workflows/' + draft.workflow_id;
    const bounds = await ok(path + '/versions/' + draft.version_id + '/authority-preview?environment=' + environment, { key });
    const granted = await api(prefix + path + '/execution-authorities', { session: true, method: 'POST', body: {
      workflow_version_id: draft.version_id, execution_environment: environment, expected_manifest_digest: bounds.digest,
      ...bounds.suggested_bounds, max_runs: 10, activation: { expected_current_version_id: null } } });
    assert.ok([200, 201].includes(granted.status), 'execution authority HTTP ' + granted.status + ' ' + (granted.result?.code ?? ''));
  }

  /** The chapter's configuration through runtime configuration: one saved and activated revision. */
  async function configureProduct(key, { issuer, product, audience, workflowId, tenantSlug, extra = {} }) {
    const provider = { protocol: 'oidc_bearer', id: 'app-accounts', label: 'App account', issuer_url: issuer.url,
      audience, algorithms: ['ES256'], product_id: product, tenant_slug: tenantSlug,
      required_claims: [{ path: 'idp', equals: 'primary' }, { path: 'claims.tier', equals: 'member' }],
      reject_anonymous: true, clock_tolerance_s: 30, ...extra };
    const runtime = await ok('/v1/settings/runtime', { key });
    const saved = await ok('/v1/settings', { key, method: 'PATCH', body: { scope: 'global', expected_revision: runtime.saved_revision,
      changes: { products: { [product]: { execution_environment: 'prod', assistant_workflow_id: workflowId, budget_bucket: 'assistant' } },
        'auth.providers': [{ protocol: 'api_key', id: 'api-key', label: 'SubKit API key' }, provider] } } });
    const active = await ok('/v1/settings/revisions/' + saved.saved_revision + '/activate', { key, method: 'POST', body: {} });
    assert.equal(active.activation_status, 'active');
    for (let i = 0; i < 30; i++) {
      const providers = (await ok('/v1/settings/auth.providers', { key })).value;
      if (providers.some(p => p.protocol === 'oidc_bearer' && p.issuer_url === issuer.url)) return provider;
      await delay(1000);
    }
    throw new Error('activated oidc_bearer provider is absent from the effective settings');
  }

  /** The app's request: run the saved workflow with only {workflow_id, idempotency_key, async, input}. */
  async function runAsApp(token, workflowId, note, { input = { note }, idempotencyKey = randomUUID() } = {}) {
    const started = await api('/v1/executions', { key: token, method: 'POST',
      body: { workflow_id: workflowId, idempotency_key: idempotencyKey, async: false, input } });
    const executionId = started.result?.execution_id ?? null;
    if (executionId) report.executions.push(executionId);
    let readback = null;
    if (executionId) {
      for (let i = 0; i < 30; i++) {
        readback = await api('/v1/executions/' + executionId, { key: token });
        if (!['queued', 'pending', 'running'].includes(readback.result?.status)) break;
        await delay(500);
      }
    }
    return { status: started.status, body: started.result, executionId, appReadStatus: readback?.result?.status ?? null,
      appRead: readback?.result ?? null };
  }

  /** The app's read of a run's result (`GET /v1/executions/{id}/result` with the user's token). */
  async function result(token, executionId) {
    const { status, result: body } = await api('/v1/executions/' + executionId + '/result', { key: token });
    return { status, body };
  }

  /** The app's own read of its user's daily quota (`GET /v1/budget` with the user's token). */
  async function budget(token) {
    const { status, result } = await api('/v1/budget', { key: token });
    return { status, body: result };
  }

  /** Independent read with the admin reader's own key: the users of the workspace other than the
   * operator and the reader. The executions are confirmed by the Engine log (qa/lib/verify-log.py):
   * on v13.2.0 an admin key gets 404 for a product caller's execution. */
  async function adminView(reader, knownUserIds) {
    const listed = await ok('/v1/identity/users', { key: reader });
    const productUsers = (listed.items ?? listed.users ?? listed).filter(user => !knownUserIds.includes(user.id))
      .map(user => ({ role: user.role ?? user.role_name ?? null, email_domain: String(user.email ?? '').split('@')[1] ?? null }));
    return { productUsers };
  }

  function finish(row) {
    report.finished = now();
    report.verdict_before_log_check = row.status;
    report.attempts = [row];
    writeFileSync(process.env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
  }
  /** The Cockpit API prefix of the owner's browser session (`/cockpit/i/<installation>/api`), after owner(). */
  const cockpitPrefix = () => prefix;
  return { api, ok, owner, activate, publishProductWorkflow, configureProduct, runAsApp, budget, result, adminView, finish, report,
    prefix: cockpitPrefix };
}

/** Run a journey: build the row, call `body`, map assertion errors to failed and the rest to inconclusive. */
export async function runJourney(row, body) {
  try {
    await body(row);
  } catch (error) {
    row.error = String(error.message).slice(0, 500);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

/** QA_FLIP_EXPECTATION=1 flips the main expectation (mutation check, AC-4). */
export const flipped = () => process.env.QA_FLIP_EXPECTATION === '1';

/** QA-8: the per-user daily quota of the chapter ("Daily quota per caller"), limit 1 per local day. */
export const DAILY_QUOTA = { bucket: 'assistant', limit: 1, tz: 'Europe/Berlin', unit: 'unit', lease_ms: 60000,
  billable_steps: ['receipt'], max_metered: 5, commit_when: 'true', attach_usage_as: 'usage' };
/** Definition extension for publishProductWorkflow: the guard, a `unit` input, and a step that
 * fails (before any billable request) when the note is `fail`. The chapter: "A sensitive product workflow". */
export const quotaWorkflow = marker => ({
  input_schema: { type: 'object', required: ['unit', 'note'], properties: { unit: { type: 'string' }, note: { type: 'string' } } },
  execution_privacy: 'sensitive', execution_guards: { caller_daily_limit: DAILY_QUOTA },
  steps: [{ id: 'receipt', kind: 'transform', language: 'javascript',
    expression: `if (input.input.note === "fail") throw new Error("qa planned failure"); return {result_markdown: "${marker}: " + input.input.note};` }],
});
/** Local calendar day (YYYY-MM-DD) and wall-clock time of an instant in an IANA zone. */
export function localParts(instant, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(instant)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}
/** True when `budget` is the documented `{usedToday, dailyLimit, day, resetsAt}` for `used` of
 * DAILY_QUOTA at instant `at`: today's local day and the next local midnight of DAILY_QUOTA.tz. */
export function isBudget(read, used, at) {
  const b = read?.body ?? {};
  if (read?.status !== 200 || b.usedToday !== used || b.dailyLimit !== DAILY_QUOTA.limit) return false;
  const today = localParts(at, DAILY_QUOTA.tz).day;
  const reset = Date.parse(b.resetsAt);
  const next = localParts(reset, DAILY_QUOTA.tz);
  return b.day === today && reset > Date.parse(at) && reset - Date.parse(at) <= 25 * 3600e3 &&
    next.time === '00:00:00' && next.day > today;
}
/** The usage the guard attaches under DAILY_QUOTA.attach_usage_as to the result read (`{result: {...}}`). */
export const usageOf = read => read?.status === 200 ? read.body?.result?.[DAILY_QUOTA.attach_usage_as] ?? null : null;
