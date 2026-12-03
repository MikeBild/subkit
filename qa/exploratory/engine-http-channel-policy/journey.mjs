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
  const byId=async id=>(await channels()).find(x=>x.id===id);
  const remove=id=>api(route+'/channels/'+id,{...operator,method:'DELETE'});
  const patchChannel=(id,body)=>ok(route+'/channels/'+id,{...operator,method:'PATCH',body});
  await goal('engine-http-channel-protects-destination-with-rule',channelsDoc+':164-190',
    'A referenced destination cannot be removed; once its rule is removed the destination can be deleted.',async row=>{
    const dest=await createChannel('protected-channel');
    const rule=await createRule('retain assigned destination',dest);
    const rejected=await remove(dest.id);
    row.actual={status:rejected.status,code:rejected.result?.code,message:rejected.result?.message,count:rejected.result?.details?.rule_count,channel:await byId(dest.id),rule:await get(rule.id)};
    assert.equal(rejected.status,409); assert.equal(row.actual.code,'conflict'); assert.equal(row.actual.message,'channel_in_use'); assert.equal(row.actual.count,1);
    assert.deepEqual(row.actual.channel,dest); assert.deepEqual(row.actual.rule,rule);
    await ok(route+'/rules/'+rule.id,{...operator,method:'DELETE'});
    assert.equal((await remove(dest.id)).status,200);
    assert.equal(await byId(dest.id),undefined);
  });
  await goal('engine-http-channel-rejects-fractional-rate',channelsDoc+':38-47',
    'A fractional per-minute limit is rejected, does not create a destination, and an integer correction succeeds.',async row=>{
    const channel_id='fractional-rate';
    const reply=await api(route+'/channels',{...operator,method:'POST',body:{platform:'slack',workspace_id:workspace,channel_id,rate_limit_per_minute:1.5}});
    row.actual={status:reply.status,code:reply.result?.code,field:reply.result?.details?.fieldErrors?.rate_limit_per_minute?.[0],exists:(await channels()).some(x=>x.channel_id===channel_id)};
    assert.equal(row.actual.status,400); assert.equal(row.actual.code,'bad_request'); assert.match(row.actual.field,/int|integer/i); assert.equal(row.actual.exists,false);
    const saved=await createChannel(channel_id,{rate_limit_per_minute:2});
    assert.equal((await byId(saved.id)).rate_limit_per_minute,2);
  });
  await goal('engine-http-channel-replaces-rate-ceiling',channelsDoc+':49-55,136-161',
    'A channel rate edit takes effect on the same destination while another channel retains its own distinct limit.',async row=>{
    const dest=await createChannel('changing-rate',{rate_limit_per_minute:22});
    const unaffected=await createChannel('steady-rate',{rate_limit_per_minute:27});
    const response=await patchChannel(dest.id,{rate_limit_per_minute:8});
    row.actual={before:dest,response,persisted:await byId(dest.id),control:await byId(unaffected.id)};
    assert.deepEqual(row.actual.persisted,response);
    assert.deepEqual(stable(response),{...stable(dest),rate_limit_per_minute:8});
    assert.deepEqual(row.actual.control,unaffected);
  });
  await goal('engine-http-channel-retains-explicit-default-severity',channelsDoc+':38-47,70-84,124-132',
    'A new channel retains its explicit default severity instead of replacing it with the omitted-value default.',async row=>{
    const critical=await createChannel('critical-default',{default_severity:'critical'});
    const control=await createChannel('usual-default');
    row.actual={explicit:await byId(critical.id),control:await byId(control.id)};
    assert.deepEqual(row.actual.explicit,critical); assert.equal(row.actual.explicit.default_severity,'critical');
    assert.deepEqual(row.actual.control,control); assert.notEqual(row.actual.control.default_severity,'critical');
  });
  await goal('engine-http-channel-same-name-separate-workspaces',channelsDoc+':38-47,70-84,92-107',
    'Two workspaces can register the same channel identifier and retrieve both distinct destination records.',async row=>{
    const one=await createChannel('same-channel-name',{workspace_id:'fictional-east'});
    const two=await createChannel('same-channel-name',{workspace_id:'fictional-west'});
    const list=(await channels()).filter(x=>x.channel_id==='same-channel-name');
    row.actual={matches:list};
    assert.notEqual(one.id,two.id);
    assert.deepEqual(list.sort((a,b)=>a.workspace_id.localeCompare(b.workspace_id)),[one,two]);
  });
  await goal('engine-http-rule-sets-source-selector-on-existing-rule',docs+':39-58,173-196',
    'An existing unrestricted rule can be limited to two sources without replacing its routing or changing an unrestricted sibling.',async row=>{
    const dest=await createChannel('source-selection');
    const before=await createRule('narrow sources after setup',dest);
    const sibling=await createRule('listen to all sources',dest);
    const sources=['api','cli'];
    const response=await patch(before.id,{request_source_filter:sources});
    row.actual={before,response,persisted:await get(before.id),sibling:await get(sibling.id)};
    assert.equal(before.request_source_filter,null);
    assert.deepEqual(response,row.actual.persisted);
    assert.deepEqual(stable(row.actual.persisted),{...stable(before),request_source_filter:sources});
    assert.deepEqual(row.actual.sibling,sibling);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
