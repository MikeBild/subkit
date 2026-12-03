import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeEngineRequestProof } from '../engine-request-proof.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';


const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
if (!base || !runtime || !bootstrapToken) {
  throw new Error('QA_BASE, QA_RUNTIME and SUBKIT_BOOTSTRAP_KEY are required');
}

assert.equal(new URL(base).hostname, '127.0.0.1', 'managed fixture must use IPv4 loopback');
async function request(path, { expected, method = 'GET', key = admin, body } = {}) {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(20_000),
    headers: {
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => null);
  if (expected) {
    assert.ok(
      [expected].flat().includes(response.status),
      method + ' ' + path + ' returned HTTP ' + response.status + ' ' + (json?.code ?? ''),
    );
  }
  return { status: response.status, json, traceId: response.headers.get('x-trace-id') };
}

async function createUser(email, displayName) {
  const user = (
    await request('/v1/identity/users', {
      method: 'POST',
      expected: 201,
      body: { email, display_name: displayName, role: 'admin', invite: {} },
    })
  ).json;
  await request('/v1/identity/invites/redeem', {
    method: 'POST',
    expected: 200,
    key: null,
    body: { token: user.invite.plaintext_token },
  });
  return user;
}

async function issueKey(userId, name, scopes) {
  return (
    await request('/v1/identity/api-keys', {
      method: 'POST',
      expected: 201,
      body: {
        owner_kind: 'user',
        owner_id: userId,
        name,
        ...(scopes ? { scopes } : {}),
        expires_at: new Date(Date.now() + 45 * 60_000).toISOString(),
      },
    })
  ).json.plaintext_key;
}

const evidence = runtime + '/evidence';
const themePath = '/v1/settings/ui.theme';
const restartPath = '/v1/system/restart-status';
const runId = randomUUID();
const startedAt = Date.now();
const requests = [];
const cases = [];
let admin;
async function api(route, method, key, body) {
  const receipt = await request(route, { method, key, body });
  assert.ok(receipt.traceId, 'Settings response includes an engine trace ID');
  requests.push({ method, path: route.split('?')[0], status: receipt.status, execution: runId, traceId: receipt.traceId });
  return receipt;
}
async function goal(id, contract, expected, check) {
  const row = { id, expected, contract, actual: {}, status: 'blocked' };
  cases.push(row);
  try {
    row.status = await check(row.actual) ? 'passed' : 'failed';
  } catch (error) {
    row.error = String(error.message).split('\n')[0].slice(0, 230);
  }
}

