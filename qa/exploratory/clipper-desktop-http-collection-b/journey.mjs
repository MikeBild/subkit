import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';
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
  await allowWorkspaceEgress({base,prefix,cookie});
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});


  const input='apps/engine/src/api/operations/intake-files.ts';
  const fileType='apps/engine/src/knowledge/intake-file.ts';
  const file=(name,type,bytes, extra={})=>({...extra,filename:name,content_type:type,
    content_base64:Buffer.from(bytes).toString('base64'),captured_at:now(),
    client_request_id:extra.client_request_id??randomUUID()});
  const upload=body=>api(route+'/file',{method:'POST',key:first.key,body});
  const save=(body)=>ok(route+'/file',{method:'POST',key:first.key,body},201);
  const capture=(body)=>ok(route,{method:'POST',key:first.key,body},201);
  const download=id=>ok('/v1/files/'+id+'/content',{...reader,binary:true});
  const itemIds=async()=> (await ok(route,reader)).items.map(r=>r.id).sort();
  const fileIds=async()=> (await ok('/v1/files',reader)).items.map(r=>r.id).sort();
  await goal('desktop-http-untitled-upload-uses-localized-filename',input+':15-28,76-97',
    'A file collected without an explicit title uses its original localized filename as the title across independent inbox reads.',async row=>{
    const name='Résumé 東京 – Café.md';
    const saved=await save(file(name,'text/markdown','## Synthetic note'));
    const reopened=await reopen(saved.id), listed=(await ok(route,reader)).items.find(r=>r.id===saved.id);
    row.actual={saved:saved.title,reopened:reopened.title,listed:listed?.title,filename:reopened.attachment.filename};
    assert.deepEqual(row.actual,{saved:name,reopened:name,listed:name,filename:name});
  });
  await goal('desktop-http-upload-normalizes-media-type-parameters',input+':36-61; '+fileType+':29-57',
    'A plain-text upload with a charset parameter retains Unicode text and is labelled with its normalized media type.',async row=>{
    const body='Grüße aus Zürich — 東京\n';
    const request=file('character-set.txt','Text/Plain; charset=UTF-8',body);
    const saved=await save(request), after=await reopen(saved.id);
    const bytes=await download(after.attachment.file_id);
    row.actual={type:after.attachment.content_type,text:after.body,downloaded:bytes.toString('utf8')};
    assert.deepEqual(row.actual,{type:'text/plain',text:body,downloaded:body});
  });
  await goal('desktop-http-edit-file-note-preserves-original-download',
    'apps/engine/src/api/operations/intake.ts:542-577; '+input+':70-95',
    'Editing a file item’s working title and text preserves the original snapshot and the original downloadable file.',async row=>{
    const raw=Buffer.from('Original attachment / München\n', 'utf8');
    const item=await save(file('working-note.txt','text/plain',raw));
    const prior=await reopen(item.id);
    const text='Second draft — not part of the file';
    await ok(route+'/'+item.id,{method:'PATCH',key:first.key,body:{expected_version:item.version,title:'Revised working note',body:text}});
    const after=await reopen(item.id);
    const contents=await download(after.attachment.file_id);
    row.actual={title:after.title,body:after.body,attachment:after.attachment,originalUnchanged:JSON.stringify(prior.original_snapshot)===JSON.stringify(after.original_snapshot),bytesUnchanged:contents.equals(raw)};
    assert.equal(after.title,'Revised working note');assert.equal(after.body,text);
    assert.deepEqual(after.attachment,prior.attachment);assert.equal(row.actual.originalUnchanged,true);assert.equal(row.actual.bytesUnchanged,true);
  });
  await goal('desktop-http-malformed-utf8-retry-leaves-one-note',input+':36-52,107-114; '+fileType+':33-58',
    'Undecodable plain text returns 422 content_type_mismatch without creating a file or an inbox item, and a corrected retry creates one of each.',async row=>{
    const request=file('unicode-retry.txt','text/plain',Buffer.from([0x48,0xc3,0x28,0x21]));
    const initial={items:await itemIds(),files:await fileIds()};
    const denied=await upload(request);
    const afterDenial={items:await itemIds(),files:await fileIds()};
    row.actual={status:denied.status,code:denied.result?.code,initial,afterDenial};
    assert.equal(denied.status,422);assert.equal(denied.result?.code,'content_type_mismatch');
    assert.deepEqual(afterDenial,initial);
    const correct='Hé, valid UTF-8!';
    const saved=await save({...request,content_base64:Buffer.from(correct).toString('base64')});
    const read=await reopen(saved.id);
    row.actual.corrected={body:read.body,itemCount:(await itemIds()).length,fileCount:(await fileIds()).length};
    assert.deepEqual(row.actual.corrected,{body:correct,itemCount:initial.items.length+1,fileCount:initial.files.length+1});
  });
  await goal('clipper-http-new-personal-default-does-not-reclassify-existing-capture',
    'apps/engine/src/api/operations/intake.ts:271-324,439-466',
    'Changing the personal default applies to a subsequent capture without reclassifying an existing clip.',async row=>{
    const set=category=>ok('/v1/intake/default-category',{method:'PATCH',key:first.key,body:{category}});
    const add=(title,slug)=>capture({...baseBody(title,'Synthetic Clipper article'),source_url:'https://docs.example.test/'+slug});
    await set('first-collection');
    const a=await add('A new specimen','first-default');
    await set('later-collection');
    const b=await add('Museum archives','second-default');
    const [old,latest]=await Promise.all([reopen(a.id),reopen(b.id)]);
    const list=async category=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items.map(x=>x.id);
    row.actual={before:a.category,old:old.category,latest:latest.category,firstGroup:await list('first-collection'),laterGroup:await list('later-collection')};
    assert.equal(row.actual.before,'first-collection');assert.equal(old.category,'first-collection');assert.equal(latest.category,'later-collection');
    assert.deepEqual(row.actual.firstGroup,[a.id]);assert.deepEqual(row.actual.laterGroup,[b.id]);
  });
  await goal('clipper-http-offset-capture-keeps-absolute-instant-on-reopen',
    'apps/engine/src/api/intake-schemas.ts:1-30; apps/engine/src/api/operations/intake.ts:439-465',
    'A capture with an explicit +05:45 offset reopens at the same absolute instant, distinct from the same wall time in UTC.',async row=>{
    const local='2026-11-25T12:15:45+05:45', utc='2026-11-25T12:15:45Z';
    const note=async (title,at,slug)=>capture({...baseBody(title,'Synthetic localized capture'),captured_at:at,source_url:'https://clock.example.test/'+slug});
    const a=await note('Kathmandu clocks',local,'nepal'),b=await note('UTC clocks',utc,'utc');
    const firstTime=(await reopen(a.id)).original_snapshot.captured_at;
    const control=(await reopen(b.id)).original_snapshot.captured_at;
    row.actual={sent:local,firstTime,control};
    assert.equal(new Date(firstTime).toISOString(),'2026-11-25T06:30:45.000Z');
    assert.equal(new Date(control).toISOString(),'2026-11-25T12:15:45.000Z');
    assert.notEqual(Date.parse(firstTime),Date.parse(control));
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
