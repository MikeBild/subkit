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
  const send=body=>ok(route,{method:'POST',key:first.key,body},201);
  const clip=(title,body,url,extra={})=>send({...baseBody(title,body),source_url:url,...extra});
  const fileContract='apps/engine/src/api/operations/intake-files.ts';
  const file=(filename,content_type,bytes,extra={})=>ok(route+'/file',{key:first.key,method:'POST',
    body:{filename,content_type,content_base64:Buffer.from(bytes).toString('base64'),captured_at:now(),client_request_id:randomUUID(),...extra}},201);
  const download=fileId=>ok('/v1/files/'+fileId+'/content',{...reader,binary:true});
  await goal('desktop-http-png-attachment-keeps-image-bytes',
    fileContract+':33-35,75-93; apps/engine/src/knowledge/intake-file.ts:76-82',
    'Collecting a PNG provides a readable text summary and an independently downloadable, byte-identical image.',async row=>{
    const filename='synthetic-dot.png';
    const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+GJTEAAAAASUVORK5CYII=','base64');
    const made=await file(filename,'image/png',data);
    const stored=await reopen(made.id);
    const attachment=stored.attachment;
    const bytes=await download(attachment.file_id);
    row.actual={filename:attachment.filename,type:attachment.content_type,summary:stored.body,exact:bytes.equals(data),size:bytes.length};
    assert.deepEqual(row.actual,{filename,type:'image/png',summary:filename+' (image/png, '+data.length+' bytes)',exact:true,size:data.length});
  });
  await goal('desktop-http-discard-keeps-file-attachment-readable',
    'packages/cli-core/src/engine-api/openapi.json:75663-75700; '+fileContract+':75-93',
    'Discarding a collected file moves its inbox state without deleting or changing the original attachment.',async row=>{
    const content='Synthetic audit instructions for the Saturday book swap.';
    const made=await file('qa-discard-attachment.txt','text/plain',content);
    const before=await reopen(made.id);
    await patch(before,{state:'discarded'});
    const after=await reopen(made.id);
    const attachment=after.attachment;
    const original=(await download(attachment.file_id)).toString('utf8');
    row.actual={initial:before.state,after:after.state,sameFile:before.attachment.file_id===attachment.file_id,original};
    assert.deepEqual(row.actual,{initial:'collected',after:'discarded',sameFile:true,original:content});
  });
  await goal('desktop-http-file-annotation-at-capture-limit',
    fileContract+':14-28,81-93',
    'The attachment endpoint stores a 20000-character annotation without appending it to the original file text.',async row=>{
    const text='Synthetic route planning for the sunrise photography class.';
    const note='A'.repeat(19999)+'Z';
    const made=await file('qa-attachment-annotation.txt','text/plain',text,{note});
    const stored=await reopen(made.id);
    row.actual={length:stored.note.length,last:stored.note.at(-1),body:stored.body,snapshot:stored.original_snapshot.body};
    assert.equal(stored.note,note);
    assert.equal(stored.body,text);
    assert.equal(stored.original_snapshot.body,text);
  });
  await goal('desktop-http-file-size-counts-utf8-bytes',
    fileContract+':75-79; apps/engine/src/api/intake-schemas.ts:124-132',
    'The attachment size for text with multibyte characters is the count of uploaded bytes, not text characters.',async row=>{
    const content='Zürich 東京 🌻';
    const made=await file('qa-unicode-byte-length.txt','text/plain',content);
    const stored=await reopen(made.id);
    const bytes=await download(stored.attachment.file_id);
    row.actual={count:stored.attachment.size_bytes,wire:bytes.length,chars:content.length,expected:Buffer.byteLength(content)};
    assert.equal(row.actual.count,row.actual.expected);
    assert.equal(row.actual.count,row.actual.wire);
    assert.notEqual(row.actual.count,row.actual.chars);
  });
  await goal('clipper-http-preserves-localized-publication-label',
    'apps/engine/src/http/reference/web-clipper.en.md:127-136; apps/engine/src/api/operations/intake-representation.ts:131-138',
    'A localized source publication label survives collection unchanged, rather than being reinterpreted as an Engine timestamp.',async row=>{
    const label='23. Oktober 2026 · 15:30 Uhr';
    const a=await clip('Synthetic municipal notice','Planning for public gardens in autumn','https://city.example.test/gardens',{published_at:label});
    const stored=await reopen(a.id);
    row.actual={label:stored.original_snapshot.published_at,captured:stored.original_snapshot.captured_at};
    assert.equal(row.actual.label,label);
    assert.notEqual(row.actual.captured,label);
  });
  await goal('clipper-http-source-snapshot-time-distinguishes-original-from-working-capture',
    'apps/engine/src/api/operations/intake-representation.ts:12-23,125-140',
    'The explicitly supplied source snapshot time survives when it differs from the working capture time.',async row=>{
    const captured='2026-10-26T18:00:00.000Z';
    const sourceTime='2026-10-25T09:30:00.000Z';
    const a=await clip('Synthetic edited survey','Paper measurements of local humidity','https://survey.example.test/humidity',
      {captured_at:captured,original_snapshot:{captured_at:sourceTime,origin:'restored_draft'}});
    const stored=await reopen(a.id);
    row.actual={submitted:captured,original:stored.original_snapshot.captured_at,origin:stored.original_snapshot.origin};
    assert.equal(row.actual.original,sourceTime);
    assert.notEqual(row.actual.original,captured);
    assert.equal(row.actual.origin,'restored_draft');
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
