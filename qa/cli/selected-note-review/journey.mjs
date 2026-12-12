import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { exerciseReview, expected } from './review.mjs';

const env = process.env;
const id = 'chat-cli-starts-review-of-selected-same-category-notes';
const http = [];
const secrets = [env.QA_BOOTSTRAP_KEY];
const safe = value => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), String(value));
let writer, reader, admin, phase = 'setup';
async function request(path, method = 'GET', body, key = method === 'GET' ? reader : writer) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  http.push({ path, method, status: response.status, code: result?.code ?? null });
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
    const result = spawnSync(env.QA_CLI, args, { encoding: 'utf8', timeout: 40000, env: {
      PATH: env.PATH, HOME: env.QA_RUNTIME + '/cli-home', SUBKIT_ENGINE_URL: env.QA_BASE,
      SUBKIT_API_KEY: writer, NO_UPDATE_CHECK: '1', NO_COLOR: '1',
    } });
    if (result.error) throw result.error;
    return { exit: result.status, stdout: safe(result.stdout), stderr: safe(result.stderr), base: env.QA_BASE };
  } });
} catch (error) {
  row = { status: phase === 'setup' || error.name === 'TimeoutError' || error.code === 'ENOENT' ? 'blocked' : 'failed',
    expected, actual: safe(error.message), reason: safe(error.message) };
}
writeFileSync(env.QA_RESULTS + '/result.json', JSON.stringify({ cases: [{ id, ...row }], http }, null, 2) + '\n');
writeFileSync(env.QA_RESULTS + '/' + id + '.json', JSON.stringify(row, null, 2) + '\n');
if (row.status === 'blocked') process.exitCode = 77;
