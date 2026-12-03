import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const env = process.env;
const report = {
  release: env.QA_RELEASE_TAG, engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA, machine_sha256: env.QA_FIRST_MACHINE_SHA,
  http: [], provider: [], receiver: [], cases: [],
};
let key;
const get = async path => ensure(await call(path), 200, path);
async function call(path, { method = 'GET', body, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  report.http.push({ method, path, status: response.status });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
async function signIn(browser) {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC',
    viewport: { width: 1720, height: 1000 }, serviceWorkers: 'block' });
  await context.route('**/*', route => [env.QA_BASE, origin].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return page;
}
const signal = 'connector.oauth.signin_finished';
const output = env.QA_FIRST_OUTPUT;
const hash = value => createHash('sha256').update(value).digest('base64url');
const nonce = () => randomBytes(24).toString('hex');
const pending = new Map();
const codes = new Map();
const clientSecret = nonce();
let origin;
function claims(data = {}) {
  const { connector_id, connector_slug, attention_id, outcome, reason } = data;
  return { connector_id, connector_slug, attention_id, outcome, reason };
}
const provider = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    const callback = env.QA_BASE + '/v1/oauth/callback';
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (url.pathname === '/.well-known/openid-configuration') return json(200, {
      issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token',
      response_types_supported: ['code'], token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
    });
    if (url.pathname === '/robots.txt') return res.writeHead(200).end('User-agent: *\nAllow: /\n');
    if (url.pathname === '/authorize' && req.method === 'GET') {
      assert.equal(url.searchParams.get('redirect_uri'), callback);
      assert.equal(url.searchParams.get('response_type'), 'code');
      const request = nonce();
      pending.set(request, url.searchParams);
      report.provider.push({ action: 'consent_shown', client: url.searchParams.get('client_id') });
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(
        '<h1>Synthetic provider consent</h1><form method="post" action="/decision?request=' + request +
        '"><button name="decision" value="allow">Allow</button><button name="decision" value="deny">Deny</button></form>');
    }
    if (req.method !== 'POST') return json(200, { fixture: 'owned' });
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const form = new URLSearchParams(bytes.toString());
    if (url.pathname === '/decision') {
      const request = url.searchParams.get('request');
      const authorization = pending.get(request);
      assert(authorization);
      pending.delete(request);
      const destination = new URL(callback);
      destination.searchParams.set('state', authorization.get('state'));
      const decision = form.get('decision');
      report.provider.push({ action: decision, client: authorization.get('client_id') });
      if (decision === 'allow') {
        const code = nonce();
        codes.set(code, authorization);
        destination.searchParams.set('code', code);
      } else {
        assert.equal(decision, 'deny');
        destination.searchParams.set('error', 'access_denied');
      }
      return res.writeHead(303, { Location: destination.href }).end();
    }
    if (url.pathname === '/token') {
      const code = form.get('code');
      const authorization = codes.get(code);
      assert(authorization);
      codes.delete(code);
      const client = authorization.get('client_id');
      assert.equal(form.get('redirect_uri'), callback);
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(hash(form.get('code_verifier')), authorization.get('code_challenge'));
      assert(form.get('client_secret') === clientSecret && form.get('client_id') === client ||
        req.headers.authorization === 'Basic ' + Buffer.from(client + ':' + clientSecret).toString('base64'));
      report.provider.push({ action: 'token_exchange', client, status: 200, pkce: 'verified' });
      return json(200, { access_token: nonce(), token_type: 'Bearer', expires_in: 3600, scope: 'read' });
    }
    if (url.pathname === '/events') {
      const body = JSON.parse(bytes);
      report.receiver.push({ type: body.type ?? body.event, ...claims(body.data), execution_id: body.data?.execution_id,
        signed: Boolean(req.headers['webhook-signature']), delivery_id: req.headers['webhook-id'] });
      return res.writeHead(204).end();
    }
    return res.writeHead(404).end();
  } catch {
    report.provider.push({ action: 'fixture_request_rejected', route: req.url.split('?')[0] });
    return res.writeHead(400).end();
  }
});
async function connector(name, slug) {
  const response = await call('/v1/connectors', { method: 'POST', body: {
    name, slug, driver: 'http', base_url: origin, auth_type: 'oauth2',
    config: { oauth: { issuer_url: origin, client_id: slug, client_secret: clientSecret, scope: 'read' } },
  } });
  const row = ensure(response, 201, 'create owned OAuth connector');
  return { id: row.id, name, slug };
}
async function state(item) {
  const row = await get('/v1/connectors/' + item.id);
  const metadata = await get('/v1/connectors/' + item.id + '/credential');
  return { health: row.health_state, needs_reauth: row.needs_reauth,
    credential_mode: metadata?.mode ?? null, credential_present: Boolean(metadata) };
}
async function stream() {
  const frames = [];
  const abort = new AbortController();
  const response = await fetch(env.QA_BASE + '/v1/cockpit/events/stream', {
    headers: { Authorization: 'Bearer ' + key }, signal: abort.signal,
  });
  report.http.push({ method: 'GET', path: '/v1/cockpit/events/stream', status: response.status });
  assert.equal(response.status, 200, 'signed Cockpit stream');
  const pump = (async () => {
    let buffer = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk.replaceAll('\r', '');
      let split;
      while ((split = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        if (frame.split('\n').includes('event: ' + signal)) {
          const line = frame.split('\n').find(line => line.startsWith('data: '));
          if (line) frames.push(claims(JSON.parse(line.slice(6))));
        }
      }
    }
  })().catch(error => { if (!abort.signal.aborted) throw error; });
  return { frames, close: async () => { abort.abort(); await pump; } };
}
const wait = async test => {
  for (let i = 0; i < 30; i++) {
    if (await test()) return true;
    await pause(300);
  }
  return false;
};
async function receiverControl(page) {
  const control = ensure(await call('/v1/subscriptions', { method: 'POST', body: {
    event_pattern: 'execution.succeeded', target_url: origin + '/events', secret: nonce(), active: true,
  } }), 201, 'same receiver control subscription');
  const definition = { name: 'OAuth webhook receiver control', slug: 'oauth-receiver-control', steps: [{
    id: 'result', kind: 'transform', language: 'javascript',
    expression: 'return { result_markdown: "Synthetic webhook receiver control" };',
  }] };
  const draft = ensure(await call('/v1/workflows/drafts', { method: 'POST', body: { definition } }), 201, 'control draft');
  const path = '/v1/workflows/' + draft.workflow_id;
  const preview = await get(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  const authority = await page.evaluate(async ({ path, body }) => {
    const bootstrapResponse = await fetch('/v1/cockpit/bootstrap');
    const session = await bootstrapResponse.json();
    const res = await fetch(path + '/execution-authorities', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-subkit-csrf': session.csrf_token },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }, { path, body: {
    workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from,
    valid_until: preview.suggested_bounds.valid_until, max_runs: 2,
    activation: { expected_current_version_id: null },
  } });
  const authorization = ensure(authority, 201, 'control workflow approval');
  const run = ensure(await call('/v1/executions', { method: 'POST', body: {
    source: 'saved', workflow_id: draft.workflow_id, input: {}, execution_authority_id: authorization.id,
  } }), 200, 'control workflow run');
  const received = await wait(() => report.receiver.some(
    row => row.type === 'execution.succeeded' && row.execution_id === run.execution_id && row.signed));
  const persisted = await get('/v1/executions/' + run.execution_id);
  report.control = { execution_id: run.execution_id, status: persisted.status, received,
    deliveries: (await get('/v1/subscriptions/' + control.id + '/deliveries')).items.map(deliverySummary) };
  assert(received && persisted.status === 'succeeded', 'same receiver positive control');
}
const deliverySummary = row =>
  ({ event_type: row.event_type, status: row.status, attempt: row.attempt, response_code: row.response_code });
try {
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + provider.address().port;
  assert.equal((await get('/health')).version, report.release.slice(1));
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'connector-operator@example.test',
    tenant_name: 'Synthetic connector sign-in', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'workspace bootstrap');
  key = boot.api_key;
  ensure(await call('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } }),
    200, 'documented networking for disposable self-hosted instance');
  const allow = await connector('Consent fixture', 'consent-fixture');
  const deny = await connector('Denial fixture', 'denial-fixture');
  const sibling = await connector('Untouched fixture', 'untouched-fixture');
  const subscription = ensure(await call('/v1/subscriptions', { method: 'POST', body: {
    event_pattern: signal, target_url: origin + '/events', secret: nonce(), active: true,
  } }), 201, 'sign-in event subscriber');
  report.subscription_id = subscription.id;
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic connector operator browser',
  } }), 201, 'operator browser key').plaintext_key;
  const { chromium } = await import(pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href);
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    const page = await signIn(browser);
    await receiverControl(page);
    const observer = { page: await page.context().newPage() };
    const events = await stream();
    try {
      await observer.page.goto(env.QA_BASE + '/cockpit/connectors');
      await observer.page.getByText(allow.name, { exact: true }).waitFor();
      let observerNavigations = 0;
      observer.page.on('framenavigated', frame => { if (frame === observer.page.mainFrame()) observerNavigations++; });
      for (const [item, decision] of [[allow, 'Allow'], [deny, 'Deny']]) {
        const row = {
          item, decision,
          expected: decision === 'Allow'
            ? 'The selected connector gains a credential and the open Cockpit list reacts to one success signal without navigation.'
            : 'The selected connector remains disconnected and the open Cockpit list reports the denial from one provider_error signal.',
          before: await state(item), sibling_before: await state(sibling),
        };
        report.cases.push(row);
        await page.goto(env.QA_BASE + '/cockpit/connectors/' + item.id);
        const button = page.getByRole('button', { name: /^(Sign in|Sign in again|Connect account)$/i }).first();
        await button.click();
        await page.getByRole('heading', { name: 'Synthetic provider consent' }).waitFor();
        await page.getByRole('button', { name: decision, exact: true }).click();
        await page.waitForURL(url => url.origin === env.QA_BASE);
        row.stream_observed = await wait(() => events.frames.some(frame => frame.connector_id === item.id));
        row.subscription_observed = await wait(() => report.receiver.some(frame => frame.connector_id === item.id));
        const card = observer.page.getByText(item.name, { exact: true }).locator('xpath=ancestor::li[1]');
        const banner = card.getByText(decision === 'Allow' ?
          /Signed in again – the connection works\./ : /Sign-in did not finish\. Nothing was changed\./).first();
        row.observer_banner = await banner.count() === 1 && await banner.isVisible();
        row.observer_reason = await card.getByText('provider_error', { exact: true }).count();
        row.observer_full_navigations = observerNavigations;
        row.after = await state(item);
        row.sibling_after = await state(sibling);
        row.card = await card.innerText();
        row.return_path = new URL(page.url()).pathname;
        if (!new URL(page.url()).searchParams.has('code') && !new URL(page.url()).searchParams.has('state')) {
          await page.screenshot({ path: output + '/' + decision.toLowerCase() + '-return.png' });
        }
        await observer.page.screenshot({ path: output + '/' + decision.toLowerCase() + '-observer.png' });
      }
      await pause(1000);
      report.stream = events.frames;
      const savedSubscription = await get('/v1/subscriptions/' + subscription.id);
      report.subscription = { active: savedSubscription.active, event_pattern: savedSubscription.event_pattern };
      report.deliveries = (await get('/v1/subscriptions/' + subscription.id + '/deliveries')).items.map(deliverySummary);
      report.unrelated_signal_count = events.frames.filter(frame => frame.connector_id === sibling.id).length;
      report.unrelated_delivery_count = report.receiver.filter(frame => frame.connector_id === sibling.id).length;
      for (const row of report.cases) {
        const outcome = row.decision === 'Allow' ? 'succeeded' : 'failed';
        const reason = row.decision === 'Allow' ? null : 'provider_error';
        const signals = events.frames.filter(frame => frame.connector_id === row.item.id);
        const exchanges = report.provider.filter(entry =>
          entry.action === 'token_exchange' && entry.client === row.item.slug);
        const deliveries = report.receiver.filter(frame => frame.connector_id === row.item.id);
        const streamMatches = signals.length === 1 && signals[0].outcome === outcome &&
          (signals[0].reason ?? null) === reason && signals[0].attention_id === 'connector:' + row.item.id;
        const untouched = JSON.stringify(row.sibling_before) === JSON.stringify(row.sibling_after) &&
          report.unrelated_signal_count === 0 && report.unrelated_delivery_count === 0;
        row.cockpit_verdict = streamMatches && row.observer_banner && row.observer_full_navigations === 0 &&
          row.observer_reason === (row.decision === 'Deny' ? 1 : 0) &&
          row.after.credential_present === (row.decision === 'Allow') && !row.before.credential_present &&
          exchanges.length === (row.decision === 'Allow' ? 1 : 0) && untouched ? 'passed' : 'failed';
        row.subscription_verdict = deliveries.length === 1 && deliveries[0].signed &&
          deliveries[0].connector_slug === row.item.slug && deliveries[0].outcome === outcome &&
          deliveries[0].reason === reason ? 'passed' : 'failed';
      }
      if (report.cases.some(row => row.cockpit_verdict !== 'passed' || row.subscription_verdict !== 'passed')) process.exitCode = 1;
    } finally {
      await events.close();
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  report.blocker = String(error.message).replace(/\x1b\[[0-9;]*m/g, '').replace(/(?:https?:\/\/[^\s]+|[a-f0-9]{24,})/g, '[omitted]').slice(0, 700);
  process.exitCode = 1;
} finally {
  provider.closeAllConnections();
  await new Promise(resolve => provider.close(resolve));
  writeFileSync(output + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
