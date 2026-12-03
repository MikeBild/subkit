import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const start = Date.now();
const output = env.QA_FIRST_OUTPUT;
const expected = 'Both documented formats pass two independently named headers to the post-attach probe, which returns HTTP 200 once for each connector.';
const run = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [{ id: 'cli-vault-attach-documented-comma-separated-headers',
    expected, basis: 'apps/engine/src/http/reference/onboard-an-app.en.md:95-110', status: 'blocked', cli: [], http: [], observed: {} }] };
const row = run.cases[0];
const alpha = randomBytes(16).toString('hex');
const beta = randomBytes(16).toString('hex');
const calls = [];
const server = createServer((req, res) => {
  const entry = { path: req.url, method: req.method,
    alphaExact: req.headers['x-fixture-alpha'] === alpha,
    betaExact: req.headers['x-fixture-beta'] === beta,
    betaPresent: req.headers['x-fixture-beta'] !== undefined };
  entry.status = entry.alphaExact && entry.betaExact ? 200 : 401;
  calls.push(entry);
  res.writeHead(entry.status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(entry.status === 200 ? { ok: true } : { code: 'fixture_header_mismatch' }));
});
let key;
let proofReady = false;
let reason;
const sanitize = text => String(text).replaceAll(alpha, '[fixture-value]').replaceAll(beta, '[fixture-value]')
  .replaceAll(env.QA_FIRST_BOOTSTRAP, '[fixture-token]').replace(/wf_live_[\w-]+/g, '[fixture-key]')
  .replaceAll(process.cwd(), '[fixture-directory]');

async function http(path, status, body, method = body === undefined ? 'GET' : 'POST') {
  const res = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(15000), headers: {
    'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  row.http.push({ path, method, status: res.status });
  assert.equal(res.status, status, method + ' ' + path);
  return res.json();
}

async function attach(id, input, format) {
  const args = ['vault', 'attach', id, '--mode', 'header', '--json'];
  const child = spawn(env.QA_FIRST_CLI, args, { timeout: 24000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
    SUBKIT_API_KEY: key, NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', value => { stdout += value; });
  child.stderr.setEncoding('utf8').on('data', value => { stderr += value; });
  const exit = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  row.cli.push({ args, format, exit, stdout: sanitize(stdout), stderr: sanitize(stderr) });
  return { exit, probe: JSON.parse(stdout).probe };
}

try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const boot = await http('/v1/bootstrap/complete', 200, { token: env.QA_FIRST_BOOTSTRAP,
    admin_email: 'headers@example.test', tenant_name: 'Synthetic credential headers',
    llm_provider: 'mock', llm_api_key: 'mock' });
  key = boot.api_key;
  const person = await http('/v1/identity/api-keys', 201, {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic header curator',
  });
  key = person.plaintext_key;
  await http('/v1/settings/egress.mode', 200, { value: 'permissive' }, 'PUT');
  let mode;
  for (let attempt = 0; attempt < 12; attempt++) {
    mode = (await http('/v1/settings/egress.mode', 200)).value;
    if (mode === 'permissive') break;
    await delay(300);
  }
  assert.equal(mode, 'permissive', 'Explicit fixture egress setting must be visible');
  await delay(1200);
  const connectors = {};
  for (const format of ['newline', 'comma']) {
    connectors[format] = (await http('/v1/connectors', 201, {
      slug: 'credential-pairs-' + format, name: 'Synthetic credential pair ' + format, driver: 'http',
      auth_type: 'header', environment: 'dev', base_url: 'http://127.0.0.1:' + server.address().port,
      config: { probe_endpoint: { method: 'GET', path: '/probe-' + format, expected_status: [200, 200] } },
    })).id;
  }
  assert.equal(calls.length, 0, 'Receiver must be idle before either attach');
  row.status = 'inconclusive';
  row.observed.newline = await attach(connectors.newline, 'X-Fixture-Alpha=' + alpha + '\nX-Fixture-Beta=' + beta, 'newline');
  row.observed.comma = await attach(connectors.comma, 'X-Fixture-Alpha=' + alpha + ',X-Fixture-Beta=' + beta, 'comma');
  row.observed.receiver = calls;

  const journal = readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const requests = [...row.http.map(entry => ({ ...entry, execution: null }))];
  for (const id of Object.values(connectors)) {
    for (const suffix of ['credentials', 'test']) {
      const path = '/v1/connectors/' + id + '/' + suffix;
      const matches = journal.filter(entry => entry.module === 'http' && entry.action === 'request.completed' &&
        entry.method === 'POST' && entry.path === path && Date.parse(entry.ts) >= start);
      assert.equal(matches.length, 1, 'Exactly one Engine response required for ' + path);
      requests.push({ method: 'POST', path, status: matches[0].status, execution: null });
    }
  }
  writeEngineRequestProof(output, start, requests, 'engine.log');
  assert.deepEqual(row.observed.newline, { exit: 0, probe: { ok: true } });
  assert.deepEqual(calls.filter(call => call.path === '/probe-newline'), [
    { path: '/probe-newline', method: 'GET', alphaExact: true, betaExact: true, betaPresent: true, status: 200 },
  ]);
  proofReady = true;
  assert.deepEqual(row.observed.comma, { exit: 0, probe: { ok: true } });
  assert.deepEqual(calls, [
    { path: '/probe-newline', method: 'GET', alphaExact: true, betaExact: true, betaPresent: true, status: 200 },
    { path: '/probe-comma', method: 'GET', alphaExact: true, betaExact: true, betaPresent: true, status: 200 },
  ]);
  row.status = 'passed';
} catch (error) {
  if (proofReady) row.status = 'failed';
  reason = sanitize(error.message).slice(0, 900);
  process.exitCode = 1;
} finally {
  if (reason) row.reason = reason;
  server.closeAllConnections();
  server.close();
  writeFileSync(output + '/result.json', JSON.stringify(run, null, 2) + '\n');
}
