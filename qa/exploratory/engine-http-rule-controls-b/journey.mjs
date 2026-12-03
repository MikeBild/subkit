import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'signed Engine HTTP and independent operator readback', http: [], attempts: [] };
const route = '/v1/notifications';
let cookie, prefix, csrf;
async function api(path, options = {}) {
  const { method = 'GET', body, key, session, headers, binary } = options;
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
}
async function identity(label) {
  const session = true;
  const user = await ok(prefix+'/v1/identity/users',{session,method:'POST',body:{
    email:label+'@example.test',display_name:label,role:'member',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
  return { id:user.id, key:(await ok(prefix+'/v1/identity/api-keys',{session,method:'POST',body:{
    owner_kind:'user',owner_id:user.id,name:label+' fixture key',
  }},201)).plaintext_key };
}
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP rule controls',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const docs='apps/engine/src/api/operations/notification-rules.ts';
  const channelsDoc='apps/engine/src/api/operations/notification-channels.ts';
  const workspace='synthetic-notification-controls';
  const operator={key:first.key};
  const channels=async()=> (await ok(route+'/channels',reader)).items;
  const rules=async()=> (await ok(route+'/rules',reader)).items;
  const createChannel=(channel_id,extra={})=>ok(route+'/channels',{...operator,method:'POST',body:{platform:'slack',workspace_id:workspace,channel_id,...extra}},201);
  const createRule=(name,dest,extra={})=>ok(route+'/rules',{...operator,method:'POST',body:{
    name,event_pattern:'execution.failed',target_workspace_id:dest.workspace_id,target_channel_id:dest.channel_id,...extra,
  }},201);
  const patch=(id,body,who=operator)=>ok(route+'/rules/'+id,{...who,method:'PATCH',body});
  const get=async(id)=>(await rules()).find(r=>r.id===id);
  const stable=({updated_at,...record})=>record;
  const firstDest=await createChannel('first-destination');
  const nextDest=await createChannel('next-destination',{workspace_id:'another-synthetic-workspace'});
  await goal('engine-http-notification-rule-create-inactive-keeps-destination',docs+':30-42,151-170',
    'An explicitly inactive rule is persisted as inactive at the requested destination while a separately active control stays active.',async row=>{
    const saved=await createRule('preparation-only',firstDest,{active:false});
    const active=await createRule('already-active',firstDest,{active:true});
    row.actual={saved,readback:await get(saved.id),active:await get(active.id)};
    assert.deepEqual(row.actual.readback,saved);assert.equal(saved.active,false);
    assert.equal(saved.target_channel_id,firstDest.channel_id);assert.equal(row.actual.active.active,true);
    assert.notEqual(saved.id,active.id);
  });
  await goal('engine-http-notification-rule-retargets-existing-pair',docs+':43-53,173-196',
    'Replacing a target workspace and channel updates that rule in place and does not change its matching fields.',async row=>{
    const before=await createRule('relocated rule',firstDest,{workflow_pattern:'billing-*',severity:'warn'});
    const target={target_workspace_id:nextDest.workspace_id,target_channel_id:nextDest.channel_id};
    const response=await patch(before.id,target), readback=await get(before.id);
    row.actual={before,response,readback};
    assert.notEqual(before.target_workspace_id,target.target_workspace_id);assert.notEqual(before.target_channel_id,target.target_channel_id);
    assert.deepEqual(response,readback);assert.deepEqual(stable(readback),{...stable(before),...target});
  });
  await goal('engine-http-notification-rule-narrows-workflow-pattern-after-create',docs+':34-52,173-196',
    'Setting the workflow match independently changes the stored workflow pattern without replacing the event match.',async row=>{
    const before=await createRule('narrow workflow matches',firstDest,{event_pattern:'execution.*'});
    const response=await patch(before.id,{workflow_pattern:'month-close-*'}), readback=await get(before.id);
    row.actual={before,response,readback};
    assert.equal(before.workflow_pattern,'*');assert.deepEqual(response,readback);
    assert.deepEqual(stable(readback),{...stable(before),workflow_pattern:'month-close-*'});
  });
  await goal('engine-http-notification-rule-clears-source-filter-to-null',docs+':34-52,173-196',
    'Patching the source selector to null removes the saved source restriction and retains event, workflow and target settings.',async row=>{
    const sources=['cli','cockpit'];
    const before=await createRule('clear explicit source',firstDest,{request_source_filter:sources,workflow_pattern:'monthly-*'});
    const persistedBefore=await get(before.id);
    const response=await patch(before.id,{request_source_filter:null}), readback=await get(before.id);
    row.actual={before:persistedBefore,response,readback};
    assert.deepEqual(persistedBefore.request_source_filter,sources);assert.deepEqual(response,readback);
    assert.deepEqual(stable(readback),{...stable(before),request_source_filter:null});
  });
  await goal('engine-http-notification-rule-concurrent-disjoint-edits-compose',docs+':43-52,173-196',
    'Concurrent partial edits to severity and event pattern are both preserved in the same rule.',async row=>{
    const before=await createRule('concurrent edit',firstDest,{severity:'info'});
    const responses=await Promise.all([patch(before.id,{event_pattern:'execution.completed'}),patch(before.id,{severity:'critical'},reader)]);
    const readback=await get(before.id);
    row.actual={before,responses,readback};
    assert.equal(responses[0].event_pattern,'execution.completed');assert.equal(responses[1].severity,'critical');
    assert.deepEqual(stable(readback),{...stable(before),event_pattern:'execution.completed',severity:'critical'});
  });
  await goal('engine-http-notification-channel-create-inactive-follows-explicit-state',channelsDoc+':30-47,116-132',
    'An explicit initial inactive state is retained on readback and does not affect a separate previously active channel.',async row=>{
    const created=await createChannel('inactive-new-channel',{active:false,rate_limit_per_minute:12});
    const list=await channels();
    row.actual={created,readback:list.find(x=>x.id===created.id),control:list.find(x=>x.id===firstDest.id)};
    assert.deepEqual(row.actual.readback,created);assert.equal(created.active,false);assert.equal(created.rate_limit_per_minute,12);
    assert.deepEqual(row.actual.control,firstDest);assert.equal(firstDest.active,true);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
