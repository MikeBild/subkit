import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/intake/items';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP intake',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const signedInOwner=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Workspace locale synthetic write key',
  }},201)).plaintext_key;
  const reader=await identity('metadata-reader');
  const endpoint='/v1/workflows';
  const save=slug=>ok(endpoint,{method:'POST',key:owner,body:{slug,name:slug,steps:[
    {kind:'transform',id:'result',language:'javascript',expression:'return 1;'},
  ]}},201);
  const read=id=>ok(endpoint+'/'+id,{key:reader.key});
  const patch=(id,body)=>api(endpoint+'/'+id+'/metadata',{method:'PATCH',key:owner,body});
  const list=async category=>(await ok(endpoint+'?'+new URLSearchParams({category}),{key:reader.key})).items.map(x=>x.id).sort();
  await goal('http-workflow-slug-conflict-is-atomic',
    'apps/engine/src/api/operations/workflows.ts:379-401',
    'An occupied slug returns HTTP 409, leaving both workflow records intact. A free slug can then be saved.',async row=>{
    const target=await save('qa-target');
    const peer=await save('qa-occupied');
    const view=x=>({slug:x.slug,name:x.name,version:x.current_version_id});
    const before=view(await read(target.id));
    const denied=await patch(target.id,{slug:'qa-occupied',name:'Rejected name'});
    const retained=view(await read(target.id));
    const peerAfter=view(await read(peer.id));
    const accepted=await patch(target.id,{slug:'qa-available',name:'New synthetic name'});
    const final=view(await read(target.id));
    row.actual={before,denied:{http:denied.status,code:denied.result?.code},retained,peer:peerAfter,accepted:accepted.status,final};
    assert.deepEqual(row.actual.denied,{http:409,code:'conflict'});
    assert.deepEqual(retained,before);
    assert.equal(peerAfter.slug,'qa-occupied');
    assert.equal(peerAfter.name,'qa-occupied');
    assert.equal(accepted.status,200);
    assert.deepEqual(final,{slug:'qa-available',name:'New synthetic name',version:before.version});
  });
  await goal('http-notifications-immediate-removes-digest-time',
    'apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:42-46,161-169',
    'Changing daily digest to immediate replaces the schedule, removes the digest time and preserves the personal timezone.',async row=>{
    const route='/v1/identity/me/setup';
    const put=body=>api(route,{method:'PUT',key:owner,body});
    const snapshot=async()=>{
      const {notifications,timezone}=await ok(prefix+route,session);
      return {notifications,timezone};
    };
    const first=await put({notifications:{mode:'daily_digest',at:'19:45'},timezone:'Europe/Berlin'});
    const before=await snapshot();
    const next=await put({notifications:{mode:'immediately'}});
    const after=await snapshot();
    row.actual={first:first.status,next:next.status,before,after};
    assert.equal(first.status,200);
    assert.deepEqual(before,{notifications:{mode:'daily_digest',at:'19:45'},timezone:'Europe/Berlin'});
    assert.equal(next.status,200);
    assert.deepEqual(after,{notifications:{mode:'immediately'},timezone:'Europe/Berlin'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
