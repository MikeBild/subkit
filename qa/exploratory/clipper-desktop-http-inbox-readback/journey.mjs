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
  const repr='apps/engine/src/api/operations/intake-representation.ts';
  const contract='apps/engine/src/api/operations/intake.ts';
  await goal('clipper-http-working-body-edit-keeps-verbatim-source',contract+':542-577',
    'Editing the working text does not rewrite the clip’s original source text.',async row=>{
    const original='Original opening hours for Zürich.';
    const edited='Working excerpt for the summer schedule.';
    const item=await clip('Seasonal hours',original,'https://library.example.test/hours');
    await patch(item,{body:edited});
    const saved=await reopen(item.id);
    row.actual={body:saved.body,original:saved.original_snapshot.body};
    assert.deepEqual(row.actual,{body:edited,original});
  });
  await goal('desktop-http-empty-edit-keeps-note-version',repr+':157-175',
    'Submitting an edit with no editable field is rejected and leaves the note unchanged before a corrected retry.',async row=>{
    const item=await collect('Untouched agenda','agenda');
    const before=await reopen(item.id);
    const rejected=await api(route+'/'+item.id,{key:first.key,method:'PATCH',body:{expected_version:item.version}});
    const unchanged=await reopen(item.id);
    row.actual={status:rejected.status,code:rejected.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(unchanged)};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',unchanged:true});
    await patch(item,{note:'Corrected agenda reminder'});
    const saved=await reopen(item.id);
    assert.equal(saved.note,'Corrected agenda reminder');assert.equal(saved.version,item.version+1);
  });
  await goal('clipper-http-list-total-counts-only-selected-category',contract+':338-352',
    'The inbox list’s reported total counts only the returned category entries, not all captures.',async row=>{
    const a=await clip('Selected paper one','Synthetic issue one','https://gazette.example.test/one',{category:'qa-press'});
    const b=await clip('Selected paper two','Synthetic issue two','https://gazette.example.test/two',{category:'qa-press'});
    const other=await clip('Other paper','Synthetic issue three','https://gazette.example.test/three',{category:'qa-other-press'});
    const selected=await ok(query({category:'qa-press'}),reader);
    const control=await ok(query({category:'qa-other-press'}),reader);
    row.actual={total:selected.total,ids:ids(selected),otherTotal:control.total,other:ids(control)};
    assert.deepEqual(row.actual,{total:2,ids:[a.id,b.id].sort(),otherTotal:1,other:[other.id]});
  });
  await goal('desktop-http-whitespace-text-stays-readable-as-original',fileContract+':75-93',
    'Leading tabs and surrounding nonbreaking spaces in a plain-text attachment remain intact in both the note and the original download.',async row=>{
    const text='\t\u00a0Synthetic inventory Zürich\u00a0\n';
    const item=await file('indented-inventory.txt','text/plain',text);
    const saved=await reopen(item.id);
    row.actual={body:saved.body,download:(await download(saved.attachment.file_id)).toString('utf8')};
    assert.deepEqual(row.actual,{body:text,download:text});
  });
  await goal('clipper-http-mention-id-selects-exact-same-title-item',contract+':408-425',
    'An exact-ID mention request disambiguates two source captures that share the same display title.',async row=>{
    const title='Synthetic closing dates';
    const a=await clip('North lifeguard roster','Midsummer lake safety shift briefing','https://north.example.test/closing');
    const b=await clip('South railway maintenance','Quarterly electric signal equipment inventory','https://south.example.test/closing');
    assert.notEqual(a.id,b.id);
    await patch(a,{title});
    await patch(b,{title});
    assert.equal((await reopen(a.id)).title,title);
    assert.equal((await reopen(b.id)).title,title);
    const found=await ok(route+'/mentions?'+new URLSearchParams({id:b.id}),reader);
    const control=await ok(route+'/mentions?'+new URLSearchParams({id:a.id}),reader);
    row.actual={selected:ids(found),control:ids(control),title:found.items[0]?.title};
    assert.deepEqual(row.actual,{selected:[b.id],control:[a.id],title});
  });
  await goal('desktop-http-original-and-working-note-titles-stay-distinct',repr+':13-23,123-153',
    'A quick note can carry an explicit original title distinct from its editable title without becoming a source capture.',async row=>{
    const item=await collect('Working appointment label','qa-appointments',{original_snapshot:{title:'Original appointment label'}});
    const saved=await reopen(item.id);
    row.actual={title:saved.title,original:saved.original_snapshot.title,origin:saved.original_snapshot.origin};
    assert.deepEqual(row.actual,{title:'Working appointment label',original:'Original appointment label',origin:'note'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
