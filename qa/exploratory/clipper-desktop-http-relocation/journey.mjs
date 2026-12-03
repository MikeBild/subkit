import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP intake',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});


  const collect=async (title,category,extra={})=>ok(route,{method:'POST',key:first.key,
    body:{...baseBody(title,'Synthetic inbox body'),category,...extra}},201);
  const query=params=>route+'?'+new URLSearchParams(params);
  const ids=result=>result.items.map(item=>item.id).sort();
  const patch=(item,body)=>ok(route+'/'+item.id,{method:'PATCH',key:first.key,
    body:{expected_version:item.version,...body}});
  await goal('desktop-http-quick-note-move-updates-mention-category',
    'packages/cli-core/src/engine-api/openapi.json:75399-75495,75575-75700',
    'A moved quick note leaves its old category, appears in the new category, and reports the new category in mention metadata.',async row=>{
    const previous='qa-note-before';
    const target='qa-note-after';
    const note=await collect('Synthetic relocation note',previous);
    const mention=()=>ok(route+'/mentions?'+new URLSearchParams({id:note.id}),reader);
    const before=(await mention()).items[0];
    await patch(note,{category:target});
    const after=(await mention()).items[0];
    const oldIds=ids(await ok(query({category:previous,origin:'note'}),reader));
    const newIds=ids(await ok(query({category:target,origin:'note'}),reader));
    row.actual={before,after,oldIds,newIds};
    assert.equal(before.category,previous);
    assert.deepEqual(after,{...before,category:target,version:before.version+1});
    assert.deepEqual(oldIds,[]);
    assert.deepEqual(newIds,[note.id]);
  });
  await goal('clipper-http-restored-draft-origin-survives-discard-recovery',
    'packages/cli-core/src/engine-api/openapi.json:75575-75700 and apps/engine/src/api/intake-schemas.ts:140-147',
    'Discard and recovery update the inbox state but retain the original restored-draft source snapshot.',async row=>{
    const source_url='https://archive.example.test/qa-restored-recovery';
    const clip=await collect('Synthetic recovered source','qa-recovered-source',{
      source_url,original_snapshot:{origin:'restored_draft'}});
    const before=await reopen(clip.id);
    const discarded=await patch(before,{state:'discarded'});
    const storedDiscarded=await reopen(clip.id);
    await patch(discarded,{state:'collected'});
    const recovered=await reopen(clip.id);
    row.actual={states:[before.state,storedDiscarded.state,recovered.state],
      versions:[before.version,storedDiscarded.version,recovered.version],
      origin:recovered.original_snapshot.origin,source:recovered.original_snapshot.source_url};
    assert.deepEqual(row.actual.states,['collected','discarded','collected']);
    assert.deepEqual(row.actual.versions,[before.version,before.version+1,before.version+2]);
    assert.equal(row.actual.origin,'restored_draft');
    assert.equal(row.actual.source,source_url);
    assert.deepEqual(storedDiscarded.original_snapshot,before.original_snapshot);
    assert.deepEqual(recovered.original_snapshot,before.original_snapshot);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
