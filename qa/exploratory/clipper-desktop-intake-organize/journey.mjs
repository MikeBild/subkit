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
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  const filter=async params=>(await ok(route+'?'+new URLSearchParams(params),reader)).items.map(item=>item.id).sort();
  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  await goal('clipper-http-category-move-updates-both-filtered-lists',
    'web-clipper.en.md:118-120,149-154; apps/engine/src/api/operations/intake.ts:59-69,539-576',
    'Changing a clip category updates both lists while preserving the original clip snapshot.',async row=>{
      const old='qa-research',next='qa-review';
      const create=(slug,category)=>post({...baseBody('Synthetic '+slug,'Excerpt '+slug),category,source_url:'https://fixture.example.test/'+slug});
      const [target,peer,other]=[await create('target',old),await create('peer',old),await create('other',next)];
      if(![target,peer,other].every(reply=>reply.status===201)) throw new Error('Clip fixture creation failed');
      const id=target.result.id;
      const before=await reopen(id);
      const lists=()=>Promise.all([old,next].map(category=>filter({category})));
      const beforeLists=await lists();
      const changed=await patch(id,{expected_version:before.version,category:next});
      const after=await reopen(id);
      const afterLists=await lists();
      row.actual={before,after,beforeLists,afterLists,changed:status(changed)};
      assert.equal(changed.status,200);
      assert.deepEqual(beforeLists,[[id,peer.result.id].sort(),[other.result.id]]);
      assert.deepEqual(afterLists,[[peer.result.id],[id,other.result.id].sort()]);
      assert.equal(after.category,next);
      assert.deepEqual(after.original_snapshot,before.original_snapshot);
    });

  await goal('desktop-http-discard-restore-quick-note-keeps-content',
    'subkit-desktop.en.md:129-133; apps/engine/src/api/operations/intake.ts:59-69,539-588; apps/engine/src/api/operations/intake-representation.ts:149-165',
    'Discard and restore change a quick note’s state membership while preserving its original content.',async row=>{
      const body=baseBody('Rückfrage · 東京','Synthetischer Entwurf für Dienstag');
      const initial=await post(body);
      if(initial.status!==201) throw new Error('Quick note fixture creation failed');
      const id=initial.result.id;
      const before=await reopen(id);
      const lists=()=>Promise.all(['collected','discarded'].map(state=>filter({state,origin:'note'})));
      const beforeLists=await lists();
      const discard=await patch(id,{expected_version:before.version,state:'discarded'});
      const hidden=await reopen(id);
      const hiddenLists=await lists();
      const restore=await patch(id,{expected_version:hidden.version,state:'collected'});
      const after=await reopen(id);
      const afterLists=await lists();
      row.actual={before,hidden,after,beforeLists,hiddenLists,afterLists,discard:status(discard),restore:status(restore)};
      assert.deepEqual([discard.status,restore.status],[200,200]);
      assert.deepEqual(beforeLists,[[id],[]]);
      assert.deepEqual(hiddenLists,[[],[id]]);
      assert.deepEqual(afterLists,beforeLists);
      assert.equal(after.title,body.title);
      assert.equal(after.body,body.body);
      assert.deepEqual(after.original_snapshot,before.original_snapshot);
      assert.equal(after.version,before.version+2);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
