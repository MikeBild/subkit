import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/workflows';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP workflow checks',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session = { session: true };
  const owner = await ok(prefix+'/v1/identity/whoami', session);
  const authorKey = (await ok(prefix+'/v1/identity/api-keys', {
    ...session, method:'POST', body:{owner_kind:'user',owner_id:owner.id,name:'Workflow fixture author'},
  },201)).plaintext_key;
  const independent = await identity('reader');
  assert.notEqual(owner.id, independent.id);
  const reader = {key: independent.key};
  const author = {key: authorKey};
  const path='/v1/identity/me/notification-pause';
  const setup='/v1/identity/me/setup';
  const contract='packages/cli-core/src/engine-api/openapi.json:58475-58622; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:64-71';
  const inactive={paused:false,mode:null,paused_at:null,until:null};
  const read=key=>ok(path,{key});
  const put=(key,body)=>api(path,{method:'PUT',key,body});
  const resume=key=>ok(path,{method:'DELETE',key});
  const status=r=>({http:r.status,code:r.result?.code??null});
  async function readKey(ownerId,label) {
    return (await ok(prefix+'/v1/identity/api-keys',{session:true,method:'POST',body:{
      owner_kind:'user',owner_id:ownerId,name:label,
    }},201)).plaintext_key;
  }
  const otherKey=await readKey(independent.id,'Separate readback credential');
  const timed={mode:'for',minutes:60};
  const indefinitely={mode:'until_resumed'};

  await goal('personal-pause-replaces-timed-pause-with-indefinite',contract,
    'Replacing a timed pause with an indefinite pause removes the old deadline across independent clients.',async row=>{
      const first=await put(authorKey,timed);
      const prior=await ok(prefix+path,{session:true});
      const replaced=await put(authorKey,indefinitely);
      const saved=await ok(prefix+path,{session:true});
      row.actual={first:status(first),prior,replaced:status(replaced),saved};
      assert.equal(first.status,200);
      assert.equal(prior.paused,true);
      assert.equal(prior.mode,'until');
      assert.equal(Date.parse(prior.until)-Date.parse(prior.paused_at),3600000);
      assert.equal(replaced.status,200);
      assert.equal(saved.paused,true);
      assert.equal(saved.mode,'until_resumed');
      assert.equal(saved.until,null);
    });
  await goal('personal-pause-over-thirty-days-preserves-current-pause',contract,
    'A pause within thirty days is saved. A later request beyond thirty days returns pause_too_long and leaves it unchanged.',async row=>{
      const positive=await put(independent.key,{mode:'until',until:new Date(Date.now()+29*86400000).toISOString()});
      const before=await read(otherKey);
      const rejected=await put(independent.key,{mode:'until',until:new Date(Date.now()+31*86400000).toISOString()});
      const after=await read(otherKey);
      row.actual={positive:status(positive),rejected:status(rejected),before,after};
      assert.equal(positive.status,200);
      assert.equal(before.paused,true);
      assert.deepEqual(status(rejected),{http:422,code:'pause_too_long'});
      assert.deepEqual(after,before);
    });
  await goal('personal-pause-rejects-past-deadline-without-clearing-pause',contract,
    'An end time in the past returns pause_in_past, preserving the prior active pause.',async row=>{
      const positive=await put(independent.key,indefinitely);
      const before=await read(otherKey);
      const rejected=await put(independent.key,{mode:'until',until:'2000-01-01T00:00:00Z'});
      const after=await read(otherKey);
      row.actual={positive:status(positive),rejected:status(rejected),before,after};
      assert.equal(positive.status,200);
      assert.equal(before.mode,'until_resumed');
      assert.deepEqual(status(rejected),{http:422,code:'pause_in_past'});
      assert.deepEqual(after,before);
    });
  await goal('personal-pause-does-not-change-teammate-state',contract,
    'Two personal pauses are independent. Resuming the first leaves the second account paused.',async row=>{
      const untouched=await identity('fresh-notification-peer');
      const untouchedReader=await readKey(untouched.id,'Fresh peer reader');
      const own=await read(otherKey),before=await read(untouchedReader);
      const positive=await put(untouched.key,timed);
      const peer=await read(untouchedReader);
      const resumed=await resume(independent.key);
      const ownAfter=await read(otherKey),peerAfter=await read(untouchedReader);
      row.actual={own,before,positive:status(positive),peer,resumed,ownAfter,peerAfter};
      assert.equal(own.paused,true);
      assert.deepEqual(before,inactive);
      assert.equal(positive.status,200);
      assert.equal(peer.paused,true);
      assert.deepEqual(ownAfter,inactive);
      assert.deepEqual(peerAfter,peer);
    });
  await goal('personal-pause-deadline-expires-without-explicit-resume',contract,
    'A timed pause is active before its deadline and ends on its own after the deadline.',async row=>{
      const deadline=Date.now()+4000;
      const started=await put(independent.key,{mode:'until',until:new Date(deadline).toISOString()});
      const before=await read(otherKey);
      await new Promise(done=>setTimeout(done,Math.max(0,deadline+750-Date.now())));
      const after=await read(otherKey);
      row.actual={started:status(started),before,after};
      assert.equal(started.status,200);
      assert.equal(before.paused,true);
      assert.equal(Date.parse(before.until),deadline);
      assert.deepEqual(after,inactive);
    });
  await goal('personal-notification-omitted-working-days-use-weekday-default',
    'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md:80-88; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:161-169',
    'Saving working hours without days uses Monday through Friday rather than retaining the old custom days.',async row=>{
      const hours={mode:'working_hours',from:'09:05',to:'17:20'};
      const putSetup=body=>api(setup,{key:independent.key,method:'PUT',body:{notifications:body}});
      const custom=await putSetup({...hours,days:[2,6]});
      const before=(await ok(setup,{key:otherKey})).notifications;
      const reset=await putSetup(hours);
      const after=(await ok(setup,{key:otherKey})).notifications;
      row.actual={custom:status(custom),before,reset:status(reset),after};
      assert.equal(custom.status,200);
      assert.deepEqual(before,{...hours,days:[2,6]});
      assert.equal(reset.status,200);
      assert.deepEqual(after,{...hours,days:[1,2,3,4,5]});
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
