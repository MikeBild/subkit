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
  await goal('clipper-http-missing-item-edit-does-not-change-neighbor',
    'packages/cli-core/src/engine-api/openapi.json:75617-75665; apps/engine/src/api/operations/intake.ts:540-576',
    'An edit for an unknown capture returns not_found and leaves a real neighboring capture editable.',async row=>{
    const a=await clip('Lakeshore access guide','Synthetic swimming times','https://lake.example.test/access');
    const before=await reopen(a.id);
    const rejected=await api(route+'/'+randomUUID(),{key:first.key,method:'PATCH',body:{expected_version:a.version,title:'Synthetic corrected title'}});
    const unchanged=await reopen(a.id);
    await patch(a,{title:'Synthetic corrected title'});
    const accepted=await reopen(a.id);
    row.actual={status:rejected.status,code:rejected.result?.code,unchanged:JSON.stringify(unchanged)===JSON.stringify(before),title:accepted.title,version:accepted.version};
    assert.deepEqual(row.actual,{status:404,code:'not_found',unchanged:true,title:'Synthetic corrected title',version:before.version+1});
  });
  await goal('desktop-http-restoring-file-keeps-same-attachment-link',
    'apps/engine/src/api/operations/intake.ts:585-610; apps/engine/src/api/operations/intake-files.ts:75-93',
    'Restoring a discarded file moves it back to the collected inbox with the exact same attachment reference.',async row=>{
    const text='Synthetic supply ledger for the neighborhood theater.';
    const entry=await file('restore-attachment.txt','text/plain',text);
    const discarded=await patch(entry,{state:'discarded'});
    await patch(discarded,{state:'collected'});
    const restored=await reopen(entry.id);
    const raw=(await download(restored.attachment.file_id)).toString('utf8');
    row.actual={same:restored.attachment.file_id===entry.attachment.file_id,state:restored.state,version:restored.version,raw};
    assert.deepEqual(row.actual,{same:true,state:'collected',version:entry.version+2,raw:text});
  });
  await goal('desktop-http-json-document-preserves-nested-formatting',
    'apps/engine/src/api/operations/intake-files.ts:75-93; apps/engine/src/knowledge/intake-file.ts:66-82',
    'A structured JSON attachment retains its original spacing and nested Unicode text in the collected body and download.',async row=>{
    const text='{\n  "planning": { "city": "Bärstadt", "labels": ["α", "β"] }\n}\n';
    const entry=await file('planning-sample.json','application/json',text);
    const stored=await reopen(entry.id);
    const downloaded=(await download(stored.attachment.file_id)).toString('utf8');
    row.actual={body:stored.body,downloaded,type:stored.attachment.content_type};
    assert.deepEqual(row.actual,{body:text,downloaded:text,type:'application/json'});
  });
  await goal('clipper-http-mixed-case-source-host-uses-one-group',
    'apps/engine/src/api/operations/intake-representation.ts:59-65; apps/engine/src/knowledge/core/intake-dedupe.ts:71-96,144-151',
    'Two distinct article paths from the same hostname are grouped consistently even when one URL uses upper-case host spelling.',async row=>{
    const a=await clip('Bird clearing timetable','Synthetic reserve opening times','https://RESERVE.example.test/walks');
    const b=await clip('Orchard list','Synthetic fruit tree register','https://reserve.example.test/trees');
    const first=await reopen(a.id), second=await reopen(b.id);
    row.actual={groups:[first.group_key,second.group_key],separate:first.id!==second.id};
    assert.deepEqual(row.actual,{groups:['site:reserve.example.test','site:reserve.example.test'],separate:true});
  });
  await goal('desktop-http-same-text-note-and-page-retain-different-origins',
    'apps/engine/src/api/operations/intake-representation.ts:125-139; apps/engine/src/http/reference/web-clipper.en.md:113-117',
    'Collecting text as a source page after discarding a quick note with the same text creates a capture without relabeling the historical note.',async row=>{
    const text='Synthetic survey of the town hall opening hours.';
    const a=await send(baseBody('Town hall source survey',text));
    await patch(a,{state:'discarded'});
    const b=await clip('Town hall source survey',text,'https://hall.example.test/opening-hours');
    const historical=await reopen(a.id), current=await reopen(b.id);
    row.actual={separate:a.id!==b.id,origins:[historical.original_snapshot.origin,current.original_snapshot.origin],states:[historical.state,current.state],bodies:[historical.body,current.body]};
    assert.deepEqual(row.actual,{separate:true,origins:['note','capture'],states:['discarded','collected'],bodies:[text,text]});
  });
  await goal('clipper-http-changing-category-keeps-existing-source-evidence',
    'packages/cli-core/src/engine-api/openapi.json:75617-75666; apps/engine/src/api/operations/intake.ts:475-503',
    'Reclassifying a clip preserves previously attached evidence as well as its original source.',async row=>{
    const url='https://sailing.example.test/moorings';
    const a=await clip('Moorings checklist','Initial inspection timetable',url,{category:'qa-old-mooring'});
    await clip('Updated slip guide','Synthetic new process for mooring',url);
    const before=await reopen(a.id);
    await patch(before,{category:'qa-new-mooring'});
    const after=await reopen(a.id);
    row.actual={category:after.category,before:before.evidence_total,after:after.evidence_total,identical:JSON.stringify(before.evidence)===JSON.stringify(after.evidence),source:after.original_snapshot.source_url};
    assert.deepEqual(row.actual,{category:'qa-new-mooring',before:1,after:1,identical:true,source:url});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
