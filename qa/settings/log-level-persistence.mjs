import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const { QA_BASE, QA_RUNTIME, QA_CLI, SUBKIT_BOOTSTRAP_KEY } = process.env;
assert.equal(new URL(QA_BASE).hostname, '127.0.0.1');
const stage = process.argv[2];
const evidence = QA_RUNTIME + '/evidence';
mkdirSync(evidence, { recursive: true });
let key = process.env.SUBKIT_API_KEY;
const samples = [];
const setting = 'log.level';
const control = 'queue.abort_poll_interval_ms';

async function request(path, body) {
  const response = await fetch(QA_BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status);
  return response.json();
}

function cli(operation, path, value, tenant) {
  const args = ['settings', operation, path];
  if (operation === 'set') args.push(JSON.stringify(value));
  args.push('--engine-url', QA_BASE, '--json');
  if (tenant) args.push('--tenant', tenant);
  const raw = execFileSync(QA_CLI, args, {
    env: { ...process.env, SUBKIT_API_KEY: key, XDG_CONFIG_HOME: QA_RUNTIME + '/cli-home', NO_UPDATE_CHECK: '1' },
    encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const { meta, value: result, requiresRestart } = JSON.parse(raw);
  return { value: result, ...(meta ? { meta } : {}), ...(requiresRestart !== undefined ? { requiresRestart } : {}) };
}

function leaf(object, path) {
  return object?.[path] ?? path.split('.').reduce((value, part) => value?.[part], object) ?? null;
}

async function sample(label, elapsedMs) {
  const cliLog = cli('get', setting);
  const apiLog = await request('/v1/settings/' + setting);
  const cliControl = cli('get', control);
  const configuration = await request('/v1/settings/runtime');
  const revision = await request('/v1/settings/revisions/' + configuration.saved_revision);
  samples.push({
    label, elapsed_ms: elapsedMs, utc: new Date().toISOString(),
    cli_log: cliLog, api_log: { value: apiLog.value, meta: apiLog.meta },
    cli_control: cliControl,
    runtime: {
      saved_revision: configuration.saved_revision, active_revision: configuration.active_revision,
      activation_status: configuration.activation_status,
      pending_restart_fields: configuration.pending_restart_fields,
      log: leaf(configuration.settings, setting), control: leaf(configuration.settings, control),
    },
    revision: {
      status: revision.status, activated_at: revision.activated_at, digest: revision.digest,
      log: leaf(revision.document, setting), control: leaf(revision.document, control),
      document_keys: Object.keys(revision.document),
    },
  });
}

async function logProbe(label) {
  const start = new Date().toISOString();
  const values = Array.from({length: 3}, () => cli('get', setting).value);
  await sleep(100);
  samples.push({ label, start, end: new Date().toISOString(), values });
}

try {
  if (stage === 'write') {
    const boot = await request('/v1/bootstrap/complete', {
      token: SUBKIT_BOOTSTRAP_KEY, admin_email: 'settings-qa@subkit-qa.example',
      tenant_name: 'Settings QA', llm_provider: 'mock', llm_api_key: 'mock',
    });
    key = boot.api_key;
    writeFileSync(QA_RUNTIME + '/operator-key', key, { mode: 0o600 });
    await sample('baseline');
    await logProbe('before log change');
    const save = cli('set', setting, 'warn');
    const start = performance.now();
    samples.push({ label: 'log write', ...save });
    for (const checkpoint of [0, 2000, 10000, 30000]) {
      await sleep(Math.max(0, checkpoint - (performance.now() - start)));
      await sample('log checkpoint ' + checkpoint, Math.round(performance.now() - start));
    }
    await logProbe('after hot log change');
    const controlWrite = cli('set', control, 750);
    samples.push({ label: 'control write', ...controlWrite });
    await sample('control immediate');
    await sleep(5000);
    await sample('control after 5 seconds');
  } else if (stage === 'reopen') {
    assert.ok(key, 'Use the same operator key after restart');
    await sample('after engine restart');
    await logProbe('after log restart');
  } else if (stage === 'overlay' || stage === 'overlay-reopen') {
    assert.ok(key, 'Use the same operator key');
    const configuration = await request('/v1/settings/runtime');
    const tenants = Object.keys(configuration.settings.tenants ?? {});
    assert.equal(tenants.length, 1, 'Expected one fixture workspace');
    const tenant = tenants[0];
    const path = 'ui.theme';
    const readTheme = label => samples.push({
      label, engine: cli('get', path), workspace: cli('get', path, undefined, tenant),
    });
    if (stage === 'overlay') {
      readTheme('before workspace write');
      samples.push({ label: 'workspace write', ...cli('set', path, 'dark', tenant) });
      await sleep(2500);
      readTheme('after workspace write');
    } else {
      readTheme('after restart');
    }
    assert.equal(samples.at(-1).engine.value, 'auto');
    assert.equal(samples.at(-1).workspace.value, 'dark');
    assert.equal(samples.at(-1).workspace.meta.source, 'tenant');
  } else if (stage === 'restart-only' || stage === 'restart-only-reopen') {
    assert.ok(key, 'Use the same operator key');
    const path = 'errors.ring_size';
    if (stage === 'restart-only') {
      samples.push({ label: 'baseline', ...cli('get', path) });
      try {
        samples.push({ label: 'write', ...cli('set', path, 101) });
      } catch (error) {
        samples.push({ label: 'write', exit: error.status,
          advertised_restart: /restart/i.test(String(error.stdout) + String(error.stderr)) });
      }
      await sleep(2500);
    }
    const state = await request('/v1/settings/runtime');
    samples.push({
      label: 'effective and configured', effective: cli('get', path),
      saved: leaf(state.settings, path), saved_revision: state.saved_revision,
      active_revision: state.active_revision, activation_status: state.activation_status,
      pending_restart_fields: state.pending_restart_fields,
    });
  } else if (stage === 'check') {
    const read = name => JSON.parse(readFileSync(evidence + '/' + name + '.json', 'utf8'));
    const write = read('write');
    const result = label => write.find(sample => sample.label === label);
    const initial = result('baseline');
    assert.equal(initial.cli_log.value, 'info');
    assert.equal(initial.cli_log.meta.scope, 'global');
    assert.equal(initial.cli_log.meta.requiresRestart, false);
    assert.equal(result('log write').value, 'warn');
    assert.equal(result('log write').requiresRestart, false);
    const immediate = result('log checkpoint 0');
    assert.ok(['info', 'warn'].includes(immediate.cli_log.value));
    for (const checkpoint of [2000, 10000, 30000]) {
      const observed = result('log checkpoint ' + checkpoint);
      assert.equal(observed.cli_log.value, 'warn');
      assert.equal(observed.api_log.value, 'warn');
      assert.equal(observed.runtime.activation_status, 'active');
      assert.equal(observed.runtime.saved_revision, observed.runtime.active_revision);
      assert.deepEqual(observed.runtime.pending_restart_fields, []);
      assert.equal(observed.revision.log, 'warn');
    }
    assert.equal(result('control write').requiresRestart, false);
    assert.equal(result('control after 5 seconds').cli_control.value, 750);
    const [restarted] = read('reopen');
    assert.equal(restarted.cli_log.value, 'warn');
    assert.equal(restarted.cli_control.value, 750);
    samples.push({ passed: true, immediate: immediate.cli_log.value, converged_by_ms: 2000 });
  } else {
    throw new Error('Unknown Settings test stage');
  }
} finally {
  writeFileSync(evidence + '/' + stage + '.json', JSON.stringify(samples, null, 2) + '\n');
}
