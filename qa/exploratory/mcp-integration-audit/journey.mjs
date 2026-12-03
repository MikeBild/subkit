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

  const audit='apps/engine/src/conversations/tools/engine-api/audit.ts';
  const auditPath='/v1/audit-log';
  const create=async(label,by)=>ok(subscriptions,{...by,method:'POST',body:{
    active:false,event_pattern:'qa.audit.'+label,target_url:'https://events.example.invalid/audit-'+label,secret:randomUUID(),
  }},201);
  const a=await create('one',{key:admin}), b=await create('two',observer);
  const edited=await http(subscriptions+'/'+a.id,{...observer,method:'PATCH',body:{event_pattern:'qa.audit.one-edited'}});
  if (edited.status!==200) throw new Error('Synthetic subscription update did not complete');
  const deleted=await ok(subscriptions+'/'+b.id,{key:admin,method:'DELETE'});
  if (!deleted.deleted) throw new Error('Synthetic subscription deletion did not complete');
  const baseFilter={resource_type:'subscription'};
  const view=({id,action,actor_id,resource_type,resource_id,trace_id,ts,result})=>({id,action,actor_id,resource_type,resource_id,trace_id,ts,result});
  const byId=rows=>rows.map(view).sort((x,y)=>x.id.localeCompare(y.id));
  const fromMcp=async args=>(await read('list_audit',{...baseFilter,...args})).entries;
  const fromHttp=async args=>(await ok(auditPath+'?'+new URLSearchParams({...baseFilter,...args}),observer)).items;
  const ledger=await fromHttp({});
  const edit=ledger.find(x=>x.resource_id===a.id&&x.action==='subscription.updated');
  if (!edit || !ledger.some(x=>x.resource_id===b.id&&x.action==='subscription.deleted'))
    throw new Error('Independent HTTP ledger did not capture maintenance fixture events');
  const paired=async args=>({mcp:byId(await fromMcp(args)),http:byId(await fromHttp(args))});
  await goal('mcp-integration-audit-isolates-subscription-resource',
    audit+':71-91; apps/engine/src/http/routes/audit-log.ts:156-168',
    'Selecting one subscription resource returns its creation and edit but excludes the other subscription.',async row=>{
    row.actual=await paired({resource_id:a.id});
    assert.deepEqual(row.actual.mcp,row.actual.http);
    assert.deepEqual(row.actual.mcp.map(x=>x.action).sort(),['subscription.created','subscription.updated']);
    assert.ok(row.actual.mcp.every(x=>x.resource_id===a.id));
  });
  await goal('mcp-integration-audit-compares-editors-by-actor',
    audit+':71-99',
    'Filtering the integration ledger by actor selects only that actor’s changes, independently of subscription ID.',async row=>{
    const first=await paired({actor_id:boot.user_id}), second=await paired({actor_id:other.id});
    row.actual={first,second};
    assert.deepEqual(first.mcp,first.http);
    assert.deepEqual(second.mcp,second.http);
    assert.deepEqual(first.mcp.map(x=>x.action).sort(),['subscription.created','subscription.deleted']);
    assert.deepEqual(second.mcp.map(x=>x.action).sort(),['subscription.created','subscription.updated']);
    assert.ok(first.mcp.every(x=>x.actor_id===boot.user_id));
    assert.ok(second.mcp.every(x=>x.actor_id===other.id));
  });
  await goal('mcp-integration-audit-selects-multiple-actions',
    audit+':71-95',
    'A comma-separated audit action filter returns the edit and deletion, excluding both creation events.',async row=>{
    const args={action:'subscription.updated,subscription.deleted'};
    const mcp=byId(await fromMcp(args));
    const expected=byId(ledger.filter(x=>['subscription.updated','subscription.deleted'].includes(x.action)));
    row.actual={mcp,expected};
    assert.deepEqual(mcp.map(x=>x.action).sort(),['subscription.deleted','subscription.updated']);
    assert.deepEqual(mcp,expected);
  });
  await goal('mcp-integration-audit-finds-http-edit-by-trace',
    audit+':72-73,104-111',
    'The recorded trace of a subscription edit selects that exact event in MCP, with independent HTTP agreement.',async row=>{
    const traceId=edited.response.headers.get('x-trace-id');
    const match=await paired({trace_id:traceId});
    row.actual={httpTrace:traceId,match};
    assert.ok(traceId);
    assert.equal(edit.trace_id,traceId);
    assert.deepEqual(match.mcp,[view(edit)]);
    assert.deepEqual(match.http,match.mcp);
  });
  await goal('mcp-integration-audit-excludes-entry-at-time-upper-bound',
    audit+':71-73,108-111',
    'A UTC audit upper bound excludes the event exactly at that timestamp, and includes it when the bound advances.',async row=>{
    const from={resource_id:a.id};
    const exclusive=await paired({...from,ts_to:edit.ts});
    const later=await paired({...from,ts_to:new Date(new Date(edit.ts).getTime()+1000).toISOString()});
    row.actual={exclusive,later,editId:edit.id};
    assert.deepEqual(exclusive.mcp,exclusive.http);
    assert.deepEqual(later.mcp,later.http);
    assert.ok(!exclusive.mcp.some(x=>x.id===edit.id));
    assert.ok(later.mcp.some(x=>x.id===edit.id));
    assert.ok(exclusive.mcp.some(x=>x.action==='subscription.created'));
  });
  await goal('mcp-integration-audit-reopens-exact-subscription-event',
    audit+':120-132; apps/engine/src/http/routes/audit-log.ts:170-180',
    'MCP can reopen an event by its exact audit ID, retaining the resource and action without substituting another event.',async row=>{
    const created=ledger.find(x=>x.resource_id===a.id&&x.action==='subscription.created');
    const mcp=[], http=[];
    for(const id of [created.id,edit.id]){
      mcp.push(view((await read('get_audit_entry',{id})).entry));
      http.push(view(await ok(auditPath+'/'+id,observer)));
    }
    row.actual={mcp,http};
    assert.notEqual(created.id,edit.id);
    assert.deepEqual(mcp,[view(created),view(edit)]);
    assert.deepEqual(http,mcp);
  });
} catch (error) {
  report.setup_error = String(error.message).slice(0, 800);
} finally {
  report.finished = now();
  report.verdict_before_log_check = report.attempts.some(row => row.status === 'failed') ? 'failed' :
    report.attempts.length === 6 && report.attempts.every(row => row.status === 'passed') ? 'passed' : 'inconclusive';
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
}
