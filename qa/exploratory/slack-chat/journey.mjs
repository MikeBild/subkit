import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHmac, randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const env = process.env;
const out = process.argv[2];
const base = new URL(env.QA_BASE);
const stateUrl = new URL('/state', env.QA_STATE);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(stateUrl.hostname, '127.0.0.1');
const {chromium} = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
const team = 'TQAHANDOFF';
const first = 'UQAFIRST';
const second = 'UQASECOND';
const channel = 'CQAOPERATORS';
const otherChannel = 'CQALOGISTICS';
const rootTs = '1795483000.001001';
const followTs = '1795483000.001002';
const unrelatedTs = '1795483000.002001';
const routeTs = '1795483000.003001';
const checkpointTs = '1795483000.004001';
const anchor = 'ORCHID HANDOFF 617';
const checkpoint = 'Confirm the synthetic handoff checkpoint?';
const report = {started: new Date().toISOString(), submissions: [], http: [], cases: {}};
let browser, admin;
const save = () => writeFileSync(join(out, 'observations.json'), JSON.stringify(report, null, 2) + '\n');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function api(path, {method = 'GET', key = admin, body, expected = 200} = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {...(key && {authorization: 'Bearer ' + key}), ...(body && {'content-type': 'application/json'})},
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const value = await response.json().catch(() => null);
  report.http.push({method, path: path.split('?')[0], status: response.status, code: value?.code ?? null});
  if (expected === null) return {status: response.status, body: value};
  assert.equal(response.status, expected, method + ' ' + path.split('?')[0] + ' ' + (value?.code ?? value?.error ?? ''));
  return value;
}

async function fixtureState() {
  const response = await fetch(stateUrl, {headers: {authorization: 'Bearer ' + env.QA_MODEL_KEY}, signal: AbortSignal.timeout(5000)});
  assert.equal(response.status, 200);
  return response.json();
}

async function until(callback, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  do {
    const found = await callback();
    if (found) return found;
    await sleep(350);
  } while (Date.now() < deadline);
  throw new Error('Timed out observing ' + label);
}

async function signed(path, payload, observed, isForm = false) {
  const body = isForm ? new URLSearchParams({payload: JSON.stringify(payload)}).toString() : JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.QA_SLACK_SECRET).update('v0:' + timestamp + ':' + body).digest('hex');
  const response = await fetch(new URL(path, base), {method: 'POST',
    headers: {'content-type': isForm ? 'application/x-www-form-urlencoded' : 'application/json',
      'x-slack-request-timestamp': timestamp, 'x-slack-signature': 'v0=' + signature},
    body, signal: AbortSignal.timeout(12000)});
  const ack = await response.json();
  report.submissions.push({at: new Date().toISOString(), path, ...observed, status: response.status, ack});
  save();
  assert.equal(response.status, 200);
  assert.deepEqual(ack, {ok: true});
}

function mention(user, target, ts, text, thread) {
  const event = {type: 'app_mention', user, text: '<@UQABOT> ' + text, channel: target, ts,
    event_ts: ts, ...(thread && {thread_ts: thread})};
  return signed('/v1/chat/slack/events', {type: 'event_callback', team_id: team,
    api_app_id: 'AQAOPERATORS', event_id: 'Ev' + ts.replace('.', ''), event_time: Number(ts.split('.')[0]), event},
    {kind: 'mention', user, channel: target, thread: thread ?? ts, text});
}

async function newMessage(offset, label) {
  return until(async () => {
    const {messages} = await fixtureState();
    return messages.length > offset ? messages[offset] : null;
  }, label);
}

async function signIn(key) {
  const context = await browser.newContext({locale: 'en-US', viewport: {width: 1440, height: 960}});
  await context.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(base.href);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav = page.getByTestId('nav-workflows').filter({visible:true});
  const skip = page.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  return page;
}

async function findConversation(key, needle) {
  return until(async () => {
    const list = await api('/v1/conversations', {key});
    const rows = Array.isArray(list) ? list : list.items ?? list.conversations ?? [];
    for (const row of rows) {
      const id = row.id ?? row.conversation?.id;
      if (!id) continue;
      const detail = await api('/v1/conversations/' + id, {key});
      if (JSON.stringify(detail).includes(needle)) return {id, detail};
    }
  }, 'persisted Cockpit conversation matching ' + needle);
}

async function screenshot(page, id, text, name) {
  await page.goto(base.origin + '/cockpit/chat/' + id);
  await page.getByText(text, {exact: false}).filter({visible: true}).last().waitFor({timeout: 12000});
  await page.screenshot({path: join(out, name + '.png'), animations: 'disabled',
    mask: [page.getByText(/@example\.test/).filter({visible: true})]});
}

