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

  await goal('clipper-http-annotation-boundary-allows-corrected-retry',
    'apps/engine/src/http/reference/web-clipper.en.md:103-111; apps/engine/src/api/operations/intake-representation.ts:115-130; apps/engine/src/http/openapi.ts:30-38',
    'The intake API rejects a 20,001-character clip annotation without storing an item. The same ID can then be retried with exactly 20,000 characters.',async row=>{
      const note='ä'.repeat(19999)+'界';
      const clip={...baseBody('Synthetic annotation','Synthetic excerpt'),source_url:'https://fixture.example.test/annotated'};
      const before=await inventory();
      const rejected=await post({...clip,note:note+'x'});
      const afterRejected=await inventory();
      const accepted=await post({...clip,note});
      const afterAccepted=await inventory();
      row.actual={before,afterRejected,afterAccepted,rejected:status(rejected),accepted:status(accepted)};
      assert.deepEqual(status(rejected),{http:400,code:'bad_request'});
      assert.deepEqual(afterRejected,before);
      assert.equal(accepted.status,201);
      const saved=await reopen(accepted.result.id);
      row.actual.savedLength=saved.note?.length;
      row.actual.noteEqual=saved.note===note;
      assert.ok(row.actual.noteEqual);
      assert.equal(saved.original_snapshot.source_url,clip.source_url);
      assert.deepEqual(afterAccepted,[...before,saved.id].sort());
    });

  await goal('desktop-http-csv-preserves-quoted-unicode-rows',
    'apps/engine/src/http/reference/subkit-desktop.en.md:135-146; apps/engine/src/http/reference/reference-files-results-signals.en.md:37-52',
    'CSV intake exposes the Unicode CSV as item text and saves an attachment with exactly the original bytes.',async row=>{
      const csv='Ort,Notiz\r\nZürich,"Übernahme, geprüft\r\n東京"\r\n';
      const bytes=Buffer.from(csv);
      const filename='Übergabe.csv';
      const uploaded=await api(route+'/file',{method:'POST',key:first.key,body:{
        client_request_id:randomUUID(),captured_at:now(),filename,content_type:'text/csv',content_base64:bytes.toString('base64'),
      }});
      row.actual={uploaded:status(uploaded),expectedBody:csv};
      assert.equal(uploaded.status,201);
      const saved=await reopen(uploaded.result.id);
      row.actual.saved=saved;
      assert.equal(saved.title,filename);
      assert.equal(saved.body,csv);
      assert.equal(saved.attachment.filename,filename);
      assert.equal(saved.attachment.content_type,'text/csv');
      assert.equal(saved.attachment.size_bytes,bytes.length);
      const fileId=saved.attachment.file_id;
      const files=(await ok('/v1/files',reader)).items;
      const matching=files.filter(file=>file.id===fileId||file.id==='fid_'+fileId);
      assert.equal(matching.length,1);
      const downloaded=await ok('/v1/files/'+matching[0].id+'/content',{...reader,binary:true});
      const hash=value=>createHash('sha256').update(value).digest('hex');
      Object.assign(row.actual,{expectedHash:hash(bytes),downloadHash:hash(downloaded)});
      assert.deepEqual(downloaded,bytes);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
