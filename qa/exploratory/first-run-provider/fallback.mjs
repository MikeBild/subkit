import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const primary = 'claude-haiku-4-5';
const fallback = 'gpt-4.1-mini';
const result = { status: 'needs_triage', turns: [], attribution: {} };
let browser;
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000), headers: {
    ...(key ? {Authorization: 'Bearer ' + key} : {}),
    ...(body ? {'Content-Type': 'application/json'} : {}),
  }, body: body && JSON.stringify(body) });
  const value = await response.json();
  assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, ':id') + ' ' + (value.code ?? ''));
  return value;
}
async function wait(read, accepts, label, timeout = 22000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await read();
    if (accepts(value)) return value;
    await pause(300);
  } while (Date.now() < deadline);
  throw new Error('Timed out observing ' + label);
}
function engineEvents() {
  return readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}
function journal(fixture) {
  try {
    return readFileSync(output + '/provider-' + fixture + '.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
async function signIn(key) {
  const context = await browser.newContext({locale: 'en-US', viewport: {width: 1440, height: 900}});
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({visible: true}).first();
  const nav = page.getByTestId('nav-settings').filter({visible: true}).first();
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  return {page, context};
}
try {
  const release = JSON.parse(env.QA_RELEASE);
  assert.equal((await api('/health')).version, subjectEngineVersion(env));
  result.release = {tag: release.tag, productCommit: release.product_commit,
    engineSha256: env.QA_FIRST_ENGINE_SHA, cliSha256: env.QA_FIRST_CLI_SHA};
  result.stage = 'bootstrap and provision a regular member';
  const boot = await api('/v1/bootstrap/complete', null, 'POST', {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'routing-admin@example.test',
    tenant_name: 'Synthetic stockroom workspace', llm_provider: 'mock', llm_api_key: 'mock',
  });
  const issueKey = async (owner, author) => (await api('/v1/identity/api-keys', author, 'POST',
    {owner_kind: 'user', owner_id: owner, name: 'Synthetic routing QA'}, 201)).plaintext_key;
  const admin = await issueKey(boot.user_id, boot.api_key);
  const user = await api('/v1/identity/users', admin, 'POST',
    {email: 'routing-member@example.test', display_name: 'Stockroom member', role: 'member', invite: {}}, 201);
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const member = await issueKey(user.id, admin);
  const who = await api('/v1/identity/whoami', member);
  assert.equal(who.id, user.id);
  assert.equal(who.role_name, 'member');
  result.actor = who.role_name;
  result.stage = 'configure distinct providers on documented settings';
  const scoped = '?tenant=' + boot.tenant_id;
  const leaf = (name, workspace = false) => '/v1/settings/' + name + (workspace ? scoped : '');
  for (const [provider, endpoint, model] of [['anthropic', env.QA_FIRST_PROVIDER_A, primary],
    ['openai', env.QA_FIRST_PROVIDER_B, fallback]]) {
    await api(leaf('llm.providers.' + provider + '.base_url'), admin, 'PUT', {value: endpoint});
    await api(leaf('llm.providers.' + provider + '.api_key'), admin, 'PUT', {value: 'synthetic-disposable-' + provider});
    await api(leaf('llm.providers.' + provider + '.model'), admin, 'PUT', {value: model});
  }
  const routes = {'llm.provider': 'anthropic', 'llm.model': primary,
    'llm.fallback_provider': 'openai', 'llm.fallback_model': fallback};
  for (const [name, value] of Object.entries(routes)) {
    await api(leaf(name), admin, 'PUT', {value});
    await api(leaf(name, true), admin, 'PUT', {value});
  }
  const readRoutes = async () => Object.fromEntries(await Promise.all(Object.keys(routes).map(async name =>
    [name, (await api(leaf(name, true), admin)).value])));
  const {active_revision: revision} = await api('/v1/settings', admin);
  await wait(engineEvents, events => events.some(event => event.action === 'revision.applied' &&
    event.revision === revision), 'settings revision');
  result.before = {revision, routes: await readRoutes()};
  assert.deepEqual(result.before.routes, routes);

  const {chromium} = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
  result.chromium = browser.version();
  const {page, context} = await signIn(member);
  await page.goto(base + '/cockpit/chat');
  let conversation;
  const transcript = async () => (await api('/v1/conversations/' + conversation, member)).messages
    .filter(message => ['assistant', 'user'].includes(message.role))
    .map(message => ({role: message.role, text: message.parts.filter(part => part.type === 'text')
      .map(part => part.text).join('')}));
  const replyFor = (order, alternate) => 'Order ' + order + ': ' +
    (alternate ? 'South stockroom, 27 cartons.' : 'North stockroom, 14 cartons.');
  for (const [order, alternate] of [['101', false], ['102', true], ['103', false]]) {
    result.stage = 'order ' + order;
    if (alternate) writeFileSync('primary-offline', '');
    if (order === '103') unlinkSync('primary-offline');
    const prompt = 'For QA-ROUND-' + order + ', return the routing stockroom and carton count.';
    const answer = replyFor(order, alternate);
    const row = {order, expected: answer};
    result.turns.push(row);
    await page.getByTestId('chat-composer-input').fill(prompt);
    await page.getByTestId('chat-composer-submit').click();
    await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
    const current = new URL(page.url()).pathname.split('/').at(-1);
    conversation ??= current;
    assert.equal(current, conversation);
    try {
      await wait(transcript, rows => rows.some(message => message.role === 'assistant' && message.text === answer),
        'persisted business reply', 45000);
      await page.getByText(answer, {exact: true}).first().waitFor();
      row.replyVisible = true;
    } finally {
      row.attempts = Object.fromEntries(['a', 'b'].map(fixture =>
        [fixture, journal(fixture).filter(hit => hit.order === order && hit.streaming)]));
      row.transcript = await transcript();
    }
    assert.equal(row.attempts.a.at(-1)?.status, alternate ? 503 : 200);
    assert.equal(row.attempts.b.length, alternate ? 1 : 0);
    if (alternate) assert.equal(row.attempts.b[0].status, 200);
    await page.screenshot({path: output + '/order-' + order + '.png', animations: 'disabled'});
  }
  result.stage = 'check fresh member readback and attribution';
  await context.close();
  const reopened = await signIn(member);
  await reopened.page.goto(base + '/cockpit/chat/' + conversation);
  for (const row of result.turns) await reopened.page.getByText(row.expected, {exact: true}).first().waitFor();
  await reopened.page.screenshot({path: output + '/fresh-member-conversation.png', animations: 'disabled'});
  result.freshMemberReadback = true;
  result.after = {revision: (await api('/v1/settings', admin)).active_revision, routes: await readRoutes()};
  assert.deepEqual(result.after, result.before);
  assert.match(conversation, /^[a-f0-9-]{36}$/);
  const sql = query => JSON.parse(execFileSync('docker', ['exec', '-i', env.QA_FIRST_POSTGRES,
    'psql', '-X', '-qAt', '-U', 'subkit', '-d', 'subkit', '-v', 'ON_ERROR_STOP=1'],
  {input: 'BEGIN READ ONLY;\n' + query + ';\nROLLBACK;', encoding: 'utf8'}));
  result.attribution.usage = sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM (
    SELECT model, flow, result, completion_tokens, user_id='${user.id}' AS member_actor
    FROM llm_usage WHERE conversation_id='${conversation}' ORDER BY created_at
  ) t`);
  result.attribution.routingEvents = engineEvents().filter(event => event.conversation_id === conversation &&
    ['converse.failed', 'fallback.triggered'].includes(event.action))
    .map(({module, action, primary, fallback, kind, model}) => ({module, action, primary, fallback, kind, model}));
  result.attribution.audit = sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM (
    SELECT action, count(*)::int AS count FROM audit_log WHERE action LIKE '%fallback%'
    GROUP BY action ORDER BY action
  ) t`);
  assert.equal(result.attribution.routingEvents.filter(event => event.action === 'fallback.triggered').length, 1);
  assert.ok(result.attribution.usage.some(row => row.model === fallback && row.result === 'success' && row.member_actor));
  result.status = 'passed';
  delete result.stage;
} catch (error) {
  result.diagnostic = String(error.message).replace(/(?:https?:\/\/[^\s]+|[a-f0-9]{32,}|wf_live_[\w-]+)/g, '[redacted]').slice(0, 1200);
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(output + '/observations.json', JSON.stringify(result, null, 2) + '\n');
}
