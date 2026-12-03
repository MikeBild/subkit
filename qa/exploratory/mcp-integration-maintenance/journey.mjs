import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');

async function http(path, { method = 'GET', body, key, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? ''));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

const hooks = '/v1/webhooks/inbound';
const subscriptions = '/v1/subscriptions';
const schedules = '/v1/schedules';
const hookView = ({ id, slug, workflow_id, active, verifier }) => ({ id, slug, workflow_id, active, verifier });
const subView = ({ id, event_pattern, active, target_url }) => ({ id, event_pattern, active, target_url });
const scheduleView = ({ id, workflow_id, cron, timezone, paused }) => ({ id, workflow_id, cron, timezone, paused });
const ordered = rows => rows.toSorted((a, b) => a.id.localeCompare(b.id));

try {
  const boot = await ok('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'inventory-owner@example.test',
    tenant_name: 'Synthetic Integration Inventory', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const author = { key: boot.api_key };
  async function keyFor(user, name, scopes) {
    return (await ok('/v1/identity/api-keys', { ...author, method: 'POST', body: {
      owner_kind: 'user', owner_id: user, name, ...(scopes ? { scopes } : {}),
    } }, 201)).plaintext_key;
  }
  const admin = await keyFor(boot.user_id, 'MCP inventory operator', ['*', 'mcp:authoring', 'mcp:admin']);
  const other = await ok('/v1/identity/users', { ...author, method: 'POST', body: {
    email: 'independent-inventory@example.test', display_name: 'Independent inventory reader', role: 'admin', invite: {},
  } }, 201);
  await ok('/v1/identity/invites/redeem', { method: 'POST', body: { token: other.invite.plaintext_token } });
  assert.notEqual(boot.user_id, other.id);
  const observer = { key: await keyFor(other.id, 'Independent inventory readback') };
  const client = new Client(base, 'MCP inventory operator', admin, report.mcp, trace);
  await client.initialize();
  await client.refresh();
  const call = (tool, args = {}) => client.call(tool, args, { includeProtocolStatus: true });
  async function read(tool, args) {
    const payload = await call(tool, args);
    assert.equal(payload.protocol_error, false);
    return payload.data ?? payload;
  }

  const createSub = (event_pattern, active) => ok(subscriptions, { ...author, method: 'POST', body: {
    event_pattern, active, target_url: 'https://events.example.invalid/' + event_pattern,
    secret: randomUUID(),
  } }, 201);
  const activeSub = await createSub('qa.fixture.active', true);
  const pausedSub = await createSub('qa.fixture.paused', false);
  await goal('mcp-subscription-selector-refreshes-without-destination-change',
    'apps/engine/src/api/operations/subscriptions.ts:164-200; apps/engine/src/conversations/tools/engine-api/subscriptions.ts:18-28',
    'After an HTTP event-selector edit, the connected MCP session returns the new selector and the original destination.',async row=>{
    const detail=async()=>subView((await read('get_subscription',{id:pausedSub.id})).subscription);
    const before=await detail();
    await ok(subscriptions+'/'+pausedSub.id,{...author,method:'PATCH',body:{event_pattern:'qa.fixture.revised'}});
    const mcp=await detail(), independent=subView(await ok(subscriptions+'/'+pausedSub.id,observer));
    row.actual={before,mcp,independent};
    assert.deepEqual(before,subView(pausedSub));
    assert.deepEqual(mcp,{...before,event_pattern:'qa.fixture.revised'});
    assert.deepEqual(independent,mcp);
  });
  const workflow=slug=>ok('/v1/workflows',{...author,method:'POST',body:{slug,name:slug,trigger:{kind:'request'},
    steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}]}},201);
  const first=await workflow('qa-first-maintenance');
  const second=await workflow('qa-second-maintenance');
  const hookOptions=(slug,workflow_id)=>({...author,method:'POST',body:{slug,workflow_id,active:false,verifier:'standard',
    secret:'whsec_'+randomBytes(32).toString('base64')}});
  const one=await ok(hooks,hookOptions('qa-hook-original',first.id),201);
  const two=await ok(hooks,hookOptions('qa-hook-sibling',second.id),201);
  const mcpHooks=async()=>ordered((await read('list_inbound_hooks')).hooks.map(hookView));
  const httpHooks=async()=>ordered((await ok(hooks,observer)).items.map(hookView));
  await goal('mcp-inbound-slug-collision-preserves-original-binding',
    'apps/engine/src/http/routes/hooks-inbound.ts:72-85,169-179; apps/engine/src/conversations/tools/engine-api/hooks.ts:18-28',
    'Reusing an inbound slug for a different workflow returns a conflict and MCP still points to the original binding.',async row=>{
    const before=await httpHooks();
    const reply=await http(hooks,hookOptions(one.slug,second.id));
    const mcp=hookView((await read('get_inbound_hook',{id:one.id})).hook);
    const after=await httpHooks();
    row.actual={status:reply.status,code:reply.result?.code,before,after,mcp};
    assert.equal(reply.status,409);
    assert.equal(reply.result?.code,'conflict');
    assert.deepEqual(before,ordered([one,two].map(hookView)));
    assert.deepEqual(after,before);
    assert.deepEqual(mcp,hookView(one));
  });
  await goal('mcp-inbound-inventory-drops-only-deleted-binding',
    'apps/engine/src/http/routes/hooks-inbound.ts:88-103; apps/engine/src/conversations/tools/engine-api/hooks.ts:7-16',
    'Removing an inbound binding over HTTP removes only that binding from the existing MCP inventory.',async row=>{
    const before=await mcpHooks();
    const done=await ok(hooks+'/'+one.id,{...author,method:'DELETE'});
    const mcp=await mcpHooks(), independent=await httpHooks();
    row.actual={before,done,mcp,independent};
    assert.deepEqual(before,ordered([one,two].map(hookView)));
    assert.equal(done.deleted,true);
    assert.deepEqual(mcp,[hookView(two)]);
    assert.deepEqual(independent,mcp);
  });
  const schedBody=(workflow_id,input={})=>({workflow_id,cron:'0 8 1 1 *',timezone:'Asia/Kathmandu',execution_mode:'dev',input});
  const scheduleA=await ok(schedules,{...author,method:'POST',body:schedBody(first.id)},201);
  const scheduleB=await ok(schedules,{...author,method:'POST',body:schedBody(second.id)},201);
  const scoped=async id=>(await read('list_schedules',{workflow_id:id})).items;
  const persisted=async id=>(await ok(schedules+'?workflow_id='+id,observer)).schedules;
  const view=x=>({...scheduleView(x),input:x.input});
  await goal('mcp-schedule-readback-reflects-updated-input',
    'apps/engine/src/api/operations/workflow-schedules.ts:294-314; apps/engine/src/conversations/tools/engine-api/writes/schedules.ts:29-43',
    'An HTTP update replaces saved schedule input and the connected MCP session shows it without a cadence or timezone change.',async row=>{
    const before=view((await scoped(first.id))[0]);
    const input={report:'synthetic',count:2};
    await ok(schedules+'/'+scheduleA.id,{...author,method:'PUT',body:{input}});
    const mcp=view((await scoped(first.id))[0]), independent=view((await persisted(first.id))[0]);
    row.actual={before,mcp,independent};
    assert.deepEqual(before.input,{});
    assert.deepEqual(mcp,{...before,input});
    assert.deepEqual(independent,mcp);
  });
  await goal('mcp-schedule-upsert-reuses-workflow-schedule-id',
    'apps/engine/src/api/operations/workflow-schedules.ts:211-220,267-275; apps/engine/src/conversations/tools/engine-api/writes/schedules.ts:120-143',
    'Saving another schedule for the same workflow updates its existing schedule ID without adding a second MCP inventory entry.',async row=>{
    const cron='0 9 1 1 *';
    const result=await ok(schedules,{...author,method:'POST',body:{...schedBody(second.id),cron}});
    const mcp=(await scoped(second.id)).map(scheduleView), independent=(await persisted(second.id)).map(scheduleView);
    row.actual={saved:scheduleView(result),mcp,independent};
    assert.equal(result.id,scheduleB.id);
    assert.notEqual(cron,scheduleB.cron);
    assert.deepEqual(mcp,[{...scheduleView(scheduleB),cron}]);
    assert.deepEqual(independent,mcp);
  });
  await goal('mcp-schedule-deletion-keeps-sibling-in-inventory',
    'apps/engine/src/api/operations/workflow-schedules.ts:364-398; apps/engine/src/conversations/tools/engine-api/writes/schedules.ts:120-143',
    'Deleting the schedule for one workflow leaves the other workflow schedule present and unchanged in MCP.',async row=>{
    const before=(await scoped(second.id)).map(scheduleView);
    assert.deepEqual((await scoped(first.id)).map(s=>s.id),[scheduleA.id]);
    const done=await ok(schedules+'/'+scheduleA.id,{...author,method:'DELETE'});
    const remaining=(await read('list_schedules')).items.map(scheduleView);
    const removed=await persisted(first.id), independent=(await persisted(second.id)).map(scheduleView);
    row.actual={before,done,remaining,removed:removed.map(s=>s.id),independent};
    assert.equal(done.deleted,true);
    assert.equal(before.length,1);
    assert.deepEqual(remaining,before);
    assert.deepEqual(independent,before);
    assert.deepEqual(removed,[]);
  });
} catch (error) {
  report.setup_error = String(error.message).slice(0, 800);
} finally {
  report.finished = now();
  report.verdict_before_log_check = report.attempts.some(row => row.status === 'failed') ? 'failed' :
    report.attempts.length === 6 && report.attempts.every(row => row.status === 'passed') ? 'passed' : 'inconclusive';
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
}
