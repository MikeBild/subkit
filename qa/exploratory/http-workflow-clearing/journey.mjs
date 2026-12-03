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
  await goal('http-workflow-clear-category-removes-filter-match',
    'apps/engine/src/api/operations/workflows.ts:37-55,95-105,340-395; apps/engine/src/api/operations/workflow-representation.ts:34-38',
    'Clearing a workflow category returns the documented other category, removes only the target from the former category list, and preserves the active version.',async row=>{
    const target=await save('category-clear-target');
    const peer=await save('category-clear-peer');
    const category='qa-clear-group';
    for(const id of [target.id,peer.id]) assert.equal((await patch(id,{category})).status,200);
    const before=await list(category);
    const original=await read(target.id);
    const cleared=await patch(target.id,{category:null});
    const after=await list(category);
    const saved=await read(target.id);
    row.actual={before,after,status:cleared.status,category:saved.category,priorVersion:original.current_version_id,version:saved.current_version_id};
    assert.deepEqual(before,[target.id,peer.id].sort());
    assert.equal(cleared.status,200);
    assert.deepEqual(after,[peer.id]);
    assert.equal(saved.category,'other');
    assert.ok(saved.current_version_id);
    assert.equal(saved.current_version_id,original.current_version_id);
  });
  await goal('http-workflow-clear-description-preserves-category',
    'apps/engine/src/api/operations/workflows.ts:95-105,356-374; apps/engine/src/api/operations/workflow-representation.ts:34-45',
    'Explicitly clearing a workflow description returns null and preserves category, name and active version.',async row=>{
    const item=await save('description-clear');
    const seeded=await patch(item.id,{description:'Übergabe · 東京',category:'qa-notes'});
    const before=await read(item.id);
    const cleared=await patch(item.id,{description:null});
    const after=await read(item.id);
    const view=x=>({description:x.description,category:x.category,name:x.name,version:x.current_version_id});
    row.actual={seeded:seeded.status,cleared:cleared.status,before:view(before),after:view(after)};
    assert.equal(seeded.status,200);
    assert.equal(before.description,'Übergabe · 東京');
    assert.equal(before.category,'qa-notes');
    assert.equal(cleared.status,200);
    assert.deepEqual(view(after),{...view(before),description:null});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
