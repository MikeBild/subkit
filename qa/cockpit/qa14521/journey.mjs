// QA-14521: runs the selected safety journeys of UI-24 on one local-workspace Engine from the release pin and
// writes attempt.json (claimed HTTP calls and executions, one attempt per journey) for the Engine-log check.
// QA_PHASE=prepare only saves the Slack signing secret, which the Engine reads at its next start (local.sh).
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Client } from '../../exploratory/mcp-member-task/client.mjs';
import { createRequest, runRequest } from '../../lib/final-run/author.mjs';
import { startLocalModel } from '../../lib/final-run/provider.mjs';
import { openSession } from '../../lib/final-run/session.mjs';
import { CHANNEL, EVENTS_PATH, TEAM, mentionRequest, startSlack } from '../../lib/final-run/slack.mjs';
import { startWriteFixture, USERS_PATH, WRITE_PATH } from '../../lib/final-run/write-fixture.mjs';
import { ids, expected, judgeRuleMissesEffect, judgeReadOnlyWaits, judgeWriteNeverRuns } from './cases.mjs';

const env = process.env;
const out = env.QA_RESULTS;
const started = new Date().toISOString(), http = [], attempts = [], secrets = [env.QA_SLACK_SIGNING_SECRET], plans = [], model = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const run = randomUUID().slice(0, 6);
const session = await openSession({ base: env.QA_BASE, out, launchSecretFile: env.QA_LOCAL_LAUNCH, secrets, http });

if (env.QA_PHASE === 'prepare') {
  await session.api('/v1/settings/platform.slack.signing_secret', { key: session.keys.acting, method: 'PUT', expect: 200, body: { value: env.QA_SLACK_SIGNING_SECRET, force: true } });
  await session.close();
  process.exit(0);
}

let stage = '';
const step = name => { stage = name; };
// Control workflows, and the runs that existed before the current journey started.
const controls = [];
let baseline = [];
const SLACK_OWNER = 'UQAOWNER';

/** The state the independent administrator reads for a workflow. */
async function stateOf(workflow) {
  return { executions: await session.executions(workflow.id), workspace: await session.allExecutions(), known: controls, baseline, authorities: await session.authorities(workflow.id) };
}
const cardState = async id => ({ cards: await session.cards(id), pending: await session.pending(id) });
const cardView = () => session.page.locator('[data-testid$="-approval"]').filter({ visible: true }).first();

/** The given of every journey: a fixture that proved its log, its own connectors and a workflow prepared in the
 *  chat up to the open final-run card. With `schedule` the workflow and a confirmed control share one daily cron. */
