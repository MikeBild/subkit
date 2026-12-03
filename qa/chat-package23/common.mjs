import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const { QA_RESULTS: out, QA_ENGINE_CONTAINER: engine } = process.env;
let base = process.env.QA_BASE;
const started = Date.now();
const receipts = [];
const reservation = JSON.parse(readFileSync(process.env.QA_RESERVATION, 'utf8'));
const rows = [];
let goal;
export const tray = '/v1/chat/composer/attachments';
export const threads = '/v1/conversations';
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const file = (name, value) => writeFileSync(out + '/' + name, JSON.stringify(value, null, 2) + '\n');

export async function call(path, { key, method = 'GET', body, status, binary } = {}) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  receipts.push({ goal, method, path: path.split('?')[0], status: response.status,
    trace_id: response.headers.get('x-trace-id'), reason: value?.code ?? null });
  if (status !== undefined) assert.equal(response.status, status, method + ' ' + path);
  return status === undefined ? { status: response.status, body: value } : value;
}

export function useRestartedEngine() {
  const binding = execFileSync('docker', ['port', engine, '3000/tcp'], { encoding: 'utf8' }).trim();
  const restarted = new URL('http://' + binding);
  assert.equal(restarted.hostname, '127.0.0.1');
  base = restarted.origin;
  return restarted.port;
}

export function externalReceipt(method, path, status, from, to) {
  receipts.push({ goal, method, path, status, from, to });
}

export function mcpReceipt(row) {
  receipts.push({ goal, method: 'POST', path: '/mcp', status: row.http,
    trace_id: row.traceId, rpc_method: row.method, tool: row.tool });
}

export async function browserReceipt(response) {
  const path = new URL(response.url()).pathname;
  receipts.push({ goal, method: response.request().method(), path, status: response.status(),
    trace_id: await response.headerValue('x-trace-id'), reason: null });
}

let admin;
export async function setup() {
  const boot = await call('/v1/bootstrap/complete', { method: 'POST', status: 200, body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'admin@package23.example',
    tenant_name: 'Synthetic chat journey workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  admin = boot.api_key;
  return admin;
}

export async function member(name) {
  const user = await call('/v1/identity/users', { key: admin, method: 'POST', status: 201, body: {
    email: name + '@package23.example', display_name: name, role: 'member', invite: {},
  } });
  await call('/v1/identity/invites/redeem', { method: 'POST', status: 200, body: { token: user.invite.plaintext_token } });
  async function credential(label, scopes) {
    const issued = await call('/v1/identity/api-keys', { key: admin, method: 'POST', status: 201, body: {
      owner_kind: 'user', owner_id: user.id, name: label, ...(scopes && { scopes }), expires_at: new Date(Date.now() + 30 * 60000).toISOString(),
    } });
    return issued.plaintext_key;
  }
  return { writer: await credential('Action session'), reader: await credential('Independent readback'), id: user.id, credential };
}

export async function journey(id, exercise) {
  assert.ok(reservation.goals[id], 'Unreserved goal ' + id);
  goal = id;
  const row = { id, expected: reservation.goals[id], contract: reservation.basis[id], observed: {} };
  rows.push(row);
  try {
    row.status = await exercise(row.observed) ? 'passed' : 'failed';
  } catch (error) {
    row.status = 'inconclusive';
    row.diagnostic = error.message.replace(/[A-Za-z0-9_-]{48,}/g, '[redacted]').slice(0, 400);
  }
  goal = undefined;
}

export function finish() {
  try {
    const end = Date.now();
    const logs = execFileSync('docker', ['logs', engine], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'] });
    const events = new Map(logs.split('\n').flatMap(line => {
      let event;
      try { event = JSON.parse(line); } catch { return []; }
      const timestamp = Date.parse(event.ts);
      return event.module === 'http' && event.action === 'request.completed' && timestamp >= started && timestamp <= end
        ? [[event.trace_id, event]] : [];
    }));
    const seen = new Set();
    const journal = receipts.map(receipt => {
      const matches = receipt.trace_id ? [events.get(receipt.trace_id)] :
        [...events.values()].filter(event => event.method === receipt.method &&
          event.path === receipt.path && event.status === receipt.status &&
          Date.parse(event.ts) >= receipt.from && Date.parse(event.ts) <= receipt.to);
      assert.equal(matches.length, 1, 'Ambiguous engine trace for ' + receipt.method + ' ' + receipt.path);
      const [event] = matches;
      assert.ok(event, 'Missing engine trace for ' + receipt.method + ' ' + receipt.path);
      assert.ok(!seen.has(event.trace_id), 'Duplicate trace ' + receipt.trace_id);
      seen.add(event.trace_id);
      assert.deepEqual([event.method, event.path, event.status], [receipt.method, receipt.path, receipt.status]);
      return { ...receipt, trace_id: event.trace_id, timestamp: event.ts, execution_id: event.trace_id };
    });
    writeFileSync(out + '/engine.jsonl', journal.map(row => JSON.stringify(row)).join('\n') + '\n');
  } catch (error) {
    for (const row of rows) {
      row.status = 'inconclusive';
      row.evidence_error = error.message;
    }
  }
  file('result.json', { cases: rows, started_at: new Date(started).toISOString(), finished_at: new Date().toISOString() });
  if (!rows.length || rows.some(row => row.status !== 'passed')) process.exitCode = 1;
}