try {
  const boot = (await request('/v1/bootstrap/complete', {
    key: null, method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'profile-admin@example.test',
      tenant_name: 'Synthetic Settings Team', llm_provider: 'mock', llm_api_key: 'mock' },
  })).json;
  admin = boot.api_key;
  const writer = await issueKey(boot.user_id, 'Synthetic editor');
  const observer = await createUser('profile-observer@example.test', 'Synthetic observer');
  assert.notEqual(observer.id, boot.user_id);
  const reader = await issueKey(observer.id, 'Independent settings reader');
  const scoped = await issueKey(observer.id, 'Workspace settings scoped writer', ['settings:read','settings:write']);
  assert.ok(boot.tenant_id);
  const overlay = themePath + '?tenant=' + boot.tenant_id;
  const reference = 'apps/engine/src/http/reference/engine-operator.en.md:40';
  const state = async () => {
    const r = await api(restartPath,'GET',reader);
    assert.equal(r.status,200);
    const {boot_id, saved_revision, active_revision, pending_restart_fields} = r.json;
    return {boot_id,saved_revision,active_revision,pending_restart_fields};
  };
  const get = async (route, key = reader) => {
    const r = await api(route,'GET',key);
    assert.equal(r.status,200);
    return {value:r.json.value,source:r.json.source ?? r.json.meta?.source};
  };
  const put = (route,key,value) => api(route,'PUT',key,{value});
  async function awaitOverlay(value) {
    const started = Date.now();
    const reads = [];
    for (let attempt = 0; attempt < 21; attempt++) {
      const observed = { ...await get(overlay), elapsedMs: Date.now() - started };
      reads.push(observed);
      if (observed.value === value && observed.source === 'tenant') break;
      await new Promise(resolve => setTimeout(resolve,250));
    }
    return { reads, final:reads.at(-1) };
  }

  await goal('workspace-scoped-setting-write-requires-explicit-tenant', reference,
    'A scoped settings writer can save the overlay with an explicit tenant. Omitting the tenant returns HTTP 403 operator_required and leaves the workspace and engine values unchanged.', async actual => {
      const inherited = await get(themePath);
      const control = await put(overlay,scoped,'light');
      actual.controlReadback = await awaitOverlay('light');
      actual.before = actual.controlReadback.final;
      const denied = await put(themePath,scoped,'dark');
      actual.after = await get(overlay);
      actual.engine = await get(themePath);
      actual.control = control.status;
      actual.refusal = {status:denied.status,code:denied.json?.code};
      return actual.control === 200 && actual.before.value === 'light' &&
        actual.before.source === 'tenant' && actual.refusal.status === 403 &&
        actual.refusal.code === 'operator_required' && actual.after.value === actual.before.value &&
        actual.engine.value === inherited.value;
    });

  await goal('workspace-overlay-retry-after-pending-engine-restart', reference,
    'When the engine operator has saved a restart-required revision, a scoped overlay write returns HTTP 409 operator_change_pending without effect. After an actual restart the overlay remains unchanged until an explicit retry succeeds.', async actual => {
      const baseline = await put(overlay,scoped,'light');
      actual.baseline = await awaitOverlay('light');
      actual.bootBefore = await state();
      const ring = await get('/v1/settings/errors.ring_size');
      const pending = await put('/v1/settings/errors.ring_size',writer,ring.value + 1);
      actual.pending = { status:pending.status,code:pending.json?.code,state:await state() };
      const denied = await put(overlay,scoped,'dark');
      actual.refused = {status:denied.status,code:denied.json?.code,overlay:await get(overlay)};
      const container = process.env.QA_ENGINE_CONTAINER;
      execFileSync('docker',['restart','--time','15',container],{timeout:30000});
      const deadline = Date.now() + 60000;
      for (;;) {
        const ready = await fetch(base+'/ready',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok,()=>false);
        if (ready) break;
        if (Date.now() >= deadline) throw new Error('Engine did not become ready after the managed restart');
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      actual.reopened = {state:await state(),overlay:await get(overlay),ring:await get('/v1/settings/errors.ring_size')};
      const retry = await put(overlay,scoped,'dark');
      actual.retry = {status:retry.status,readback:await awaitOverlay('dark')};
      const cliStarted = Date.now();
      const cli = execFileSync(process.env.QA_CLI,['settings','get','ui.theme','--json'],{
        timeout:20000,encoding:'utf8',env:{...process.env,HOME:runtime,SUBKIT_ENGINE_URL:base,
          SUBKIT_API_KEY:scoped,NO_UPDATE_CHECK:'1',NO_COLOR:'1'},
      });
      const cliResult = JSON.parse(cli);
      const records = execFileSync('docker',['logs',container],{encoding:'utf8',maxBuffer:16*1024*1024})
        .split('\n').flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
      const cliEvents = records.filter(row=>row.module==='http' && row.action==='request.completed' &&
        row.path===themePath && row.method==='GET' && row.status===200 &&
        Date.parse(row.ts)>=cliStarted && row.trace_id?.startsWith('cli-'));
      assert.equal(cliEvents.length,1,'One CLI read must appear in the Engine trace');
      requests.push({method:'GET',path:themePath,status:200,traceId:cliEvents[0].trace_id,execution:runId});
      actual.cli = {value:cliResult.value,source:cliResult.source};
      writeFileSync(evidence+'/cli-overlay.json', JSON.stringify(actual.cli,null,2)+'\n');
      return baseline.status === 200 && actual.baseline.final.value === 'light' && actual.pending.status === 409 && actual.pending.code === 'restart_required' &&
        actual.pending.state.pending_restart_fields.includes('errors.ring_size') &&
        actual.refused.status === 409 && actual.refused.code === 'operator_change_pending' && actual.refused.overlay.value === 'light' &&
        actual.reopened.state.boot_id !== actual.bootBefore.boot_id && actual.reopened.state.saved_revision === actual.reopened.state.active_revision &&
        actual.reopened.state.saved_revision === actual.pending.state.saved_revision && actual.reopened.overlay.value === 'light' &&
        actual.reopened.ring.value === ring.value + 1 && actual.retry.status === 200 && actual.retry.readback.final.value === 'dark' &&
        actual.cli.value === 'dark';
    });
} catch (error) {
  process.exitCode = 1;
  console.error('Settings fixture stopped:', error.name, String(error.message).split('\n')[0].replace(/wf_live_[A-Za-z0-9_-]+/g, '[redacted]'));
} finally {
  let logProof = false;
  try {
    const privateLog = runtime + '/engine.private.log';
    writeFileSync(privateLog, execFileSync('docker', ['logs', process.env.QA_ENGINE_CONTAINER], { maxBuffer: 16 * 1024 * 1024 }));
    const groups = new Map();
    for (const event of requests) {
      const key = JSON.stringify(event);
      groups.set(key, { ...event, count: (groups.get(key)?.count ?? 0) + 1 });
    }
    assert.ok(groups.size > 0);
    writeEngineRequestProof(evidence, startedAt, [...groups.values()], privateLog);
    logProof = true;
  } catch (error) {
    console.error('Engine request proof unavailable:', error.message);
    process.exitCode = 1;
  }
  writeFileSync(evidence + '/result.json', JSON.stringify({
    runId, startedAt: new Date(startedAt).toISOString(), finishedAt: new Date().toISOString(),
    logProof, cases: cases.map(row => logProof ? row : { ...row, status: 'blocked' }),
  }, null, 2) + '\n');
  if (cases.length !== 2 || cases.some(row => row.status !== 'passed')) process.exitCode = 1;
}
