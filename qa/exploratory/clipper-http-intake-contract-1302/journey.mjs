import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/intake/items';
const docs = 'apps/engine/src/http/reference/reference-files-results-signals.en.md';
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
  report.http.push({ at: now(), path, method, status: response.status,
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
  const second=await identity('editor');
  const observer=await identity('observer');
  assert.equal(new Set([first.id,second.id,observer.id]).size,3);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  await goal('clipper-http-edit-conflict-keeps-original-and-winning-body',
    'apps/engine/src/http/reference/web-clipper.en.md:144-154; apps/engine/src/api/operations/intake.ts:539-576',
    'Two edits with the same version produce one successful write and one conflict. A separate reader sees the successful body and the preserved original snapshot.',async row=>{
      const original={...baseBody('Source · 東京','Original synthetic excerpt'),source_url:'https://fixture.example.test/clip'};
      const made=await post(original);
      if(made.status!==201) throw new Error('Clip fixture returned '+made.status+' '+made.result?.code);
      const id=made.result.id;
      const before=await reopen(id);
      const candidates=[
        {key:first.key,body:'First edit · München'},
        {key:second.key,body:'Second edit · 東京'},
      ];
      const replies=await Promise.all(candidates.map(({key,body})=>api(route+'/'+id,{
        method:'PATCH',key,body:{body,expected_version:before.version},
      })));
      const after=await reopen(id);
      row.actual={before,after,replies:replies.map(status),submitted:candidates.map(candidate=>candidate.body)};
      assert.deepEqual(replies.map(reply=>reply.status).sort(),[200,409]);
      const conflict=replies.find(reply=>reply.status===409);
      assert.equal(conflict.result?.code,'conflict');
      const index=replies.findIndex(reply=>reply.status===200);
      assert.equal(after.body,candidates[index].body);
      assert.equal(after.version,before.version+1);
      assert.equal(before.original_snapshot.body,original.body);
      assert.equal(before.original_snapshot.source_url,original.source_url);
      assert.deepEqual(after.original_snapshot,before.original_snapshot);
    });

  await goal('desktop-http-quick-note-rejects-contradictory-source',
    'apps/engine/src/http/reference/subkit-desktop.en.md:129-133; apps/engine/src/api/operations/intake-representation.ts:115-146; apps/engine/src/http/openapi.ts:30-38',
    'A quick note stores its Unicode content without a source. Supplying an original source with no top-level source returns 400 bad_request without creating another item.',async row=>{
      const draft=baseBody('Übergabe · 東京','Notiz für morgen — café');
      const before=await inventory();
      const invalid=await post({...draft,original_snapshot:{source_url:'https://fixture.example.test/not-a-note'}});
      const afterRejected=await inventory();
      const accepted=await post(draft);
      const afterAccepted=await inventory();
      row.actual={before,afterRejected,afterAccepted,rejected:status(invalid),accepted:status(accepted)};
      assert.deepEqual(status(invalid),{http:400,code:'bad_request'});
      assert.deepEqual(afterRejected,before);
      assert.equal(accepted.status,201);
      const saved=await reopen(accepted.result.id);
      row.actual.saved=saved;
      assert.equal(saved.title,draft.title);
      assert.equal(saved.body,draft.body);
      assert.equal(saved.original_snapshot.origin,'note');
      assert.equal(saved.original_snapshot.source_url??null,null);
      assert.deepEqual(afterAccepted,[...before,saved.id].sort());
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
