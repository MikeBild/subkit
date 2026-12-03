import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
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
  report.http.push({ at: now(), path: new URL(path,base).pathname, query: new URL(path,base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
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
  },body:{device_id:randomUUID(),device_label:'Synthetic setup preferences',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const signedInOwner=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Setup preferences write key',
  }},201)).plaintext_key;
  const route='/v1/identity/me/setup';
  const put=body=>ok(route,{method:'PUT',key:owner,body});
  const read=()=>ok(prefix+route,session);
  const subscriptions = '/v1/subscriptions';
  const create = async () => {
    const result = await ok(subscriptions, {method:'POST',key:owner,body:{
      event_pattern:'qa.fixture.initial',target_url:'https://initial.example.invalid/events',
      secret:randomUUID(),active:false,
    }},201);
    return result.id;
  };
  const detail = id => ok(prefix+subscriptions+'/'+id,session);
  const inventory = () => ok(prefix+subscriptions,session);
  const select = row => ({active:row.active,event_pattern:row.event_pattern,target_url:row.target_url});
  await goal('http-prepare-inactive-subscription-before-enabling',
    'apps/engine/src/api/operations/subscriptions.ts:37-45,133-160',
    'An explicitly inactive subscription is stored with the supplied event selector and destination.',async row=>{
    const id=await create();
    const result=await detail(id);
    row.actual=select(result);
    assert.deepEqual(row.actual,{active:false,event_pattern:'qa.fixture.initial',target_url:'https://initial.example.invalid/events'});
  });
  await goal('http-remove-retired-subscription-from-inventory',
    'apps/engine/src/api/operations/subscriptions.ts:110-127,204-224',
    'Deleting a retired subscription removes its detail and list entry while retaining an independent control entry.',async row=>{
    const id=await create();
    const control=await create();
    assert.equal((await detail(id)).id,id);
    const deleted=await ok(subscriptions+'/'+id,{method:'DELETE',key:owner});
    const absent=await api(prefix+subscriptions+'/'+id,session);
    const list=await inventory();
    row.actual={deleted:deleted.deleted,detailStatus:absent.status,detailCode:absent.result?.code,
      listed:list.items.some(item=>item.id===id),controlListed:list.items.some(item=>item.id===control)};
    assert.deepEqual(row.actual,{deleted:true,detailStatus:404,detailCode:'not_found',listed:false,controlListed:true});
  });
  await goal('http-preserve-disjoint-concurrent-subscription-edits',
    'apps/engine/src/api/operations/subscriptions.ts:47-55,176-195',
    'Concurrent partial updates to a subscription destination and event selector retain both values.',async row=>{
    const id=await create();
    const before=select(await detail(id));
    const event_pattern='qa.fixture.revised';
    const target_url='https://revised.example.invalid/events';
    const patch=body=>api(subscriptions+'/'+id,{method:'PATCH',key:owner,body});
    const responses=await Promise.all([patch({event_pattern}),patch({target_url})]);
    row.actual={before,statuses:responses.map(reply=>reply.status),after:select(await detail(id))};
    assert.notEqual(before.event_pattern,event_pattern);
    assert.notEqual(before.target_url,target_url);
    assert.deepEqual(row.actual.statuses,[200,200]);
    assert.deepEqual(row.actual.after,{...before,event_pattern,target_url});
  });
  await goal('http-operating-figures-explicit-offset-window',
    'apps/engine/src/api/operations/stats-operating-figures.ts:18-27,98-109',
    'Explicit ISO 8601 reporting windows with equivalent UTC and non-hour offset timestamps resolve to the same instants.',async row=>{
    const stats='/v1/stats/operating-figures';
    const query=(from,to)=>stats+'?'+new URLSearchParams({from,to});
    const utc=query('2026-03-02T00:00:00Z','2026-03-03T00:00:00Z');
    const offset=query('2026-03-02T05:45:00+05:45','2026-03-03T05:45:00+05:45');
    const a=await ok(utc,{key:owner});
    const b=await ok(prefix+offset,session);
    row.actual={utc:a.window,offset:b.window};
    const instants=window=>[new Date(window.from).toISOString(),new Date(window.to).toISOString()];
    assert.deepEqual(instants(a.window),['2026-03-02T00:00:00.000Z','2026-03-03T00:00:00.000Z']);
    assert.deepEqual(instants(b.window),instants(a.window));
  });
  await goal('http-personal-setup-note-learning-toggle-readback',
    'apps/engine/src/api/operations/identity-setup.ts:149-154',
    'The personal note learning setting can be disabled and re-enabled, with each value independently readable.',async row=>{
    await put({save_new_notes:true});
    const before=(await read()).save_new_notes;
    await put({save_new_notes:false});
    const disabled=(await read()).save_new_notes;
    await put({save_new_notes:true});
    row.actual={before,disabled,enabled:(await read()).save_new_notes};
    assert.deepEqual(row.actual,{before:true,disabled:false,enabled:true});
  });
  await goal('http-personal-setup-timezone-and-delivery-change-together',
    'apps/engine/src/api/operations/identity-setup.ts:67,137-140',
    'One personal setup update persists both a non-hour time zone and the daily digest clock time.',async row=>{
    const get=async()=>{
      const result=await read();
      return {timezone:result.timezone,notifications:result.notifications};
    };
    const before={timezone:'UTC',notifications:{mode:'immediately'}};
    const after={timezone:'Asia/Kathmandu',notifications:{mode:'daily_digest',at:'07:35'}};
    await put(before);
    const observedBefore=await get();
    await put(after);
    row.actual={before:observedBefore,after:await get()};
    assert.deepEqual(row.actual,{before,after});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