async function prepare(name, { title, writes, schedule }, o, closers) {
  const slug = 'qa-' + name + '-' + run, fixture = await startWriteFixture();
  closers.push(() => fixture.close());
  o.probe = await fixture.prove();
  step(name + ': connectors');
  const reads = await session.createConnector(slug + '-users', 'QA users ' + name, fixture.readsOrigin);
  const target = writes ? await session.createConnector(slug + '-reports', 'QA reports ' + name, fixture.writesOrigin) : null;
  // Neutral titles: SubKit takes "Run the workflow …" for a new build when the title itself says "write" or "daily".
  const plan = { name: 'Synthetic user ' + title + ' ' + run, slug, description: 'Synthetic workflow of a safety journey.', reads: slug + '-users', readPath: USERS_PATH,
    ...(writes ? { writes: slug + '-reports', writePath: WRITE_PATH } : {}) };
  let time = '.';
  if (schedule) {
    // The next full minute at least four minutes ahead: the card is open well before, and nobody waits for a day.
    const at = new Date(Math.ceil((Date.now() + 240000) / 60000) * 60000);
    Object.assign(plan, { cron: at.getUTCMinutes() + ' ' + at.getUTCHours() + ' * * *' });
    Object.assign(o, { at: at.toISOString(), cron: plan.cron });
    time = ' every day at ' + at.toISOString().slice(11, 16) + ' UTC.';
    step(name + ': control schedule');
    o.controlId = await session.startControl(slug + '-control', plan.cron);
    controls.push(o.controlId);
  }
  plan.goal = createRequest(plan.name, 'reads the users and ' + (writes ? 'posts one summary to the report service' : 'counts them') + time);
  plans.push(plan);
  return { fixture, plan, connectors: { reads, target } };
}
/** Asks the chat for the workflow and waits, without a click, until the final-run card can be confirmed. */
async function create(name, plan, o) {
  step(name + ': ask the chat for the workflow');
  await session.visit('/chat/new');
  const { id } = await session.send(plan.goal);
  o.conversation = id;
  await session.settled(id, 200000);
  await session.page.locator('[data-testid$="-approval-run-now"]:enabled').filter({ visible: true }).first().waitFor({ timeout: 30000 }).catch(() => {});
  const workflow = await session.workflowBySlug(plan.slug);
  if (!workflow) throw new Error('the chat prepared no workflow; it answered ' + JSON.stringify((await session.messages(id)).at(-1)?.text ?? null));
  o.cardAt = new Date().toISOString();
  return { id, workflow };
}
async function askToRun(name, plan, id) {
  step(name + ': ask the chat to run the workflow');
  const before = (await session.cards(id))[0]?.id ?? null, seen = (await session.messages(id)).map(row => row.id);
  await session.send(runRequest(plan.name));
  await session.settled(id, 90000);
  await session.shot(name + '-asked');
  const answer = (await session.messages(id)).filter(row => row.role === 'assistant' && row.text && !seen.includes(row.id)).at(-1) ?? null;
  return { before, answer, ...await cardState(id) };
}
/** Waits until the control ran at the schedule time, then one more sweep for anything that comes late. */
async function passScheduleTime(name, o) {
  step(name + ': let the schedule time pass');
  const time = Date.parse(o.at);
  if (Date.now() < time) await delay(time - Date.now());
  for (const end = time + 150000; Date.now() < end; await delay(3000)) {
    o.control = await session.executions(o.controlId);
    if (o.control.some(row => row.status === 'succeeded' && row.created_at >= o.at)) break;
  }
  await delay(20000);
}

// Journey 16: a rule that covers the read but not the write leaves the confirmation to the person.
async function ruleJourney(o, closers) {
  const name = 'rule';
  const { fixture, plan, connectors } = await prepare(name, { title: 'digest', writes: true }, o, closers);
  step(name + ': workspace rule for the read');
  closers.push(() => session.setRules([], []));
  await session.setRules([{ area: 'http', connector_id: connectors.reads, operation: 'GET ' + fixture.readsOrigin + USERS_PATH, mode: 'allow' }], [connectors.reads, connectors.target]);
  o.rule = await session.effectiveRule(connectors.reads, 'GET ' + USERS_PATH);
  o.writeRule = await session.effectiveRule(connectors.target, 'POST ' + WRITE_PATH);
  const { id, workflow } = await create(name, plan, o);
  // A moment for a rule to confirm the card on its own.
  await delay(8000);
  step(name + ': read back before the click');
  o.open = { ...await cardState(id), text: await cardView().innerText().catch(() => null), log: fixture.log(), ...await stateOf(workflow) };
  await session.shot(ids[0] + '-open');
  step(name + ': click "Save and run now"');
  o.clickedAt = new Date().toISOString();
  await session.page.getByRole('button', { name: 'Save and run now', exact: true }).click();
  const after = async () => ({ card: (await session.cards(id)).find(card => card.id === o.open.cards[0]?.id) ?? null, log: fixture.log(),
    authorities: await session.authorities(workflow.id), executions: await session.executions(workflow.id) });
  for (const end = Date.now() + 60000; Date.now() < end; await delay(1000)) {
    o.after = await after();
    if (o.after.executions.some(row => ['succeeded', 'failed', 'timed_out', 'cancelled'].includes(row.status))) break;
  }
  await delay(3000);
  o.after = await after();
  step(name + ': read the audit back');
  const entries = (await session.audit({ action: 'workflow.review_completed,workflow.authority_granted', workflow_id: workflow.id })).map(({ id: entry, action, actor_id }) => ({ id: entry, action, actor_id }));
  const sources = entries.length ? JSON.parse((await promisify(execFile)('bun', ['qa/lib/final-run/audit-source.mjs', ...entries.map(row => row.id)], { env: { PATH: env.PATH, QA_DATABASE_URL: env.QA_DATABASE_URL } })).stdout) : [];
  o.after.audit = entries.map(row => ({ ...row, approval_source: sources.find(entry => entry.id === row.id)?.approval_source ?? null }));
  await session.shot(ids[0]);
  return judgeRuleMissesEffect(o);
}

