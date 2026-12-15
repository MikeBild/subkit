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
  const sourceContract='apps/engine/src/knowledge/core/intake-dedupe.ts';
  await goal('clipper-http-tracking-param-change-reuses-open-item-and-records-source',ref+':103-120; '+sourceContract+':71-88',
    'Switching a tracking tag alone adds the observed source to the original open clip without changing its first source address.',async row=>{
    const categoryName='tracking-controls';
    const firstUrl='https://tracking.example.test/tariffs?view=monthly&utm_source=letter';
    const secondUrl='https://tracking.example.test/tariffs?view=monthly&utm_source=portal';
    const a=await capture({...baseBody('Reading tariffs','Harbor mooring and fixture insurance.'),source_url:firstUrl,category:categoryName});
    const b=await capture({...baseBody('Tariffs from portal','Records for the maintenance meeting.'),source_url:secondUrl,category:categoryName});
    const after=await reopen(a.id);
    row.actual={same:b.id===a.id,original:after.original_snapshot.source_url,itemIds:await list({category:categoryName}),
      excerpts:after.evidence.map(e=>e.excerpt)};
    assert.equal(b.id,a.id);assert.equal(after.original_snapshot.source_url,firstUrl);
    assert.deepEqual(row.actual.itemIds,[a.id]);assert.equal(after.evidence_total,1);
    assert.ok(row.actual.excerpts[0].startsWith(secondUrl+'\n'));
  });
  await goal('clipper-http-nondefault-ports-disambiguate-source-articles',sourceContract+':71-88,100-107',
    'Matching host and path do not collapse independent pages served on different non-default ports.',async row=>{
    const categoryName='port-controls';
    const a=await capture({...baseBody('Orchard cultivation','Water young apple trees after sunset.'),
      category:categoryName,source_url:'https://archive.example.test:8443/latest'});
    const b=await capture({...baseBody('Refrigeration checklist','Reset the pressure monitor after replacing coolant.'),
      category:categoryName,source_url:'https://archive.example.test:9443/latest'});
    const controls=await Promise.all([reopen(a.id),reopen(b.id)]);
    row.actual={ids:await list({category:categoryName}),urls:controls.map(x=>x.original_snapshot.source_url),counts:controls.map(x=>x.evidence_total)};
    assert.notEqual(a.id,b.id);assert.deepEqual(row.actual.ids,[a.id,b.id].sort());
    assert.deepEqual(row.actual.urls,['https://archive.example.test:8443/latest','https://archive.example.test:9443/latest']);
    assert.deepEqual(row.actual.counts,[0,0]);
  });
  await goal('desktop-http-attachment-invalid-base64-retry-creates-one-item-and-file',input+':25-43,100-112; apps/engine/src/api/operations/conversation-attachments.ts:156-168',
    'A payload that decodes to no file returns bad_input and creates nothing. A corrected request saves exactly one item and one file.',async row=>{
    const raw='Fiche de livraison: Zürich et 東京.';
    const ready=file('fixture-retry.txt','text/plain',raw,{category:'decode-retry'});
    const before=await itemIds(),beforeFiles=await fileIds();
    const wrong=await upload({...ready,content_base64:'!!!'});
    const invalidItems=await itemIds(),invalidFiles=await fileIds();
    const created=await save(ready),after=await reopen(created.id), bytes=await download(after.attachment.file_id);
    const addedFiles=(await fileIds()).filter(id=>!beforeFiles.includes(id));
    row.actual={failure:[wrong.status,wrong.result?.code],invalidItems,invalidFiles,addedFiles,
      addedItems:(await itemIds()).filter(id=>!before.includes(id)),content:bytes.toString()};
    assert.deepEqual(row.actual.failure,[400,'bad_input']);assert.deepEqual(invalidItems,before);assert.deepEqual(invalidFiles,beforeFiles);
    assert.deepEqual(row.actual.addedItems,[created.id]);assert.deepEqual(addedFiles,[after.attachment.file_id]);assert.equal(row.actual.content,raw);
  });
  await goal('desktop-http-repeat-content-retains-independent-inbox-items-with-shared-file',input+':53-95; apps/engine/src/api/operations/conversation-attachments.ts:170-194',
    'Retrying the same request reopens its item. Identical open collections add evidence, and recollecting after discard creates an independent item backed by the same file.',async row=>{
    const raw='An independently collected fixture may share the same original document.';
    const categoryName='repeated-attachment';
    const collect=title=>file('repeat-content.txt','text/plain',raw,{title,category:categoryName});
    const before=await fileIds();
    const request=collect('First collection title');
    const a=await save(request);
    const replay=await save(request);
    row.actual={sameRequestId:replay.id===a.id,sameVersion:replay.version===a.version};
    assert.ok(row.actual.sameRequestId);
    assert.ok(row.actual.sameVersion);
    const initial=await reopen(a.id);
    assert.equal(initial.evidence_total,0);
    const open=await save(collect('Second collection title'));
    const observed=await reopen(a.id);
    row.actual.openDuplicateId=open.id;
    assert.equal(open.id,a.id);
    row.actual.evidenceCounts=[initial.evidence_total,observed.evidence_total];
    assert.deepEqual(row.actual.evidenceCounts,[0,1]);
    assert.equal((await edit(observed,{state:'discarded'})).status,200);
    assert.equal((await reopen(a.id)).state,'discarded');
    const b=await save(collect('Second collection title'));
    const read=await Promise.all([reopen(a.id),reopen(b.id)]);
    const newFiles=(await fileIds()).filter(id=>!before.includes(id));
    Object.assign(row.actual,{states:read.map(x=>x.state),titles:read.map(x=>x.title),
      links:read.map(x=>x.attachment.file_id),newFiles,stored:(await download(read[0].attachment.file_id)).toString()});
    assert.notEqual(a.id,b.id);
    assert.deepEqual(await list({category:categoryName,state:'collected'}),[b.id]);
    assert.deepEqual(await list({category:categoryName,state:'discarded'}),[a.id]);
    assert.deepEqual(row.actual.states,['discarded','collected']);
    assert.deepEqual(row.actual.titles,['First collection title','Second collection title']);
    assert.equal(row.actual.links[0],row.actual.links[1]);
    assert.deepEqual(newFiles,[row.actual.links[0]]);
    assert.equal(row.actual.stored,raw);
  });
  await goal('desktop-http-file-intake-is-included-in-note-origin-filter',intake+':61-70,340-353; apps/engine/src/knowledge/intake-redaction.ts:34-61',
    'Desktop file collection appears in note-only inbox inventory and is not classified as a web capture.',async row=>{
    const categoryName='file-origin-control';
    const uploaded=await save(file('origin-check.txt','text/plain','Synthetic order reference associated with a document.',{category:categoryName}));
    const filmed=await clip('Independent source page',categoryName,'origin-check');
    const member=await reopen(uploaded.id);
    row.actual={note:await list({category:categoryName,origin:'note'}),capture:await list({category:categoryName,origin:'capture'}),
      origin:member.original_snapshot.origin,attachment:member.attachment.file_id};
    assert.deepEqual(row.actual.note,[uploaded.id]);assert.deepEqual(row.actual.capture,[filmed.id]);
    assert.equal(row.actual.origin,'note');assert.ok(row.actual.attachment);
  });
  await goal('desktop-http-attachment-snapshot-retains-collection-filename-after-item-rename',intake+':540-582; apps/engine/src/knowledge/intake-redaction.ts:34-55',
    'Renaming an attachment item leaves the saved filename and original snapshot unchanged.',async row=>{
    const filename='Anlagen für Zürich.txt';
    const raw='Synthetische Abnahme der Lieferung.';
    const created=await save(file(filename,'text/plain',raw,{title:'Original inbox display'}));
    const before=await reopen(created.id), changed=await edit(before,{title:'Aktualisierte Notiz 東京'}), after=await reopen(created.id);
    row.actual={status:changed.status,title:after.title,originalTitle:after.original_snapshot.title,attachment:after.attachment,
      originalAttachment:after.original_snapshot.attachment};
    assert.equal(changed.status,200);assert.equal(after.title,'Aktualisierte Notiz 東京');
    assert.deepEqual(after.original_snapshot,before.original_snapshot);assert.equal(after.original_snapshot.attachment?.filename,filename);
    assert.equal(after.attachment.filename,filename);assert.equal(after.attachment.file_id,before.attachment.file_id);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
