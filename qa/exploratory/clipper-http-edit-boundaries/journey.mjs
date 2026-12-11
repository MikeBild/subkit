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

  await goal('clipper-http-category-name-length-boundary',
    'apps/engine/src/http/reference/web-clipper.en.md:108,190',
    'A 40-character category is accepted and independently readable. A 41-character category is rejected and creates no clip.', async row=>{
      const category='a'.repeat(40);
      const body=length=>({...baseBody('Synthetic boundary '+length,'Synthetic excerpt'),category:'a'.repeat(length),source_url:'https://fixture.example.test/category-'+length});
      const accepted=await post(body(40));
      row.actual={accepted:status(accepted)};
      assert.equal(accepted.status,201);
      const saved=await reopen(accepted.result.id);
      const before=await inventory();
      const rejected=await post(body(41));
      const after=await inventory();
      Object.assign(row.actual,{category:saved.category,rejected:status(rejected),before,after});
      assert.equal(saved.category,category);
      assert.deepEqual(status(rejected),{http:400,code:'bad_request'});
      assert.deepEqual(after,before);
    });

  await goal('desktop-http-quick-note-recovers-after-stale-edit',
    'apps/engine/src/api/operations/intake.ts:539-576',
    'A second editor with an old version gets 409 and leaves the winner intact. Retrying with the refreshed version saves the intended edit.', async row=>{
      const initial=await post(baseBody('Synthetic quick note','Original note · 東京'));
      assert.equal(initial.status,201);
      const id=initial.result.id;
      const firstRead=await ok(route+'/'+id,{key:first.key});
      const secondRead=await reopen(id);
      const change=(key,version,title)=>api(route+'/'+id,{method:'PATCH',key,body:{expected_version:version,title}});
      const win=await change(first.key,firstRead.version,'Erster Entwurf');
      const stale=await change(observer.key,secondRead.version,'Zweiter Entwurf');
      const preserved=await reopen(id);
      const retried=await change(observer.key,preserved.version,'Zweiter Entwurf');
      const final=await ok(route+'/'+id,{key:first.key});
      row.actual={win:status(win),stale:status(stale),retried:status(retried),firstRead,secondRead,preserved,final};
      assert.equal(firstRead.version,secondRead.version);
      assert.equal(win.status,200);
      assert.deepEqual(status(stale),{http:409,code:'intake_item_changed'});
      assert.equal(preserved.title,'Erster Entwurf');
      assert.equal(preserved.version,firstRead.version+1);
      assert.equal(retried.status,200);
      assert.equal(final.title,'Zweiter Entwurf');
      assert.equal(final.version,preserved.version+1);
      assert.deepEqual(final.original_snapshot,firstRead.original_snapshot);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
