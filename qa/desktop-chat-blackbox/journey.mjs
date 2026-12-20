// QA-14476 journeys 1 and 2, black-box: the Engine of the release pin runs from the subject's assets
// (qa/lib/launcher.sh), the real SubKit Desktop runner bundle from the subject's assets runs in
// runner-host.mjs as a desktop device of the person, and a scripted OpenAI-compatible endpoint
// (model.mjs) stands in for the model. Effects are read back through channels independent of the
// chat answer: the model request's tool palette and text, device_runners over SQL, the runner's own
// states.
//
//   bun qa/desktop-chat-blackbox/journey.mjs <runner bundle>
// Needs QA_BASE, QA_LOCAL_LAUNCH, QA_RESULTS, QA_DATABASE_URL (qa/lib/launcher.sh).
import { SQL } from 'bun';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createJourney } from '../lib/product-journey.mjs';
import { blocked, CONTROL_PROMPT, IDS, judge, OFFLINE, offlineChecks, PROMPT, receipt, turnRequest } from './cases.mjs';
import { MODEL, startModel } from './model.mjs';

const env = process.env;
const runnerBundle = process.argv[2];
const selected = (env.QA_ONLY ? env.QA_ONLY.split(/[ ,]+/) : IDS).filter(id => IDS.includes(id));
const save = (name, value) => writeFileSync(join(env.QA_RESULTS, name), JSON.stringify(value, null, 2) + '\n');
const tree = join(env.QA_RUNTIME, 'desktop');
const modelRecord = join(env.QA_RESULTS, 'model-requests.jsonl');
const sql = new SQL({ url: env.QA_DATABASE_URL, max: 1, prepare: false });
const journey = createJourney(OFFLINE);

/** The runner of one desktop device, hosted like the Desktop app's utility process. */
function startRunner(config, privateKey) {
  const states = [];
  const messages = [];
  const child = spawn('node', [join(import.meta.dir, 'runner-host.mjs')],
    { stdio: ['pipe', 'pipe', 'inherit'], env: { PATH: env.PATH, TMPDIR: join(tree, 'tmp'), LANG: 'en_US.UTF-8' } });
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      try {
        const message = JSON.parse(line);
        messages.push(message);
        if (message.type === 'state') states.push(message.state);
      } catch { /* not a message */ }
    }
  });
  const exited = new Promise(resolve => child.on('exit', code => resolve(code)));
  child.stdin.write(JSON.stringify({ runner: runnerBundle, config, private_key: privateKey }) + '\n');
  return {
    states, messages, exited,
    async stop() {
      child.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
      const code = await Promise.race([exited, delay(10_000).then(() => null)]);
      if (code === null) child.kill('SIGKILL');
      return code;
    },
  };
}

async function waitFor(label, predicate, ms = 30_000) {
  const until = Date.now() + ms;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > until) throw new Error('timed out waiting for ' + label);
    await delay(250);
  }
}

const heartbeatOf = async id =>
  (await sql`select last_heartbeat_at from subkit.device_runners where id = ${id}`)[0]?.last_heartbeat_at ?? null;
const iso = value => (value ? new Date(value).toISOString() : null);

/** Points the workspace's chat model at the scripted endpoint through the runtime settings API. */
async function useModel(key, url, tenantId) {
  const tenant = '?tenant=' + tenantId;
  const apiKey = 'synthetic-qa14476';
  for (const [setting, value] of [['llm.providers.openai.base_url', url], ['llm.providers.openai.api_key', apiKey],
    ['llm.provider', 'openai'], ['llm.provider' + tenant, 'openai'], ['llm.model' + tenant, MODEL], ['llm.api_key' + tenant, apiKey]])
    await journey.ok('/v1/settings/' + setting, { key, method: 'PUT', body: { value } });
  await waitFor('the model settings', async () =>
    (await journey.api('/v1/settings/llm.provider' + tenant, { key })).result?.value === 'openai');
}

