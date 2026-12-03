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

  await goal('clipper-http-preserves-offset-publication-date-and-author',
    'apps/engine/src/http/reference/web-clipper.en.md:136-142; apps/engine/src/api/operations/intake-representation.ts:119-129',
    'An independently reopened clip retains the published timestamp with its numeric offset, its distinct capture timestamp and the exact author name.',async row=>{
      const clip={...baseBody('Synthetic edition','Source excerpt'),
        source_url:'https://fixture.example.test/edition',source_author:'Zoë 山田',
        published_at:'2026-03-29T01:58:30+01:00',captured_at:'2026-03-29T01:03:10.000Z'};
      const response=await post(clip);
      row.actual={created:status(response),expected:clip};
      assert.equal(response.status,201);
      const reopened=await reopen(response.result.id);
      const snapshot=reopened.original_snapshot;
      row.actual.snapshot=snapshot;
      assert.equal(snapshot.source_url,clip.source_url);
      assert.equal(snapshot.source_author,clip.source_author);
      assert.equal(snapshot.published_at,clip.published_at);
      assert.equal(snapshot.captured_at,clip.captured_at);
      assert.notEqual(Date.parse(snapshot.published_at),Date.parse(snapshot.captured_at));
    });

  await goal('desktop-http-origin-filter-separates-quick-notes-from-clips',
    'apps/engine/src/api/operations/intake.ts:59-69,336-352; apps/engine/src/http/openapi.ts:30-38',
    'The note filter exposes source-free Desktop notes and excludes captures. The capture filter makes the inverse selection. Invalid origin does not alter either list.',async row=>{
      const baseline=await inventory();
      const note=await post(baseBody('Synthetic quick note','Note from the desktop'));
      const clip=await post({...baseBody('Synthetic source clip','Clip from a source'),source_url:'https://fixture.example.test/captured'});
      if(note.status!==201||clip.status!==201) throw new Error('Fixture submissions returned '+note.status+' and '+clip.status);
      const origins=async()=>{
        const notes=await ok(route+'?origin=note',reader);
        const captures=await ok(route+'?origin=capture',reader);
        return {notes:notes.items.map(item=>item.id).sort(),captures:captures.items.map(item=>item.id).sort()};
      };
      const before=await origins();
      const rejected=await api(route+'?origin=unknown',{key:first.key});
      const after=await origins();
      const noteItem=await reopen(note.result.id);
      const clipItem=await reopen(clip.result.id);
      row.actual={baseline,before,after,invalid:status(rejected),note:noteItem.id,clip:clipItem.id,
        origins:[noteItem.original_snapshot.origin,clipItem.original_snapshot.origin]};
      assert.deepEqual(row.actual.invalid,{http:400,code:'bad_request'});
      assert.deepEqual(after,before);
      assert.deepEqual(row.actual.origins,['note','capture']);
      assert.ok(after.notes.includes(noteItem.id)&&!after.notes.includes(clipItem.id));
      assert.ok(after.captures.includes(clipItem.id)&&!after.captures.includes(noteItem.id));
      assert.deepEqual(await inventory(),[...baseline,noteItem.id,clipItem.id].sort());
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
