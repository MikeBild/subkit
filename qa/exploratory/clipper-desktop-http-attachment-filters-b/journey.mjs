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
  const intake='apps/engine/src/api/operations/intake.ts';
  const schema='apps/engine/src/api/operations/intake-representation.ts';
  const ref='apps/engine/src/http/reference/web-clipper.en.md';
  const clip=(title,category,slug,at=now())=>capture({...baseBody(title,title+' synthetic body'),category,
    captured_at:at,source_url:'https://collection.example.test/'+slug});
  const edit=(item,body,key=first.key)=>api(route+'/'+item.id,{method:'PATCH',key,
    body:{expected_version:item.version,...body}});
  const category=async c=>(await ok(route+'?'+new URLSearchParams({category:c}),reader)).items;
  const list=async params=>(await ok(route+'?'+new URLSearchParams(params),reader)).items.map(r=>r.id).sort();
  await goal('desktop-http-csv-inbox-keeps-quoted-fields-and-crlf',input+':34-97; '+fileType+':4-16,43-71',
    'A CSV upload preserves quoted delimiters, localized fields and line endings in both the inbox preview and the downloaded original.',async row=>{
    const csv='Ort;Notiz\r\n"Zürich";"東京; revisão"\r\n';
    const made=await save(file('localized-delimiters.csv','text/csv',csv,{category:'csv-roundtrip'}));
    const item=await reopen(made.id),bytes=await download(item.attachment.file_id);
    row.actual={body:item.body,original:item.original_snapshot.body,mime:item.attachment.content_type,exact:Buffer.from(csv).equals(bytes)};
    assert.deepEqual(row.actual,{body:csv,original:csv,mime:'text/csv',exact:true});
  });
  await goal('desktop-http-attachment-note-clears-without-unlinking-original-file',schema+':158-174; '+intake+':540-582',
    'An empty note removes the annotation without changing the attached bytes or attachment identity.',async row=>{
    const raw='Evidence attached to a note in Göteborg.';
    const created=await save(file('clear-annotation.txt','text/plain',raw,{note:'Review comment – 初稿'}));
    const before=await reopen(created.id), editResult=await edit(before,{note:''}), after=await reopen(created.id);
    row.actual={old:before.note,current:after.note,linked:before.attachment.file_id===after.attachment.file_id,
      bytes:(await download(after.attachment.file_id)).toString('utf8'),snapshot:after.original_snapshot};
    assert.equal(editResult.status,200);assert.equal(row.actual.old,'Review comment – 初稿');assert.equal(row.actual.current,'');
    assert.equal(row.actual.linked,true);assert.equal(row.actual.bytes,raw);assert.deepEqual(after.original_snapshot,before.original_snapshot);
  });
  await goal('desktop-http-attachment-inbox-move-keeps-file-reference',schema+':158-174; '+intake+':340-353,540-582',
    'Moving an existing attachment item changes its category membership but preserves the attached file reference.',async row=>{
    const raw='Independent file transfer fixture in Montréal.';
    const made=await save(file('transfer-note.txt','text/plain',raw,{category:'transfer-before'}));
    const before=await reopen(made.id), control=await capture({...baseBody('Stays in original inbox','A sibling plain note.'),category:'transfer-before'});
    const changed=await edit(before,{category:'transfer-after'}), after=await reopen(made.id);
    row.actual={old:await list({category:'transfer-before'}),next:await list({category:'transfer-after'}),category:after.category,
      fileId:after.attachment.file_id,bytes:(await download(after.attachment.file_id)).toString('utf8')};
    assert.equal(changed.status,200);assert.deepEqual(row.actual.old,[control.id]);assert.deepEqual(row.actual.next,[made.id]);
    assert.equal(row.actual.category,'transfer-after');assert.equal(row.actual.fileId,before.attachment.file_id);assert.equal(row.actual.bytes,raw);
  });
  await goal('clipper-http-origin-state-category-filters-exclude-each-neighbor',intake+':61-70,340-353',
    'Combining category, origin and state filters excludes a distinct control for each dimension independently.',async row=>{
    const chosen=await clip('Synthetic repair record','triple-filter','repair-record');
    const wrongState=await clip('Synthetic flight manual','triple-filter','flight-manual');
    const wrongCategory=await clip('Synthetic mineral survey','other-triple-filter','mineral-survey');
    const wrongOrigin=await capture({...baseBody('Synthetic plain jotting','Remember to log the weather observation.'),category:'triple-filter'});
    assert.equal((await edit(chosen,{state:'reviewing'})).status,200);
    assert.equal((await edit(wrongCategory,{state:'reviewing'})).status,200);
    assert.equal((await edit(wrongOrigin,{state:'reviewing'})).status,200);
    const opts={category:'triple-filter',state:'reviewing',origin:'capture'};
    const sort=(...x)=>x.sort();
    row.actual={all:await list(opts),noCategory:await list({state:opts.state,origin:opts.origin}),
      noState:await list({category:opts.category,origin:opts.origin}),noOrigin:await list({category:opts.category,state:opts.state})};
    assert.deepEqual(row.actual,{all:[chosen.id],noCategory:sort(chosen.id,wrongCategory.id),
      noState:sort(chosen.id,wrongState.id),noOrigin:sort(chosen.id,wrongOrigin.id)});
  });
  await goal('clipper-http-invalid-origin-recovers-with-capture-filter',intake+':61-70,340-353',
    'An invalid origin is rejected as a bad request and a corrected filter returns the source capture without including a plain note.',async row=>{
    const target=await clip('Synthetic harbor notebook','recover-origin','harbor-notebook');
    const control=await capture({...baseBody('Plain checklist','Check the fixture sign off.'),category:'recover-origin'});
    const invalid=await api(route+'?category=recover-origin&origin=invalid-origin',reader);
    const independent=await list({category:'recover-origin'}), recovered=await list({category:'recover-origin',origin:'capture'});
    row.actual={failure:[invalid.status,invalid.result?.code],independent,recovered};
    assert.deepEqual(row.actual.failure,[400,'bad_request']);
    assert.deepEqual(independent,[target.id,control.id].sort());assert.deepEqual(recovered,[target.id]);
  });
  await goal('clipper-http-explicit-original-url-selects-source-group',schema+':125-146; apps/engine/src/knowledge/intake-redaction.ts:34-60; apps/engine/src/knowledge/intake.ts:205-240',
    'An explicit original source URL determines the reopened snapshot and source group even when the working address points to a different host.',async row=>{
    const original='https://editorial.example.test/archive/document';
    const peerClip=await capture({...baseBody('Independent catalog record','Tags for a botanical register.'),category:'source-control-group',
      source_url:'https://editorial.example.test/another'});
    const working='https://preview.example.test/cache/document';
    const made=await capture({...baseBody('Synthetic archived notice','An independent public transport survey.'),category:'source-control-group',
      source_url:working,original_snapshot:{source_url:original,origin:'restored_draft'}});
    const current=await reopen(made.id), neighbor=await reopen(peerClip.id);
    row.actual={original:current.original_snapshot.source_url,origin:current.original_snapshot.origin,currentGroup:current.group_key,peerGroup:neighbor.group_key};
    assert.equal(row.actual.original,original);assert.equal(row.actual.origin,'restored_draft');
    assert.ok(row.actual.currentGroup);assert.equal(row.actual.currentGroup,row.actual.peerGroup);assert.notEqual(made.id,peerClip.id);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
