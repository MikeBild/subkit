import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { exerciseReview, expected } from './review.mjs';

const env = process.env;
const id = 'chat-cli-starts-review-of-selected-same-category-notes';
const http = [];
const started = new Date().toISOString();
const secrets = [env.QA_BOOTSTRAP_KEY];
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), String(value));
let writer, reader, admin, phase = 'setup';
async function request(path, method = 'GET', body, key = method === 'GET' ? reader : writer) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  http.push({ path: new URL(path, env.QA_BASE).pathname, method, status: response.status, code: result?.code ?? null });
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${result?.code ?? ''}`);
  return result;
}
let row;
try {
  const boot = await request('/v1/bootstrap/complete', 'POST', {
    token: env.QA_BOOTSTRAP_KEY, admin_email: 'owner@example.test', tenant_name: 'Selected note review',
    llm_provider: 'mock', llm_api_key: 'mock',
  });
  admin = boot.api_key; secrets.push(admin);
  const member = await request('/v1/identity/users', 'POST', {
    email: 'reviewer@example.test', display_name: 'Synthetic reviewer', role: 'member', invite: {},
  }, admin);
  await request('/v1/identity/invites/redeem', 'POST', { token: member.invite.plaintext_token });
  for (const label of ['CLI writer', 'Independent HTTP reader']) {
    const issued = await request('/v1/identity/api-keys', 'POST', {
      owner_kind: 'user', owner_id: member.id, name: label,
    }, admin);
    secrets.push(issued.plaintext_key);
    if (!writer) writer = issued.plaintext_key; else reader = issued.plaintext_key;
  }
  phase = 'journey';
  row = await exerciseReview({ request, cli: args => {
    const from = Date.now();
    const result = spawnSync(env.QA_CLI, args, { encoding: 'utf8', timeout: 40000, env: {
      PATH: env.PATH, HOME: env.QA_RUNTIME + '/cli-home', SUBKIT_ENGINE_URL: env.QA_BASE,
      SUBKIT_API_KEY: writer, NO_UPDATE_CHECK: '1', NO_COLOR: '1',
    } });
    if (result.error) throw result.error;
    for (const line of readFileSync(env.QA_RUNTIME + '/engine.raw', 'utf8').split('\n')) {
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      if (event.action === 'request.completed' && event.trace_id?.startsWith('cli-') && Date.parse(event.ts) >= from)
        http.push({ method: event.method, path: event.path, status: event.status ?? event.status_code });
    }
    return { exit: result.status, stdout: safe(result.stdout), stderr: safe(result.stderr), base: env.QA_BASE };
  } });
} catch (error) {
  row = { status: phase === 'setup' || error.name === 'TimeoutError' || error.code === 'ENOENT' ? 'blocked' : 'failed',
    expected, actual: safe(error.message), reason: safe(error.message) };
}
writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify({ started, finished: new Date().toISOString(), verdict_before_log_check: row.status, attempts: [{ id, ...row, evidence: id + '.json' }], http }, null, 2) + '\n');
writeFileSync(env.QA_RESULTS + '/' + id + '.json', JSON.stringify(row, null, 2) + '\n');

