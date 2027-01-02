// QA-14525: runs the selected cockpit journeys on one server-mode Engine from the release pin and writes attempt.json
// (claimed HTTP calls and executions, one attempt per journey) for the Engine-log check. Every effect is read back
// through a channel other than the one that caused it: HTTP with a second credential, the disk, the notes service, the
// Engine log or a Cockpit page loaded again.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openSettingsPlace, openTaskControls } from '../../lib/cockpit-screens.mjs';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { ids, expected, judgeTaskRunChat, judgeRenewal, judgeClipper, judgeRestore } from './cases.mjs';
import { MODEL, noteRequest, startNotes } from './notes.mjs';

const env = process.env;
const base = env.QA_BASE, out = env.QA_RESULTS, runtime = env.QA_RUNTIME;
const started = new Date().toISOString(), http = [], attempts = [], browserCalls = [], secrets = [env.QA_BOOTSTRAP_KEY];
// Executions the journeys observed over HTTP; the Engine-log check expects exactly these in the log.
const claimedExecutions = [];
const selected = env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : ids;
const redact = text => secrets.filter(Boolean).reduce((value, secret) => value.replaceAll(secret, '[redacted]'), text)
  .replaceAll(runtime, '[runtime]');
const save = (name, value) => writeFileSync(join(out, name), redact(JSON.stringify(value, null, 1)) + '\n');
const fail = (condition, message) => { if (!condition) throw new Error(message); };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const itemsOf = data => (Array.isArray(data) ? data : data?.items ?? []);
const uuid = /[0-9a-f]{8}-[0-9a-f-]{27}/;