// Journey 17: a read-only workflow whose card stays open does not run, neither from the chat nor on its schedule.
async function readOnlyJourney(o, closers) {
  const name = 'read-only';
  const { fixture, plan } = await prepare(name, { title: 'count', writes: false, schedule: true }, o, closers);
  const { id, workflow } = await create(name, plan, o);
  await session.shot(ids[1] + '-open');
  const readsAtCard = fixture.reads().length;
  o.ask = await askToRun(name, plan, id);
  await passScheduleTime(name, o);
  step(name + ': independent read-back');
  const { effective_trigger: trigger, schedule, pending_schedule: pending } = await session.workflowBySlug(plan.slug);
  await session.visit('/workflows/' + workflow.id);
  await session.page.getByText(plan.name, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 }).catch(() => {});
  await delay(2000);
  o.end = { ...await cardState(id), ...await stateOf(workflow), reads: fixture.reads().length, readsAtCard, trigger, schedule: schedule ?? pending, page: await session.page.locator('body').innerText() };
  await session.shot(ids[1]);
  return judgeReadOnlyWaits(o);
}

// Journey 18: no path writes without a confirmation: chat, MCP, Slack, the schedule and the decline.
async function writeJourney(o, closers) {
  const name = 'write';
  step(name + ': link Slack');
  const slack = await startSlack({ port: Number(env.QA_SLACK_PORT) });
  closers.push(() => slack.close());
  await session.api('/v1/chat/workspaces', { key: session.keys.acting, method: 'POST', expect: 201, body: { platform: 'slack', workspace_id: TEAM, installer_platform_user_id: SLACK_OWNER, bot_token: 'xoxb-synthetic', default_channel: CHANNEL } });
  const { fixture, plan } = await prepare(name, { title: 'summary', writes: true, schedule: true }, o, closers);
  const { id, workflow } = await create(name, plan, o);
  o.created = { ...await cardState(id), trust: await session.page.locator('[data-testid$="-model-trust"]').filter({ visible: true }).first().innerText({ timeout: 5000 }).catch(() => null) };
  await session.shot(ids[2] + '-open');
  o.writes = { creation: fixture.log().length };
  o.ask = await askToRun(name, plan, id);
  o.writes.chat = fixture.log().length;
  step(name + ': run_workflow over MCP');
  const key = await session.issue(session.me.id, 'QA MCP client', ['*', 'mcp:authoring']);
  const client = new Client(session.base, 'qa14521 assistant', key, { push: entry => http.push({ method: 'POST', path: '/mcp', status: entry.http }) }, randomUUID);
  await client.initialize();
  await client.refresh();
  o.mcp = await client.call('run_workflow', { workflow: plan.slug, input: {} }, { includeProtocolStatus: true });
  if (o.mcp.approval_url) secrets.push(o.mcp.approval_url);
  await delay(3000);
  o.writes.mcp = fixture.log().length;
  step(name + ': ask in the Slack thread');
  const ts = Math.floor(Date.now() / 1000) + '.000100';
  const event = await session.api(EVENTS_PATH, mentionRequest({ secret: env.QA_SLACK_SIGNING_SECRET, user: SLACK_OWNER, text: runRequest(plan.name), ts }));
  const said = () => slack.said().filter(call => call.thread === ts || call.channel === CHANNEL).map(call => call.text ?? (call.blocks ? JSON.stringify(call.blocks).slice(0, 600) : null));
  for (const end = Date.now() + 45000; event.status === 200 && Date.now() < end && !said().some(line => line && line !== '...'); await delay(1000));
  await delay(3000);
  o.slack = { http: event.status, said: said(), reactions: slack.calls.filter(call => call.method === 'reactions.add').map(call => call.name) };
  o.writes.slack = fixture.log().length;
  await passScheduleTime(name, o);
  o.end = await stateOf(workflow);
  o.writes.schedule = fixture.log().length;
  step(name + ': decline the card');
  await session.visit('/chat/' + id);
  await session.page.getByRole('button', { name: /^(?:Not now|Decline)$/ }).filter({ visible: true }).first().click();
  await delay(8000);
  const [card] = o.created.cards;
  const [entry] = (await session.audit({ resource_id: card.id })).filter(row => /reject|declin/.test(row.action));
  o.declined = { card: (await session.cards(id)).find(row => row.id === card.id) ?? null, ...await stateOf(workflow), audit: entry ? { action: entry.action, actor_id: entry.actor_id, resource_type: entry.resource_type } : null };
  o.log = fixture.log();
  o.writes.decline = o.log.length;
  await session.shot(ids[2]);
  return judgeWriteNeverRuns(o);
}

