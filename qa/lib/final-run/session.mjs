// The Engine side of the final-run journeys (UI-24): the owner of a fresh local workspace in the Cockpit
// (Chromium), a second key of the owner that only reads back, a separate administrator for audit, executions
// and authorities, and the setup steps the journeys share. Every Node-side HTTP call is claimed in `http` for
// the Engine-log check.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { MODEL } from './provider.mjs';

export const itemsOf = data => (Array.isArray(data) ? data : data?.items ?? data?.workflows ?? data?.authorities ?? []);
const textOf = message => (message?.parts ?? []).filter(part => part.type === 'text').map(part => part.text).join('');
const fail = (condition, message) => { if (!condition) throw new Error(message); };

export async function openSession({ base, out, launchSecretFile, secrets = [], http = [], env = process.env }) {
  const browserCalls = [];
  const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), JSON.stringify(value, null, 1))
    // An approval link carries a one-time grant.
    .replace(/([?&]grant=)[^"&\s\\]+/g, '$1[redacted]');
  const save = (name, value) => writeFileSync(out + '/' + name, safe(value) + '\n');

  async function api(path, { key, method = 'GET', body, expect, headers } = {}) {
    const res = await fetch(base + path, {
      method, redirect: 'manual', signal: AbortSignal.timeout(60000),
      headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body && !headers ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    http.push({ method, path: path.split('?')[0], status: res.status });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (expect) fail([expect].flat().includes(res.status), method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? '') + ' ' + String(data?.message ?? '').slice(0, 300));
    return { status: res.status, data };
  }

  // ---- The owner in the Cockpit: one Chromium context with the local owner session --------------------
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  const browser = await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : { channel: 'chromium' }), args: ['--no-proxy-server'] });
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base) browserCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
  });
  const signIn = await context.request.post(base + '/v1/identity/local-session', {
    headers: { 'x-subkit-launch-secret': readFileSync(launchSecretFile, 'utf8').trim() },
    data: { device_id: randomUUID(), device_label: 'qa-final-run', owner: { name: 'QA Workspace Owner' } } });
  fail(signIn.ok(), 'the local owner session answered HTTP ' + signIn.status());
  const cockpit = base + '/cockpit/i/' + (await signIn.json()).installation_id;
  let csrf = '';
  /** A call with the owner's browser session (approval rules change only from there). */
  async function asOwner(path, { method = 'GET', body, expect = [200, 201] } = {}) {
    const res = await context.request.fetch(cockpit + '/api' + path, { method, headers: { origin: base, 'x-subkit-csrf': csrf }, ...(body ? { data: body } : {}) });
    const data = await res.json().catch(() => null);
    fail([expect].flat().includes(res.status()), 'owner session ' + method + ' ' + path.replace(/[0-9a-f-]{36}/g, '<id>') + ' HTTP ' + res.status() + ' ' + (data?.code ?? '') + ' ' + String(data?.message ?? '').slice(0, 300));
    return data;
  }
  csrf = (await asOwner('/v1/cockpit/bootstrap')).csrf_token;
  const me = await asOwner('/v1/identity/whoami');
  const issue = async (ownerId, name, scopes) => {
    const key = (await asOwner('/v1/identity/api-keys', { method: 'POST', body: { owner_kind: 'user', owner_id: ownerId, name,
      ...(scopes ? { scopes } : {}), expires_at: new Date(Date.now() + 7200000).toISOString() } })).plaintext_key;
    secrets.push(key);
    return key;
  };
  const acting = await issue(me.id, 'QA owner setup');
  // The owner's second key reads the owner's conversation back; a separate administrator reads everything else.
  const reader = await issue(me.id, 'QA owner independent readback');
  const auditorUser = await asOwner('/v1/identity/users', { method: 'POST', body: { email: 'qa-final-run-auditor-' + randomUUID().slice(0, 8) + '@example.test', display_name: 'QA independent auditor', role: 'admin' } });
  const auditor = await issue(auditorUser.id, 'QA independent auditor');

  async function setSetting(path, value) { await api('/v1/settings/' + path, { key: acting, method: 'PUT', expect: 200, body: { value } }); }
  /** The local, unchecked chat model of the workspace. */
  async function useLocalModel(url) {
    const connection = (await api('/v1/settings/ai/connections', { key: acting, method: 'POST', expect: 201, body: { name: 'local', kind: 'openai_compatible', base_url: url, api_key: 'synthetic-offline' } })).data;
    await api('/v1/settings/ai/roles/chat', { key: acting, method: 'PUT', expect: 200, body: { targets: [{ connection_id: connection.id, model: MODEL }] } });
    return connection.id;
  }
  /** A production connector without a sign-in on one of the fixture's origins. */
  const createConnector = async (slug, name, origin) => (await api('/v1/connectors', { key: acting, method: 'POST', expect: 201, body: {
    name, slug, driver: 'http', auth_type: 'none', environment: 'prod', base_url: origin } })).data.id;
  /** Replaces the workspace's operational rules; `adopt` names the existing connectors they reach. */
  async function setRules(rules, adopt) {
    const current = await asOwner('/v1/workspace/approval-rules');
    const egress = current.rules.filter(rule => rule.class === 'egress');
    return asOwner('/v1/workspace/approval-rules', { method: 'PUT', body: { expected_tenant_id: current.tenant_id, revision: current.revision, adopt, rules: [...egress, ...rules] } });
  }

  /** The control of a schedule time: a confirmed workflow without any request, on the same cron. Only when it ran
   *  did the schedule time really pass on this Engine with a working scheduler. */
  async function startControl(slug, cron) {
    const draft = (await api('/v1/workflows/drafts', { key: acting, method: 'POST', expect: 201, body: { definition: { name: 'Synthetic schedule control ' + slug, slug,
      trigger: { kind: 'schedule', cron, tz: 'UTC', execution_mode: 'prod' }, steps: [{ id: 'tick', kind: 'transform', language: 'javascript', expression: 'return { tick: true };' }] } } })).data;
    const path = '/v1/workflows/' + draft.workflow_id;
    const bounds = (await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=prod', { key: acting, expect: 200 })).data;
    await asOwner(path + '/execution-authorities', { method: 'POST', body: { workflow_version_id: draft.version_id, execution_environment: 'prod',
      expected_manifest_digest: bounds.digest, ...bounds.suggested_bounds, max_runs: 10, activation: { expected_current_version_id: null } } });
    return draft.workflow_id;
  }

  // ---- Independent read-back -------------------------------------------------------------------------
  const conversation = async id => (await api('/v1/conversations/' + id, { key: reader, expect: 200 })).data;
  const messages = async id => ((await conversation(id))?.messages ?? []).filter(row => ['user', 'assistant'].includes(row.role)).map(row => ({ id: row.id, role: row.role, text: textOf(row) }));
  const cards = async id => ((await api('/v1/conversations/' + id + '/cards', { key: reader, expect: 200 })).data.cards ?? [])
    .map(({ id: card, kind, state, tool_name, tool_call_id, question, payload }) => ({ id: card, kind, state, tool_name, tool_call_id, question, payload }));
  /** The conversation's pending decision as the Engine summarizes it for a resumed chat. */
  const pending = async id => {
    const row = (await conversation(id))?.resume_summary?.pending_approval ?? null;
    return row && { id: row.id ?? null, tool_name: row.tool_name ?? null, tool_call_id: row.tool_call_id ?? null, intent_kind: row.prompt?.intent_kind ?? null };
  };
  /** Which operational rule decides one operation of a connector. */
  const effectiveRule = async (connector_id, operation) => (await api('/v1/workspace/approval-rules/effective?' + new URLSearchParams({ connector_id, operation }), { key: auditor, expect: 200 })).data.operational;
  const workflowBySlug = async slug => {
    const row = itemsOf((await api('/v1/workflows', { key: auditor, expect: 200 })).data).find(entry => entry.slug === slug);
    if (!row) return null;
    const data = (await api('/v1/workflows/' + row.id, { key: auditor, expect: 200 })).data;
    return { ...(data?.workflow ?? data) };
  };
  const executions = async workflowId => itemsOf((await api('/v1/executions?workflow_id=' + workflowId, { key: auditor, expect: 200 })).data)
    .map(({ id, workflow_id, status, hold_writes, source_kind, request_source, created_at }) => ({ id, workflow_id, status, hold_writes, source_kind, request_source, created_at }));
  const allExecutions = async () => itemsOf((await api('/v1/executions?limit=100', { key: auditor, expect: 200 })).data)
    .map(({ id, workflow_id, status, hold_writes, created_at }) => ({ id, workflow_id, status, hold_writes, created_at }));
  const authorities = async workflowId => itemsOf((await api('/v1/workflows/' + workflowId + '/execution-authorities', { key: auditor, expect: 200 })).data)
    .map(({ id, workflow_version_id, execution_environment, revoked_at }) => ({ id, workflow_version_id, execution_environment, revoked_at }));
  const audit = async query => itemsOf((await api('/v1/audit-log?' + new URLSearchParams({ limit: '100', ...query }), { key: auditor, expect: 200 })).data);

  // ---- The chat ---------------------------------------------------------------------------------------
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const shot = name => page.screenshot({ path: out + '/' + name + '.png' }).catch(() => {});
  async function dismissSetup() {
    const skip = page.getByTestId('setup-skip').filter({ visible: true }).first();
    if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) { await skip.click(); await skip.waitFor({ state: 'hidden' }); }
  }
  const visit = path => page.goto(cockpit + path);
  /** Waits until the chat has answered the person's newest message: the Cockpit offers sending again and the
   *  conversation, read with the second key, ends in an assistant text that stays the same. */
  async function settled(id, timeout = 150000) {
    let still = 0, previous = '', rows = [];
    for (const end = Date.now() + timeout; Date.now() < end; await delay(700)) {
      rows = await messages(id);
      const working = (await page.getByTestId('chat-composer-submit').getAttribute('aria-label')) !== 'Send message';
      const seen = JSON.stringify(rows);
      still = !working && seen === previous && rows.at(-1)?.role === 'assistant' && rows.at(-1).text ? still + 1 : 0;
      previous = seen;
      if (still >= 3) return { answered: true, messages: rows };
    }
    return { answered: false, messages: rows };
  }
  /** Sends a chat message in the Cockpit; answers the conversation id. */
  async function send(text) {
    await page.getByTestId('chat-composer-input').fill(text);
    const posted = page.waitForResponse(res => res.request().method() === 'POST' && /\/v1\/conversations(?:\/|$)/.test(new URL(res.url()).pathname), { timeout: 30000 }).catch(() => null);
    await page.getByTestId('chat-composer-submit').click();
    const response = await posted;
    await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/, { timeout: 30000 });
    return { http: response?.status() ?? null, id: new URL(page.url()).pathname.split('/').at(-1) };
  }
  const close = async () => { await browser.close().catch(() => {}); };
  return { base, cockpit, api, asOwner, save, safe, browserCalls, http, me, keys: { acting, reader, auditor }, issue, setSetting, useLocalModel,
    createConnector, setRules, startControl, conversation, messages, cards, pending, effectiveRule, workflowBySlug, executions, allExecutions, authorities, audit, page, shot, dismissSetup, visit, settled, send, close };
}