async function measure(id, expected, callback) {
  const row = report.cases[id] = {expected, status: 'inconclusive'};
  try {
    await callback(row);
    row.status = 'passed';
  } catch (error) {
    row.observation = error.message;
  }
  save();
}

try {
  const boot = await api('/v1/bootstrap/complete', {method: 'POST', key: null, body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'slack-owner@example.test',
    tenant_name: 'Synthetic Slack Handoff', llm_provider: 'mock', llm_api_key: 'mock',
  }});
  admin = boot.api_key;
  const member = await api('/v1/identity/users', {method: 'POST', expected: 201, body: {
    email: 'slack-member@example.test', display_name: 'Synthetic Slack Member', role: 'member', invite: {},
  }});
  const memberKey = (await api('/v1/identity/invites/redeem', {method: 'POST', key: null,
    body: {token: member.invite.plaintext_token}})).api_key;
  const set = (name, value, tenant = false) => api('/v1/settings/' + name + (tenant ? '?tenant=' + boot.tenant_id : ''),
    {method: 'PUT', body: {value}});
  await set('egress.mode', 'permissive');
  await set('llm.providers.openai.base_url', 'http://fixture:8099/v1');
  await set('llm.providers.openai.api_key', env.QA_MODEL_KEY);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', true);
  await set('llm.provider', 'openai', true);
  await set('llm.api_key', env.QA_MODEL_KEY, true);
  await api('/v1/settings/platform.slack.signing_secret', {method: 'PUT',
    body: {value: env.QA_SLACK_SECRET, force: true}});
  const pending = await api('/v1/settings');
  report.signing_config = {before_restart: pending.activation_status,
    fields: pending.pending_restart_fields, saved_revision: pending.saved_revision,
    active_revision_before: pending.active_revision};
  assert.match(env.QA_CHAT_ENGINE_CONTAINER, /^[a-f0-9]{64}$/);
  execFileSync('docker', ['restart', '--time', '15', env.QA_CHAT_ENGINE_CONTAINER], {stdio: 'ignore', timeout: 25000});
  await until(() => fetch(new URL('/ready', base), {signal: AbortSignal.timeout(2000)})
    .then(response => response.ok).catch(() => false), 'Engine after ordinary configuration restart', 75000);
  const active = await api('/v1/settings');
  report.signing_config.active_revision_after = active.active_revision;
  save();
  const setup = {platform: 'slack', workspace_id: team, installer_platform_user_id: first, bot_token: env.QA_SLACK_BOT};
  const attempt = (body) => api('/v1/chat/workspaces', {method: 'POST', expected: null, body});
  const installed = await attempt({...setup, default_channel: channel});
  report.install_attempts = [{default_channel_supplied: true, status: installed.status,
    code: installed.body?.code ?? null, trace_id: installed.body?.trace_id ?? null}];
  let install = installed.body;
  if (installed.status !== 201) {
    const before = await api('/v1/chat/workspaces');
    const beforeLinks = await api('/v1/chat/identities');
    const control = await attempt(setup);
    report.install_attempts.push({default_channel_supplied: false, status: control.status,
      code: control.body?.code ?? null, trace_id: control.body?.trace_id ?? null});
    const after = await api('/v1/chat/workspaces');
    const afterLinks = await api('/v1/chat/identities');
    report.install_readback = {
      workspaces_after_first_attempt: before.items.length,
      matching_links_after_first_attempt: beforeLinks.items.filter(link => link.workspace_id === team).length,
      workspaces_after_second_attempt: after.items.length,
      matching_links_after_second_attempt: afterLinks.items.filter(link => link.workspace_id === team).length,
    };
    assert.equal(control.status, 201, 'Slack app install with the optional channel omitted');
    install = control.body;
  }
  await api('/v1/chat/identities', {method: 'POST', expected: 201, body: {
    platform: 'slack', workspace_id: team, platform_user_id: second, user_id: member.id,
  }});
  const workspaces = await api('/v1/chat/workspaces');
  assert.ok(workspaces.items.some(item => item.id === install.id && item.workspace_id === team));
  const links = await api('/v1/chat/identities');
  assert.ok(links.items.some(item => item.platform_user_id === second && item.user_id === member.id));
  report.install = {workspace: team, linked_fixture_users: [first, second]};
  await sleep(2500);
  browser = await chromium.launch({executablePath: env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
  const firstPage = await signIn(admin);
  const secondPage = await signIn(memberKey);
  let initial;
  await measure('slack-chat-resume-handoff-in-original-thread', 'The linked operator can recover the exact earlier handoff reference using a follow-up that omits it.', async row => {
    const offset = (await fixtureState()).messages.length;
    await mention(first, channel, rootTs, 'Remember the incident handoff reference ' + anchor + '.');
    row.initial_reply = await newMessage(offset, 'initial bot reply');
    await mention(first, channel, followTs, 'QA-RECALL What was our handoff reference?', rootTs);
    row.followup_reply = await newMessage(offset + 1, 'same-thread follow-up reply');
    initial = await findConversation(admin, 'QA-RECALL What was our handoff reference?');
    row.conversation = initial;
    assert.match(row.followup_reply.text, /ORCHID HANDOFF 617/);
    assert.ok(JSON.stringify(initial.detail).includes(anchor));
    await screenshot(firstPage, initial.id, 'Handoff reference: ' + anchor, 'same-thread-followup');
  });

  await measure('slack-chat-start-independent-member-handoff', 'A second linked member asking from a separate thread sees no prior handoff reference and gets a separate durable conversation.', async row => {
    const offset = (await fixtureState()).messages.length;
    await mention(second, channel, unrelatedTs, 'QA-RECALL Is there a handoff reference for my new thread?');
    row.reply = await newMessage(offset, 'second member reply');
    row.conversation = await findConversation(memberKey, 'for my new thread?');
    assert.ok(initial, 'First conversation was not independently observed');
    assert.notEqual(row.conversation.id, initial.id);
    assert.doesNotMatch(JSON.stringify(row.conversation.detail), /ORCHID HANDOFF 617/);
    assert.match(row.reply.text, /No handoff reference in this thread/);
    await screenshot(secondPage, row.conversation.id, 'No handoff reference in this thread.', 'independent-member-thread');
  });

  await measure('slack-chat-route-warehouse-reply-to-origin-thread', 'A notice requested outside the default channel arrives once at the exact originating channel and thread.', async row => {
    const offset = (await fixtureState()).messages.length;
    await mention(second, otherChannel, routeTs, 'QA-ROUTE Request the warehouse loading dock notice.');
    await newMessage(offset, 'warehouse reply');
    row.deliveries = (await fixtureState()).messages.slice(offset);
    assert.equal(row.deliveries.length, 1);
    assert.equal(row.deliveries[0].channel, otherChannel);
    assert.equal(row.deliveries[0].thread_ts, routeTs);
    assert.match(row.deliveries[0].text, /loading dock opens at 09:15/);
    row.conversation = await findConversation(memberKey, 'Request the warehouse loading dock notice.');
    await screenshot(secondPage, row.conversation.id, 'loading dock opens at 09:15', 'warehouse-reply');
  });

  await measure('slack-chat-confirm-held-handoff-in-thread', 'The linked member confirms the actual Slack card, and a fresh read of its Cockpit conversation shows the resumed decision.', async row => {
    const offset = (await fixtureState()).messages.length;
    await mention(second, channel, checkpointTs, 'QA-CHECKPOINT Ask me to confirm the synthetic handoff checkpoint before continuing.');
    row.card = await newMessage(offset, 'checkpoint card');
    row.pending = await findConversation(memberKey, 'QA-CHECKPOINT');
    assert.equal(row.card.thread_ts, checkpointTs);
    const approve = row.card.blocks?.flatMap(block => block.elements ?? [])
      .find(element => element.type === 'button' && element.text?.text === 'Approve');
    assert.ok(approve, 'No Approve button in actual outgoing card');
    assert.match(JSON.stringify(row.pending.detail), /awaiting_input/);
    await screenshot(secondPage, row.pending.id, checkpoint, 'confirmation-pending');
    const {action_id, value, type} = approve;
    await signed('/v1/chat/slack/interactions', {type: 'block_actions', team: {id: team}, user: {id: second},
      api_app_id: 'AQAOPERATORS', trigger_id: 'qa-trigger-' + randomUUID(),
      channel: {id: channel}, message: {ts: row.card.ts, thread_ts: checkpointTs},
      container: {type: 'message', message_ts: row.card.ts, channel_id: channel},
      actions: [{type, action_id, value}]},
      {kind: 'actual_card_approve', user: second, channel, thread: checkpointTs, card_ts: row.card.ts}, true);
    row.after = await until(async () => {
      const result = await api('/v1/conversations/' + row.pending.id, {key: memberKey});
      return JSON.stringify(result).includes('Checkpoint confirmed.') ? result : null;
    }, 'resumed conversation');
    row.provider_state = (await fixtureState()).messages.slice(offset);
    assert.match(JSON.stringify(row.after), /Checkpoint confirmed\./);
    await screenshot(secondPage, row.pending.id, 'Checkpoint confirmed.', 'confirmation-resumed');
  });
} catch (error) {
  report.blocker = error.message;
  process.exitCode = 1;
} finally {
  report.fixture = await fixtureState().catch(() => null);
  report.finished = new Date().toISOString();
  await browser?.close();
  save();
}