/** Node-side HTTP: every call is claimed in attempt.json and must appear in the Engine log. */
async function request(path, { key, method = 'GET', body, headers } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(60000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  http.push({ method, path: path.split('?')[0], status: res.status });
  return res;
}
async function api(path, { expect, ...options } = {}) {
  const res = await request(path, options);
  const data = await res.json().catch(() => null);
  if (expect) fail(res.status === expect, (options.method ?? 'GET') + ' ' + path.split('?')[0].replace(new RegExp(uuid, 'g'), '<id>') + ' HTTP ' + res.status + ' ' + (data?.code ?? '') + ' ' + String(data?.message ?? '').slice(0, 200));
  return { status: res.status, data };
}
async function until(what, read, done, timeout = 30000) {
  let seen;
  for (const end = Date.now() + timeout; Date.now() < end; await delay(400)) {
    seen = await read();
    if (done(seen)) return seen;
  }
  throw new Error(what + ' did not happen within ' + timeout / 1000 + ' s');
}

let browser, stage = '';
// The last step a journey reached, named in its verdict when a step throws.
const step = name => { stage = name; };
/** A fresh browser context (no cookies); the Cockpit's own /v1 calls are recorded. */
async function freshPage() {
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser ??= await chromium.launch({ ...(env.QA_CHROMIUM_EXECUTABLE ? { executablePath: env.QA_CHROMIUM_EXECUTABLE } : { channel: 'chromium' }), args: ['--no-proxy-server'] });
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', colorScheme: 'light', viewport: { width: 1280, height: 900 } });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base && url.pathname.startsWith('/v1/')) browserCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  return page;
}
/** The signed-out Cockpit; waits out the Engine's request limit once, as a person would. */
async function signInPage() {
  const page = await freshPage();
  const answer = await page.goto(base);
  if (answer?.status() === 429) {
    await delay((Number(answer.headers()['retry-after']) || 60) * 1000 + 1000);
    await page.goto(base);
  }
  return page;
}
async function enterCockpit(page) {
  await page.waitForURL(url => url.origin === base && url.pathname.startsWith('/cockpit'));
  const skip = page.getByTestId('setup-skip').filter({ visible: true }).first();
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  return page;
}
/** Signs a person in to the Cockpit with an API key in a fresh session. */
async function cockpit(key) {
  const page = await signInPage();
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  return enterCockpit(page);
}
const shot = (page, name) => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' }).catch(() => {});
const closeContext = page => page.context().close().catch(() => {});

let owner;
async function issueKey(ownerId, name) {
  const key = (await api('/v1/identity/api-keys', { key: owner.api_key, method: 'POST', expect: 201, body: {
    owner_kind: 'user', owner_id: ownerId, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).data.plaintext_key;
  secrets.push(key);
  return key;
}
/** A synthetic member invited and redeemed over HTTP, with two separate API keys: `key` acts, `reader` reads back. */
async function member(name) {
  const email = name + '@example.test';
  const user = (await api('/v1/identity/users', { key: owner.api_key, method: 'POST', expect: 201, body: { email, display_name: name, role: 'member', invite: {} } })).data;
  secrets.push(user.invite?.plaintext_token);
  const redeemed = (await api('/v1/identity/invites/redeem', { method: 'POST', expect: 200, body: { token: user.invite.plaintext_token } })).data;
  secrets.push(redeemed?.api_key);
  return { id: user.id, email, key: await issueKey(user.id, name + ' session'), reader: await issueKey(user.id, name + ' independent readback') };
}
/** The subject CLI with its own home; `actor` signs single commands, without it the saved profiles do. */
function commandLine(name, actor) {
  const home = join(runtime, name);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const run = (...args) => {
    const ran = spawnSync(env.QA_CLI, args, { encoding: 'utf8', timeout: 30000, cwd: home, stdio: ['ignore', 'pipe', 'pipe'], env: {
      PATH: env.PATH, HOME: home, NO_COLOR: '1', NO_UPDATE_CHECK: '1', ...(actor ? { SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: actor } : {}) } });
    if (ran.error) throw ran.error;
    appendFileSync(join(out, name + '.transcript.jsonl'), redact(JSON.stringify({ args, exit: ran.status, stdout: ran.stdout, stderr: ran.stderr })) + '\n');
    return { exit: ran.status, stdout: ran.stdout, stderr: ran.stderr };
  };
  const ok = (...args) => {
    const ran = run(...args);
    fail(ran.exit === 0, 'subkit ' + args.slice(0, 2).join(' ') + ' exited ' + ran.exit + ': ' + redact(ran.stderr).split('\n')[0]);
    return ran.stdout;
  };
  return { home, run, ok };
}

// ---- Journey 1: a task run's conversation opens from Tasks › Runs and stays out of the chat list -------------
async function taskRunChatJourney() {
  step('task chat: ordinary conversation');
  const person = await member('qa14525-task-member');
  const threads = '/v1/conversations';
  const control = (await api(threads, { key: person.key, method: 'POST', expect: 201, body: { title: 'Ordinary handoff control' } })).data.conversation;
  await request(threads + '/' + control.id + '/messages', { key: person.key, method: 'POST', body: { message: 'This ordinary handoff belongs in the chat history.' } }).then(res => res.text());
  step('task chat: task and run');
  const goal = 'Review the synthetic stock tally.';
  const task = (await api('/v1/tasks', { key: person.key, method: 'POST', expect: 201, body: {
    name: 'Stock tally task control', goal, done_when: 'Report the tally',
    plan: { title: 'Stock tally', goal, cancelled: false, completion_step_id: null, steps: [{ id: 'review', label: 'Review the tally', depends_on: [],
      evidence_ids: [], note: null, progress: 'open', next_action: null, criterion: { kind: 'assessment', description: 'Tally reviewed', result: null } }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false }, environment: 'dev',
  } })).data;
  const run = (await api('/v1/tasks/' + task.id + '/runs', { key: person.key, method: 'POST', expect: 201 })).data;
  const listed = itemsOf((await api('/v1/tasks/' + task.id + '/runs', { key: person.reader, expect: 200 })).data).find(row => row.id === run.id);
  const detail = await api(threads + '/' + run.conversation_id, { key: person.reader });
  const o = { control: { id: control.id, title: control.title }, task: { id: task.id, name: task.name },
    run: { id: run.id, conversation: run.conversation_id ?? null, listed: listed?.conversation_id ?? null, readable: detail.status, title: detail.data?.conversation?.title ?? null } };

  step('task chat: the chat list in the Cockpit');
  const page = await cockpit(person.key);
  /** The titles of a freshly loaded chat list, once the Engine has answered it and the rows stay the same. */
  async function chatList(name) {
    const answered = page.waitForResponse(res => new URL(res.url()).pathname === threads && res.status() === 200);
    await page.goto(base + '/cockpit/chat/new');
    await answered;
    const list = page.getByTestId('conversation-list');
    await list.waitFor();
    const rows = list.getByTestId(/^conversation-item-\d+$/);
    await rows.first().waitFor();
    await delay(1500);
    const titles = await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') ?? node.innerText.split('\n')[0]));
    await shot(page, name);
    return titles;
  }
  o.listBefore = await chatList(ids[0] + '-list');
  step('task chat: open the run from the Runs tab');
  await page.goto(base + '/cockpit/tasks/' + task.id);
  await openTaskControls(page);
  await page.getByRole('tab', { name: 'Runs', exact: true }).click();
  await page.getByTestId('task-runs-row-0').click();
  const read = page.waitForResponse(res => new URL(res.url()).pathname === threads + '/' + run.conversation_id);
  await page.getByTestId('task-run-open').click();
  await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}$/);
  const named = page.getByTestId('chat-task-run-task');
  await named.waitFor();
  o.opened = { path: new URL(page.url()).pathname, http: (await read).status(), task: (await named.innerText()).trim() };
  await shot(page, ids[0]);
  step('task chat: the chat list afterwards');
  o.listAfter = await chatList(ids[0] + '-list-after');
  return judgeTaskRunChat(o);
}

// ---- Journey 2: Renew in Settings › Rules --------------------------------------------------------------------
async function renewalJourney() {
  step('renewal: local sign-in provider, model and notes service');
  const person = await member('qa14525-rule-member');
  const issuer = await startIssuer({ browserLogin: { email: person.email, redirectOrigin: base } });
  const notes = await startNotes();
  const set = (path, value) => api('/v1/settings/' + path, { key: owner.api_key, method: 'PUT', expect: 200, body: { value } });
  try {
    const tenant = (await api('/v1/identity/tenants/' + owner.tenant_id, { key: owner.api_key, expect: 200 })).data;
    await set('auth.providers', [
      { protocol: 'api_key', id: 'api-key', label: 'SubKit API key' },
      { protocol: 'oidc', id: 'qa-oidc', label: 'QA identity provider', issuer_url: issuer.url, client_id: 'qa-desktop-fixture',
        scopes: 'openid profile email', tenant_slug: tenant.slug, signup_policy: 'existing_tenant', link_by_email: true },
    ]);
    const connection = (await api('/v1/settings/ai/connections', { key: owner.api_key, method: 'POST', expect: 201, body: {
      name: 'Synthetic notes model', kind: 'openai_compatible', base_url: notes.modelUrl, api_key: 'synthetic-offline' } })).data;
    await api('/v1/settings/ai/roles/chat', { key: owner.api_key, method: 'PUT', expect: 200, body: { targets: [{ connection_id: connection.id, model: MODEL }] } });
    const connector = (await api('/v1/connectors', { key: owner.api_key, method: 'POST', expect: 201, body: {
      name: 'Cedar Notes', slug: 'cedar-notes', driver: 'http', auth_type: 'none', environment: 'dev', base_url: notes.origin } })).data;
    notes.useConnector(connector.id);

    step('renewal: sign the member in through the identity provider');
    // The Engine applies a saved sign-in setting a moment later.
    await until('the identity provider on the sign-in page', () => request('/v1/identity/login/start', { headers: { accept: 'text/html' } }).then(res => res.text()),
      html => html.includes('auth-provider-sso'));
    const page = await signInPage();
    await page.getByTestId('auth-provider-sso').click();
    await page.getByTestId('qa-oidc-continue').click();
    await enterCockpit(page);
    const rules = async () => itemsOf((await api('/v1/approval-rules', { key: person.reader, expect: 200 })).data);
    const written = () => notes.received.filter(row => row.method === 'POST').map(row => row.text);

    const text = 'Cedar shift update amber';
    for (const time of [1, 2]) {
      step('renewal: allow the note once, time ' + time);
      await page.goto(base + '/cockpit/chat/new');
      await page.getByTestId('chat-composer-input').fill(noteRequest(text));
      await page.getByTestId('chat-composer-submit').click();
      const allow = page.getByRole('button', { name: 'Allow once', exact: true }).filter({ visible: true }).first();
      await allow.waitFor({ timeout: 30000 });
      fail(written().length === time - 1, 'the note was written before the member allowed it');
      await allow.click();
      await until('the allowed note', written, rows => rows.length === time);
    }
    step('renewal: save the offered rule');
    const saveRule = page.getByRole('button', { name: 'Save as rule', exact: true }).filter({ visible: true }).first();
    await saveRule.waitFor({ timeout: 30000 });
    await shot(page, ids[1] + '-offer');
    await saveRule.click();
    const [before] = await until('the saved rule', rules, rows => rows.some(row => row.state === 'active'));
    const o = { member: person.id, before, notesBefore: written() };
    fail(o.notesBefore.length === 2 && o.notesBefore.every(row => row === text), 'the notes service received ' + JSON.stringify(o.notesBefore));

    step('renewal: Renew in Settings › Rules');
    // Saving the rule also set 90 days. The pause makes a renewal that changes nothing visible.
    await delay(5000);
    await openSettingsPlace(page, 'rules');
    const renew = page.getByTestId('settings-rule-renew');
    await renew.waitFor();
    fail(await renew.count() === 1, 'Settings › Rules offers Renew ' + await renew.count() + ' times');
    await shot(page, ids[1] + '-before');
    const answered = page.waitForResponse(res => res.request().method() === 'POST' && /\/v1\/approval-rules\/[^/]+\/renew$/.test(new URL(res.url()).pathname));
    o.clickedAt = Date.now();
    await renew.click();
    const response = await answered;
    o.answeredAt = Date.now();
    o.http = response.status();
    o.renewedId = new URL(response.url()).pathname.split('/').at(-2);

    step('renewal: read back after a reload');
    await page.reload();
    const validity = page.getByTestId('settings-rule-validity');
    await validity.waitFor();
    const after = await rules();
    o.rulesAfter = after.map(row => row.id);
    o.after = after.find(row => row.id === before.id) ?? null;
    o.reloaded = (await validity.innerText()).replace(/\s+/g, ' ').trim();
    await shot(page, ids[1]);
    o.audit = itemsOf((await api('/v1/audit-log?' + new URLSearchParams({ action: 'tool_approval_rule.renewed', resource_id: before.id }), { key: owner.api_key, expect: 200 })).data)
      .map(({ action, actor_id, resource_id, ts }) => ({ action, actor_id, resource_id, ts }));
    o.notesAfter = written();
    o.signIn = issuer.events.map(row => row.event);
    save(ids[1] + '.notes.json', { received: notes.received, model: notes.turns });
    return judgeRenewal(o);
  } finally {
    await notes.close();
    await issuer.close();
  }
}

// ---- Journey 3: subkit clipper install -----------------------------------------------------------------------
/** The files of a ZIP archive with their SHA-256, read by a tool that is not part of SubKit. */
const archiveFiles = path => JSON.parse(execFileSync('python3', ['-I', '-c',
  'import hashlib,json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({i.filename:hashlib.sha256(z.read(i)).hexdigest() for i in z.infolist() if not i.is_dir()}))', path], { encoding: 'utf8' }));
const CONFIG = 'install-config.json';
/** An installation as it is on disk: its configuration and the files that differ from the release archive. */
function installation(directory, released) {
  const found = Object.fromEntries(readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name)).map(path => [path.slice(directory.length + 1), readFileSync(path)]));
  const { [CONFIG]: config, ...assets } = found;
  const names = [...new Set([...Object.keys(released).filter(name => name !== CONFIG), ...Object.keys(assets)])].sort();
  return { config: config ? JSON.parse(config.toString('utf8')) : null, files: Object.keys(assets).length,
    differing: names.filter(name => !assets[name] || sha256(assets[name]) !== released[name]) };
}
async function clipperJourney() {
  step('clipper: release archive');
  const person = await member('qa14525-clipper-member');
  const o = { addresses: { primary: base, secondary: base.replace('127.0.0.1', 'localhost') }, staleFile: 'manifest.json' };
  const served = await request('/install/clipper.zip');
  const bytes = Buffer.from(await served.arrayBuffer());
  const release = JSON.parse(readFileSync(join(out, 'release.json'), 'utf8'));
  o.archive = { http: served.status, sha256: 'sha256:' + sha256(bytes), released: release.asset_digests['subkit-clipper.zip'] };
  const archive = join(runtime, 'served-clipper.zip');
  writeFileSync(archive, bytes);
  const released = archiveFiles(archive);

  step('clipper: two CLI profiles');
  const cli = commandLine('qa14525-clipper-home');
  cli.ok('login', '--engine-url', o.addresses.primary, '--api-key', person.key, '--profile', 'primary');
  cli.ok('login', '--engine-url', o.addresses.secondary, '--api-key', person.key, '--profile', 'secondary');
  const active = () => cli.ok('profile', 'list').split('\n').find(line => line.includes('*'))?.match(/\b(primary|secondary)\b/)?.[1] ?? null;
  const directories = { updated: join(cli.home, '.subkit', 'clipper'), fresh: join(cli.home, 'clipper-fresh'), explicit: join(cli.home, 'clipper-explicit') };
  const read = name => installation(directories[name], released);

  step('clipper: first installation with the primary profile');
  cli.ok('profile', 'use', 'primary');
  cli.ok('clipper', 'install', '--no-open');
  o.first = read('updated');
  step('clipper: update after switching the profile');
  // An older installation: an update that does nothing would leave this file as it is.
  writeFileSync(join(directories.updated, o.staleFile), '{"version":"0.0.0"}\n');
  o.stale = read('updated');
  cli.ok('profile', 'use', 'secondary');
  o.activeBeforeUpdate = active();
  cli.ok('clipper', 'install', '--no-open');
  o.updated = read('updated');
  step('clipper: new installation with the active profile');
  cli.ok('clipper', 'install', '--no-open', '--dir', directories.fresh);
  o.fresh = read('fresh');
  step('clipper: new installation with an explicit address');
  cli.ok('clipper', 'install', '--no-open', '--dir', directories.explicit, '--engine-url', o.addresses.primary);
  o.explicit = read('explicit');
  o.final = { updated: read('updated'), fresh: read('fresh') };
  o.activeAfter = active();

  step('clipper: the configured addresses lead to the Engine');
  o.reached = [];
  for (const name of ['updated', 'fresh', 'explicit']) {
    const address = o.final[name]?.config?.engine_url ?? o[name].config?.engine_url;
    const answer = await fetch(address + '/ready', { signal: AbortSignal.timeout(10000) });
    http.push({ method: 'GET', path: '/ready', status: answer.status });
    const page = await freshPage();
    await page.goto(address);
    const signIn = await page.getByTestId('auth-provider-api-key').waitFor().then(() => true, () => false);
    await shot(page, name === 'updated' ? ids[2] : ids[2] + '-' + name);
    o.reached.push({ name, address, http: answer.status, cockpit: signIn && new URL(page.url()).origin === address });
    await closeContext(page);
  }
  return judgeClipper(o);
}

// ---- Journey 4: subkit files restore -------------------------------------------------------------------------
/** The HTTP status the Engine logged for the CLI's request. */
const loggedStatus = (method, path) => until('the Engine log entry of ' + method + ' on the restore', () => readFileSync(join(runtime, 'engine.raw'), 'utf8').split('\n').flatMap(line => {
  try { const row = JSON.parse(line); return row.action === 'request.completed' && row.method === method && row.path === path ? [row.status] : []; } catch { return []; }
}), rows => rows.length > 0, 10000).then(rows => rows.at(-1));
async function restoreJourney() {
  step('restore: curator and reader');
  const curator = await member('qa14525-file-curator'), reader = await member('qa14525-file-reader');
  const cli = commandLine('qa14525-curator-home', curator.key);
  // A download with an API key waits for an Egress approval; the reader downloads in a browser session.
  const readerPage = await cockpit(reader.key);
  const cookie = (await readerPage.context().cookies(base)).map(({ name, value }) => { secrets.push(value); return name + '=' + value; }).join('; ');
  const original = 'Synthetic manifest version one.\n', replacement = 'Synthetic manifest version two.\n';
  writeFileSync(join(cli.home, 'manifest-original.txt'), original);
  writeFileSync(join(cli.home, 'manifest-current.txt'), replacement);
  const o = { sha256: { original: sha256(original), replacement: sha256(replacement) } };
  step('restore: a file with two versions');
  o.file = JSON.parse(cli.ok('files', 'upload', 'manifest-original.txt', '--json')).id;
  cli.ok('files', 'replace', o.file, 'manifest-current.txt', '--json');
  const path = '/v1/files/' + o.file;
  const seen = async () => {
    const versions = itemsOf((await api(path + '/versions', { key: reader.reader, expect: 200 })).data).map(({ version, current }) => ({ version, current }));
    const download = await request(path + '/content', { headers: { cookie } });
    return { versions, content: { http: download.status, sha256: sha256(Buffer.from(await download.arrayBuffer())) } };
  };
  o.before = await seen();
  step('restore: the current version');
  const refused = cli.run('files', 'restore', o.file, '2', '--json');
  const answer = [refused.stdout, refused.stderr].join('\n');
  o.refused = { exit: refused.exit, http: await loggedStatus('POST', path + '/versions/2/restore'), code: /"code":\s*"([a-z_]+)"/.exec(answer)?.[1] ?? null, error: answer.trim().slice(0, 300) };
  o.afterRefusal = await seen();
  step('restore: the earlier version');
  const restored = cli.run('files', 'restore', o.file, '1', '--json');
  o.restored = { exit: restored.exit, ...(restored.exit === 0 ? { id: JSON.parse(restored.stdout).id } : { error: restored.stderr.trim().slice(0, 300) }) };
  o.afterRestore = await seen();
  step('restore: version history in the Cockpit');
  await readerPage.goto(base + '/cockpit/files/' + o.file);
  await readerPage.getByTestId('kn-tab-versions').click();
  await readerPage.getByTestId('kn-version-1').waitFor();
  o.cockpit = await readerPage.getByTestId(/^kn-version-\d+$/).evaluateAll(nodes => nodes.map(node => Number(node.dataset.testid.split('-').at(-1))));
  await shot(readerPage, ids[3]);
  return judgeRestore(o);
}

const journeys = [taskRunChatJourney, renewalJourney, clipperJourney, restoreJourney];
try {
  owner = (await api('/v1/bootstrap/complete', { method: 'POST', expect: 200, body: {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'qa14525-owner@example.test', tenant_name: 'Synthetic QA14525 cockpit workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } })).data;
  secrets.push(owner.api_key);
  await api('/v1/settings/server.public_base_url', { key: owner.api_key, method: 'PUT', expect: 200, body: { value: base } });
  // The synthetic model, notes service and identity provider listen on loopback.
  await api('/v1/settings/egress.mode', { key: owner.api_key, method: 'PUT', expect: 200, body: { value: 'permissive' } });
  for (const [index, id] of ids.entries()) {
    if (!selected.includes(id)) continue;
    step('');
    let row;
    try { row = await journeys[index](); }
    catch (error) {
      const pages = (browser?.contexts() ?? []).flatMap(context => context.pages());
      for (const [n, page] of pages.entries()) await shot(page, id + '-interrupted-' + n);
      row = { status: 'failed', expected: expected[index], actual: redact((stage ? stage + ': ' : '') + String(error.message).split('\n')[0]) };
    }
    for (const context of browser?.contexts() ?? []) await context.close().catch(() => {});
    const { observation, ...judged } = row;
    save(id + '.observation.json', observation ?? null);
    attempts.push({ id, ...judged, evidence: [id + '.observation.json', id + '.png'] });
  }
  claimedExecutions.push(...itemsOf((await api('/v1/executions?limit=100', { key: owner.api_key, expect: 200 })).data).map(row => row.id));
} catch (error) {
  for (const [index, id] of ids.entries())
    if (selected.includes(id) && !attempts.some(row => row.id === id))
      attempts.push({ id, status: 'blocked', expected: expected[index], reason: redact('Setup did not complete: ' + String(error.message).split('\n')[0]) });
} finally {
  await browser?.close();
}
const status = attempts.some(row => row.status === 'failed') ? 'failed' : attempts.some(row => row.status === 'blocked') ? 'blocked' : 'passed';
save('browser-calls.json', { calls: browserCalls });
save('attempt.json', { started, finished: new Date().toISOString(), http, executions: claimedExecutions, attempts, verdict_before_log_check: status });
