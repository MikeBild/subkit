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
  const dedupe='apps/engine/src/knowledge/core/intake-dedupe.ts';
  const clipper='apps/engine/src/http/reference/web-clipper.en.md';
  const rows=async category=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items;
  const source=(title,body,category,source_url)=>capture({...baseBody(title,body),category,source_url});
  await goal('clipper-http-two-section-links-coalesce-as-one-open-article',clipper+':108-120; '+dedupe+':71-88,101-107',
    'Clipping two sections of the same article gives one open item retaining the original URL and a follow-up capture.',async row=>{
    const address='https://museum.example.test/inventory';
    const a=await source('Inventory intro','Museum taxonomies and accession numbers','anchor-clips',address+'#overview');
    const b=await source('Inventory follow-up','Conservation checklist documents specimen containers','anchor-clips',address+'#conservation');
    const reopened=await reopen(a.id), inventory=await rows('anchor-clips');
    row.actual={same:a.id===b.id,count:inventory.length,original:reopened.original_snapshot.source_url,evidence:reopened.evidence_total};
    assert.deepEqual(row.actual,{same:true,count:1,original:address+'#overview',evidence:1});
  });
  await goal('clipper-http-meaningful-query-parameter-keeps-distinct-source-articles',dedupe+':71-88,101-107',
    'Meaningful query values distinguish otherwise identical addresses, leaving both articles separately attributable.',async row=>{
    const baseUrl='https://library.example.test/entry?article=';
    const a=await source('Grow basil indoors','Soil mixture and window light for basil','query-clips',baseUrl+'botany');
    const b=await source('Railway timetable','Rail service revisions and platform departure boards','query-clips',baseUrl+'rail');
    const [x,y]=await Promise.all([reopen(a.id),reopen(b.id)]);
    row.actual={urls:[x.original_snapshot.source_url,y.original_snapshot.source_url],ids:(await rows('query-clips')).map(z=>z.id).sort()};
    assert.notEqual(a.id,b.id);assert.deepEqual(row.actual.urls,[baseUrl+'botany',baseUrl+'rail']);
    assert.deepEqual(row.actual.ids,[a.id,b.id].sort());
  });
  await goal('desktop-http-markdown-upload-keeps-code-and-heading-formatting',input+':34-97; '+fileType+':4-16,43-71',
    'An uploaded Markdown document preserves the code fences, heading and indentation independently in the inbox and the file download.',async row=>{
    const fence=String.fromCharCode(96).repeat(3);
    const text=['## Résumé 東京','',fence+'text','  value: 0',fence,''].join('\n');
    const made=await save(file('formatting-source.md','text/markdown',text));
    const separate=await reopen(made.id),bytes=await download(separate.attachment.file_id);
    row.actual={body:separate.body,media:separate.attachment.content_type,attachment:bytes.toString('utf8')};
    assert.deepEqual(row.actual,{body:text,media:'text/markdown',attachment:text});
  });
  await goal('desktop-http-upload-trims-filename-without-renaming-explicit-title',input+':15-26,74-97',
    'Whitespace padding is removed from a file name without replacing the separately supplied title shown in the inbox.',async row=>{
    const title='Guide du musée',name='Résumé 東京.txt';
    const made=await save(file('  '+name+'  ','text/plain','Separate inbox title',{title}));
    const separate=await reopen(made.id),inventory=(await ok(route,reader)).items.find(x=>x.id===made.id);
    row.actual={filename:separate.attachment.filename,detailTitle:separate.title,listTitle:inventory?.title};
    assert.deepEqual(row.actual,{filename:name,detailTitle:title,listTitle:title});
  });
  await goal('desktop-http-same-filename-distinct-bytes-reopen-separately',input+':15-28,51-96',
    'Two uploads with the same local filename but different bytes remain distinguishable by their inbox and attachment IDs.',async row=>{
    const name='daily.txt', firstText='Orchid irrigation by section', secondText='Scheduled rail departures';
    const a=await save(file(name,'text/plain',firstText,{title:'Greenhouse daily'}));
    const b=await save(file(name,'text/plain',secondText,{title:'Station daily'}));
    const [x,y]=await Promise.all([reopen(a.id),reopen(b.id)]);
    row.actual={filenames:[x.attachment.filename,y.attachment.filename],ids:[x.attachment.file_id,y.attachment.file_id],
      downloads:[(await download(x.attachment.file_id)).toString(),(await download(y.attachment.file_id)).toString()]};
    assert.notEqual(a.id,b.id);assert.notEqual(...row.actual.ids);
    assert.deepEqual(row.actual.filenames,[name,name]);assert.deepEqual(row.actual.downloads,[firstText,secondText]);
  });
  await goal('desktop-http-notes-with-same-title-keep-independent-text','apps/engine/src/api/operations/intake.ts:439-488; apps/engine/src/knowledge/intake.ts:170-239',
    'Two independently collected addressless notes that share a title retain separate IDs and their own original text.',async row=>{
    const title='Daily notes';
    const a=await capture({...baseBody(title,'Purchase inspection of old brass instruments'),category:'same-note-title'});
    const b=await capture({...baseBody(title,'Botanical congress registration'),category:'same-note-title'});
    const x=await reopen(a.id),y=await reopen(b.id);
    row.actual={ids:(await rows('same-note-title')).map(x=>x.id).sort(),titles:[x.title,y.title],
      bodies:[x.original_snapshot.body,y.original_snapshot.body]};
    assert.notEqual(a.id,b.id);assert.deepEqual(row.actual.ids,[a.id,b.id].sort());assert.deepEqual(row.actual.titles,[title,title]);
    assert.deepEqual(row.actual.bodies,['Purchase inspection of old brass instruments','Botanical congress registration']);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
