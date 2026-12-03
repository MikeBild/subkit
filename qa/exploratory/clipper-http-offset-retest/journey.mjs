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
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  await goal('clipper-http-title-limit-preserves-source-and-body',
    'web-clipper.en.md:103-111; apps/engine/src/api/operations/intake-representation.ts:115-130',
    'A 1001-character title is rejected without changing the inbox. A 1000-character title retains the text, source and body.',async row=>{
      const title='Ü'.repeat(999)+'界';
      const clip={...baseBody(title,'Synthetic body · 東京'),source_url:'https://fixture.example.test/title'};
      const before=await inventory();
      const rejected=await post({...clip,title:title+'x'});
      const afterRejected=await inventory();
      const accepted=await post(clip);
      const afterAccepted=await inventory();
      row.actual={before,afterRejected,afterAccepted,rejected:status(rejected),accepted:status(accepted)};
      assert.deepEqual(status(rejected),{http:400,code:'bad_request'});
      assert.deepEqual(afterRejected,before);
      assert.equal(accepted.status,201);
      const saved=await reopen(accepted.result.id);
      Object.assign(row.actual,{titleLength:saved.title.length,body:saved.body,snapshot:saved.original_snapshot});
      assert.equal(saved.title,title);
      assert.equal(saved.body,clip.body);
      assert.equal(saved.original_snapshot.source_url,clip.source_url);
      assert.deepEqual(afterAccepted,[...before,saved.id].sort());
    });

  await goal('desktop-http-accepts-offset-capture-instant',
    'packages/cli-core/src/engine-api/openapi.json:1, captured_at date-time; existing issue #718',
    'Both RFC 3339 forms save the Unicode note and independently read back as the same instant.',async row=>{
      const title='Übergabe · 東京';
      const body='**Café**';
      const offset='2026-10-25T02:30:00+02:00';
      const utc='2026-10-25T00:30:00.000Z';
      const before=await inventory();
      const local=await post({...baseBody(title,body),captured_at:offset});
      const afterLocal=await inventory();
      const control=await post({...baseBody(title+' UTC',body),captured_at:utc});
      const after=await inventory();
      const readback=await Promise.all(after.filter(id=>!before.includes(id)).map(reopen));
      row.actual={before,afterLocal,after,local:status(local),control:status(control),
        readback:readback.map(note=>({title:note.title,body:note.body,captured_at:note.captured_at}))};
      assert.equal(control.status,201);
      assert.equal(local.status,201);
      assert.equal(afterLocal.length,before.length+1);
      assert.equal(readback.length,2);
      for (const note of readback) {
        assert.equal(Date.parse(note.captured_at),Date.parse(utc));
        assert.equal(note.body,body);
      }
      assert.deepEqual(readback.map(note=>note.title).sort(),[title,title+' UTC'].sort());
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
