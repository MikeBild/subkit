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
  const proposals='/v1/intake/proposals';
  const proposalDoc='apps/engine/src/api/operations/intake-proposals.ts';
  const guide='apps/engine/src/http/reference/web-clipper.en.md';
  const writer={key:first.key};
  const getProposal=id=>ok(proposals+'/'+id,reader);
  const draft=(items,title,body='Synthetic fact for later review.',target={name:title})=>ok(proposals,{...writer,method:'POST',body:{item_ids:items.map(x=>x.id),title,body,target}},201);
  await goal('clipper-http-proposal-trims-review-title','apps/engine/src/api/operations/intake-representation.ts:181-188',
    'Review title padding is trimmed without changing the selected capture’s own title.',async row=>{
    const capture=await clip('Original station bulletin','The synthetic tram schedule runs all week.','https://transit.example.test/tram');
    const p=await draft([capture],'  Bulletin Zürich  ');
    const saved=await getProposal(p.id);
    row.actual={title:saved.revision.title,source:(await reopen(capture.id)).title};
    assert.deepEqual(row.actual,{title:'Bulletin Zürich',source:'Original station bulletin'});
  });
  await goal('clipper-http-missing-proposal-reopens-existing-draft',proposalDoc+':355-371',
    'An unknown proposal returns not_found and the known draft can still be reopened unchanged.',async row=>{
    const capture=await clip('Station weather gauge','Synthetic barometer observations.','https://weather.example.test/station');
    const p=await draft([capture],'Existing weather draft');
    const before=await getProposal(p.id);
    const missing=await api(proposals+'/'+randomUUID(),reader);
    const after=await getProposal(p.id);
    row.actual={status:missing.status,code:missing.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(after)};
    assert.deepEqual(row.actual,{status:404,code:'not_found',unchanged:true});
  });
  await goal('desktop-http-proposal-rejects-empty-review-body','apps/engine/src/api/operations/intake-representation.ts:181-188',
    'An empty review body cannot create a proposal for a selected note, but a corrected body can.',async row=>{
    const source=await collect('Working orchard log','qa-review-body');
    const title='Orchard proposal with corrected body';
    const invalid=await api(proposals,{...writer,method:'POST',body:{item_ids:[source.id],title,body:'',target:{name:title}}});
    const hits=(await ok(proposals+'?status=draft',reader)).items.filter(x=>x.revision.title===title);
    row.actual={status:invalid.status,code:invalid.result?.code,count:hits.length};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',count:0});
    const saved=await draft([source],title,'Orchard tally reviewed.');
    assert.equal((await getProposal(saved.id)).revision.body,'Orchard tally reviewed.');
  });
  await goal('desktop-http-markdown-attachment-size-is-reported-in-bytes',fileContract+':75-92',
    'The attachment badge counts encoded bytes rather than Markdown characters for Unicode content.',async row=>{
    const text='# Zürich und 東京\n\nBestand.';
    const item=await file('regional-stock.md','text/markdown',text);
    const saved=await reopen(item.id);
    const bytes=await download(saved.attachment.file_id);
    row.actual={reported:saved.attachment.size_bytes,downloaded:bytes.length,characters:text.length};
    assert.ok(row.actual.reported>row.actual.characters);
    assert.equal(row.actual.reported,Buffer.byteLength(text));
    assert.equal(row.actual.downloaded,row.actual.reported);
  });
  await goal('desktop-http-pdf-working-title-does-not-rename-attachment',fileContract+':75-93',
    'A custom inbox title for a PDF leaves the original attachment name intact and the original filename appears in the summary.',async row=>{
    const filename='reading-room-map.pdf', title='Map for the board meeting';
    const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
    const item=await file(filename,'application/pdf',pdf,{title});
    const saved=await reopen(item.id);
    row.actual={title:saved.title,filename:saved.attachment.filename,summary:saved.body,bytes:(await download(saved.attachment.file_id)).equals(pdf)};
    assert.deepEqual(row.actual,{title,filename,summary:filename+' (application/pdf, '+pdf.length+' bytes)',bytes:true});
  });
  await goal('clipper-http-mention-displays-saved-discarded-state','apps/engine/src/api/operations/intake.ts:404-435',
    'An exact mention lookup reflects the current discarded state after a user moves a source out of the active inbox.',async row=>{
    const item=await clip('Community choir schedule','Synthetic rehearsal notes.','https://choir.example.test/weekly');
    const lookup=async()=>(await ok(route+'/mentions?'+new URLSearchParams({id:item.id}),reader)).items;
    const before=await lookup();
    await patch(item,{state:'discarded'});
    const after=await lookup();
    const current=await reopen(item.id);
    row.actual={from:before.map(x=>x.state),to:after.map(x=>x.state),unique:after.map(x=>x.id),state:current.state};
    assert.deepEqual(row.actual,{from:['collected'],to:['discarded'],unique:[item.id],state:'discarded'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