/** Enrolls a runner key for the person's desktop session (the Desktop app's main process does this). */
async function enroll() {
  const pair = generateKeyPairSync('ed25519');
  const enrolled = await journey.ok(journey.prefix() + '/v1/devices/runner/enroll', { session: true, method: 'POST',
    body: { public_key: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(), runner_version: env.QA_PIN_VERSION ?? 'qa' } },
  [201]);
  return { id: enrolled.device_runner_id, privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

function runnerConfig(id) {
  return {
    server_origin: env.QA_BASE, device_runner_id: id, ledger_path: join(tree, 'data', 'ledger.json'),
    runner_version: env.QA_PIN_VERSION ?? 'qa', locale: 'en', os: 'darwin', capabilities: ['files', 'browser'],
    generation: 0, unreported_stop: null,
    files: { personal_enabled: true, home: join(tree, 'home'), data_dir: join(tree, 'data'), folders: [], keep_out: [] },
    browser: { cli_path: join(tree, 'agent-browser-not-installed'), version: '0.0.0', data_dir: join(tree, 'browser'), sites: [] },
  };
}

const modelRecords = () =>
  readFileSync(modelRecord, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));

/** The person asks in the Cockpit chat (the Desktop app shows the same Cockpit), which names its client. */
async function askChat(text, facts, name) {
  const chat = await journey.api(journey.prefix() + '/v1/conversations', { session: true, method: 'POST',
    headers: { 'x-subkit-client': 'cockpit' }, body: { initial_message: text } });
  facts[name] = { status: chat.status, code: chat.result?.code ?? null };
}

async function offline(model) {
  const observed = { connected: false, heartbeat: {} };
  const facts = {};
  try {
    const { key, whoami } = await journey.owner();
    await useModel(key, model.url, whoami.tenant_id ?? whoami.tenant?.id);
    const device = await enroll();
    const runner = startRunner(runnerConfig(device.id), device.privateKey);
    try {
      observed.connected = Boolean(await waitFor('runner connected', () => runner.states.includes('connected')).catch(() => false));
      observed.heartbeat.before = iso(await waitFor('first heartbeat', () => heartbeatOf(device.id)).catch(() => null));
      // Control: while SubKit Desktop is online, the same chat offers tools for the device.
      await askChat(CONTROL_PROMPT, facts, 'control_chat');
      observed.control = turnRequest(modelRecords(), CONTROL_PROMPT);
    } finally {
      facts.runner_exit = await runner.stop();
      facts.runner_states = runner.states;
    }
    // Given: SubKit Desktop stopped a day ago. Its runner is gone; the stored heartbeat is moved back a day.
    await sql`update subkit.device_runners set last_heartbeat_at = now() - interval '1 day' where id = ${device.id}`;
    observed.heartbeat.after = iso(await heartbeatOf(device.id));
    observed.now = new Date().toISOString();
    await askChat(PROMPT, facts, 'chat');
    observed.request = turnRequest(modelRecords());
  } catch (error) {
    facts.error = String(error?.message ?? error).slice(0, 500);
  }
  const checks = offlineChecks({ ...observed, request: observed.request ?? null });
  if (facts.error) checks.push({ name: 'journey completed', ok: false, observed: facts.error });
  const verdict = judge(OFFLINE, checks);
  save(OFFLINE + '.json', { verdict, observed, facts });
  return verdict;
}

let attempts = [];
mkdirSync(join(tree, 'tmp'), { recursive: true });
for (const dir of ['home', 'data', 'browser']) mkdirSync(join(tree, dir), { recursive: true });
writeFileSync(modelRecord, '');
const model = await startModel(modelRecord);
try {
  if (selected.includes(OFFLINE)) attempts.push(await offline(model));
} catch (error) {
  attempts = blocked(selected, 'The suite stopped before it judged a journey: ' + String(error?.message ?? error).slice(0, 300));
} finally {
  model.close();
  await sql.close().catch(() => {});
  rmSync(tree, { recursive: true, force: true });
}
journey.finish({ status: receipt(attempts).status });
save('cases.json', { cases: attempts.map(({ checks, ...row }) => row) });
