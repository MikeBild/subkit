import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'MCP with independent Engine HTTP readback', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');
let cookie, prefix, csrf;

async function http(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers,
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

function definition(name) {
  const goal = 'Review a synthetic inventory tally.';
  return {
    name, goal, done_when: 'Report the tally', environment: 'dev',
    plan: { title: 'Review', goal, cancelled: false, completion_step_id: null, steps: [{
      id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null,
      criterion: { kind: 'assessment', description: 'Tally reviewed', result: null },
    }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
  };
}
try {
  const local = await http('/v1/identity/local-session', { method:'POST', headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  }, body:{device_id:randomUUID(),device_label:'Synthetic prompt and resource catalog',owner:{name:'Fixture owner'}} });
  assert.equal(local.status,200);
  cookie = local.response.headers.getSetCookie()[0].split(';')[0];
  prefix = '/cockpit/i/' + local.result.installation_id + '/api';
  const session = {session:true};
  csrf = (await ok(prefix+'/v1/cockpit/bootstrap',session)).csrf_token;
  const owner = await ok(prefix+'/v1/identity/whoami',session);
  async function keyFor(id, name) {
    return (await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
      owner_kind:'user',owner_id:id,name,scopes:['*','mcp:authoring','mcp:admin'],
    }},201)).plaintext_key;
  }
  const author = {key:await keyFor(owner.id,'Fixture curator')};
  const reader = await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
    email:'knowledge-observer@example.test',display_name:'Independent knowledge reader',role:'admin',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
  assert.notEqual(owner.id,reader.id);
  const peer = {key:await keyFor(reader.id,'Independent knowledge reader')};
  const client = new Client(base,'Synthetic task operator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const independent = new Client(base,'Independent attention reader',peer.key,report.mcp,trace);
  await independent.initialize();
  await independent.refresh();
  const get=async(c=client)=>{
    const result=await c.call('get_attention',{}, {includeProtocolStatus:true});
    assert.equal(result.protocol_error,false);
    const data=result.data??result;
    assert.equal(data.schema_version,'attention.v1');
    return data;
  };
  const route='/v1/attention', intake='/v1/intake/items';
  const doc='apps/engine/src/http/routes/operator/attention.ts';
  const snoozeDoc='apps/engine/src/api/operations/attention-snooze.ts';
  const item=a=>a.items.find(x=>x.reason==='intake_collected');
  const hidden=a=>a.snoozed.filter(x=>x.reason==='intake_collected');
  const key='intake|decide|intake_collected';
  const until=ms=>new Date(Date.now()+ms).toISOString();
  const write=(op,body,principal=author)=>http(route+'/'+op,{...principal,method:'POST',body:{attention_key:key,...body}});
  const set=async u=>{const r=await write('snooze',{until:u});assert.equal(r.status,200);return r.result;};
  const clear=async()=>{const r=await write('unsnooze',{});assert.equal(r.status,200);return r.result;};
  const read=(identity=author)=>ok(route,identity);
  const fixture=async(title,category)=>ok(intake,{...author,method:'POST',body:{title,category,body:'Synthetic attention inventory text '+title,captured_at:now(),client_request_id:randomUUID()}},201);
  const rows=[];
  for(const [title,category] of [['North alpha','north'],['North beta','north'],['South alpha','south']])rows.push(await fixture(title,category));
  await goal('mcp-attention-shows-workspace-setup-action',doc+':14-21; apps/engine/src/mcp/tools/attention.ts:8-12',
    'An unconfigured synthetic workspace exposes one actionable setup item in MCP and HTTP.',async row=>{
    const select=x=>x.items.filter(y=>y.reason==='ai_access_missing').map(y=>({id:y.id,class:y.class,href:y.actions[0]?.href}));
    row.actual={mcp:select(await get()),http:select(await read(peer))};
    assert.deepEqual(row.actual.mcp,row.actual.http);
    assert.equal(row.actual.mcp.length,1);assert.equal(row.actual.mcp[0].class,'stopped');
    assert.match(row.actual.mcp[0].href,/settings/);
  });
  await goal('mcp-attention-inbox-counts-open-items-by-category','apps/engine/src/operator/attention-readers.ts:648-665,681-687,705-720',
    'The MCP inbox action reports the number of open collected records per category, corroborated by reopening each item over HTTP.',async row=>{
    const actual=item(await get());
    const persisted=await Promise.all(rows.map(x=>ok(intake+'/'+x.id,peer)));
    row.actual={count:actual?.counts?.intake,buckets:actual?.counts?.intake_by_category,persisted:persisted.map(x=>[x.category,x.state])};
    assert.deepEqual(row.actual,{count:3,buckets:[{category:'north',count:2},{category:'south',count:1}],persisted:[['north','collected'],['north','collected'],['south','collected']]});
  });
  await goal('mcp-attention-snooze-keeps-peer-inbox-unchanged',snoozeDoc+':96-104',
    'Snoozing postpones an inbox action for one caller without changing what a second MCP identity sees.',async row=>{
    const before=[Boolean(item(await get())),Boolean(item(await get(independent)))];
    const saved=await set(until(3600000));
    const mine=await get(), theirs=await get(independent), peerHttp=await read(peer);
    row.actual={before,mine:Boolean(item(mine)),snoozed:hidden(mine).map(x=>x.attention_key),theirs:Boolean(item(theirs)),peerHttp:Boolean(item(peerHttp)),saved:saved.snoozed};
    assert.deepEqual(row.actual,{before:[true,true],mine:false,snoozed:[key],theirs:true,peerHttp:true,saved:true});
  });
  await goal('mcp-attention-snooze-replaces-end-in-utc',snoozeDoc+':26-29,96-104; apps/engine/src/operator/core/attention.ts:222-239',
    'Rescheduling a snooze using a UTC offset replaces the deadline without creating a second action.',async row=>{
    const initial=await set(until(3600000));
    const timestamp=until(7200000);
    const offset=new Date(Date.parse(timestamp)+19800000).toISOString().replace('Z','+05:30');
    const updated=await set(offset);
    const m=hidden(await get()).map(x=>x.snoozed_until);
    const h=hidden(await read()).map(x=>x.snoozed_until);
    row.actual={initial:initial.until,expected:timestamp,updated:updated.until,mcp:m,http:h};
    assert.notEqual(initial.until,timestamp);assert.equal(updated.until,timestamp);
    assert.deepEqual(m,[timestamp]);assert.deepEqual(h,[timestamp]);
  });
  await goal('mcp-attention-unsnooze-restores-action',snoozeDoc+':112-136',
    'Ending a snooze restores the actionable item immediately in an already connected MCP client.',async row=>{
    await set(until(3600000));
    const before=hidden(await get()).length;
    const response=await clear();
    const m=await get(), h=await read();
    row.actual={before,ended:response.snoozed,mcp:Boolean(item(m)),http:Boolean(item(h)),hidden:hidden(m).length};
    assert.deepEqual(row.actual,{before:1,ended:false,mcp:true,http:true,hidden:0});
  });
  await goal('mcp-attention-overlong-snooze-preserves-action',snoozeDoc+':96-105',
    'An end beyond 30 days returns the documented rejection and leaves the MCP action available.',async row=>{
    await clear();
    const before=Boolean(item(await get()));
    const rejected=await write('snooze',{until:until(31*86400000)});
    const m=await get(), h=await read();
    row.actual={before,status:rejected.status,code:rejected.result?.code,mcp:Boolean(item(m)),http:Boolean(item(h)),hidden:hidden(m).length};
    assert.deepEqual(row.actual,{before:true,status:422,code:'snooze_too_long',mcp:true,http:true,hidden:0});
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