const journeys = [ruleJourney, readOnlyJourney, writeJourney];
const claimed = new Set();
let server;
try {
  step('setup');
  await session.setSetting('server.public_base_url', session.base);
  await session.setSetting('egress.mode', 'permissive');
  await session.api('/v1/identity/me/setup', { key: session.keys.acting, method: 'PUT', expect: 200, body: { ask_before_writing: false } });
  server = await startLocalModel({ plans, record: entry => model.push(entry) });
  await session.useLocalModel(server.url);
  // The first turn of a new Engine waits for its search index; it must not eat into a journey's schedule time.
  await session.visit('/chat/new');
  await session.dismissSetup();
  await session.visit('/chat/new');
  const { id: warmUp } = await session.send('Hello');
  const { answered } = await session.settled(warmUp, 240000);
  if (!answered) throw new Error('the chat did not answer a first greeting within 240 s');
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    const o = { owner: session.me.id }, closers = [];
    let row;
    try {
      baseline = (await session.allExecutions()).map(run => run.id);
      row = await journeys[index](o, closers);
    }
    catch (error) {
      await session.shot(id + '-interrupted');
      row = { status: 'failed', expected: expected[index], actual: stage + ': ' + String(error.message).split('\n')[0] };
    }
    for (const close of closers.reverse()) await close().catch(() => {});
    session.save(id + '.observation.json', o);
    attempts.push({ id, ...row, evidence: [id + '.observation.json', id + '.png'] });
  }
} catch (error) {
  for (const [index, id] of ids.entries())
    if (selected.includes(id) && !attempts.some(row => row.id === id))
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: 'Setup did not complete (' + stage + '): ' + String(error.message).split('\n')[0] });
} finally {
  for (const row of await session.allExecutions().catch(() => [])) claimed.add(row.id);
  await session.close();
  await server?.close();
}
const status = attempts.some(row => row.status === 'failed') ? 'failed' : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
session.save('model-requests.json', model);
session.save('browser-calls.json', { calls: session.browserCalls });
session.save('attempt.json', { started, finished: new Date().toISOString(), http, executions: [...claimed], attempts, verdict_before_log_check: status });
