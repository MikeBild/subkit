import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'signed Engine HTTP and independent operator readback', http: [], attempts: [] };
const route = '/v1/knowledge-sources';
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
    email:label+'@example.test',display_name:label,role:'admin',invite:{},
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP source controls',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const docs='apps/engine/src/api/operations/knowledge-content.ts';
  const catalog='apps/engine/src/api/operations/knowledge-sources.ts';
  const editor={key:first.key}, observerKey={key:observer.key};
  const create=(slug,extra={})=>ok(route+'/inline',{...editor,method:'POST',body:{slug,name:slug,
    content:'# Synthetic notes for '+slug,...extra}},201);
  async function bundle(slug,files){
    return (await ok(route+'/bundle',{...editor,method:'POST',body:{slug,name:slug,files}},200)).knowledge_source;
  }
  const chunks=(id,params={})=>ok(route+'/'+id+'/chunks?'+new URLSearchParams(params),reader);
  const read=id=>ok(route+'/'+id+'/content',reader);
  const put=(id,body,who=editor)=>api(route+'/'+id+'/content',{...who,method:'PUT',body});
  const knowledge=await bundle('readable-chunk-controls',[
    {path:'/Zürich + 東京.md',content:'# Winter depot\n\nInventory counts for winter.'},
    {path:'/Zürich 東京.md',content:'# Summer depot\n\nWarehouse stock for summer.'},
    {path:'/Umeå.md',content:'# Spare depot\n\nReorder the separate service kit.'},
  ]);
  await goal('engine-http-knowledge-chunk-pages-reconcile-persisted-order',docs+':93-118,131-169',
    'Successive single-chunk pages reconstruct the document order without omissions or repeats.',async row=>{
    const all=await chunks(knowledge.id);
    assert.ok(all.items.length>=3);
    const pages=await Promise.all(all.items.map((_,offset)=>chunks(knowledge.id,{limit:1,offset})));
    row.actual={all:all.items.map(x=>x.ordinal),pages:pages.flatMap(x=>x.items.map(y=>y.ordinal)),counts:pages.map(x=>x.chunk_count)};
    assert.deepEqual(pages.flatMap(x=>x.items),all.items);
    assert.ok(row.actual.counts.every(x=>x===all.chunk_count));
  });
  await goal('engine-http-knowledge-unknown-path-returns-empty-selection',docs+':93-118,131-169',
    'A path filter for a nonexistent bundle document returns no chunks and an existing path still matches.',async row=>{
    const bad=await chunks(knowledge.id,{path:'/not-in-the-bundle.md'});
    const good=await chunks(knowledge.id,{path:'/Umeå.md'});
    row.actual={unknown:bad.items,good:good.items.map(x=>x.path),source:bad.knowledge_source_id};
    assert.deepEqual(row.actual,{unknown:[],good:['/Umeå.md'],source:knowledge.id});
  });
  await goal('engine-http-knowledge-empty-document-does-not-erase-source',docs+':182-189,228-269',
    'An empty replacement is rejected without erasing the document and a nonempty correction persists.',async row=>{
    const source=await create('empty-document-control');
    const before=await read(source.id), path=before.documents[0].path;
    const bad=await put(source.id,{expected_version:before.version,path,content:''});
    const after=await read(source.id);
    row.actual={status:bad.status,code:bad.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(after)};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',unchanged:true});
    const text='# New inventory details';
    assert.equal((await put(source.id,{expected_version:after.version,path,content:text})).status,200);
    assert.equal((await read(source.id)).documents[0].content,text);
  });
  await goal('engine-http-knowledge-blank-change-note-requires-omission',docs+':182-189,228-269',
    'A whitespace-only change note is invalid, while omitting the optional note saves the same content update.',async row=>{
    const source=await create('blank-note-control');
    const before=await read(source.id);
    const body={expected_version:before.version,path:before.documents[0].path,content:'# Revised shipping notes'};
    const bad=await put(source.id,{...body,note:'   '});
    const after=await read(source.id);
    row.actual={status:bad.status,code:bad.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(after)};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',unchanged:true});
    assert.equal((await put(source.id,body)).status,200);
    assert.equal((await read(source.id)).documents[0].content,body.content);
  });
  await goal('engine-http-knowledge-archived-source-keeps-readable-history',catalog+':172-181,230-252; '+docs+':198-215',
    'Archiving a knowledge source leaves its saved document readable by its original ID.',async row=>{
    const source=await create('archive-readable-control');
    const before=await read(source.id);
    await ok(route+'/'+source.id,{...editor,method:'PATCH',body:{status:'inactive'}});
    const detail=await ok(route+'/'+source.id,reader);
    const after=await read(source.id);
    row.actual={before:source.status,after:detail.status,same:JSON.stringify(before.documents)===JSON.stringify(after.documents),id:after.knowledge_source_id};
    assert.deepEqual(row.actual,{before:'active',after:'inactive',same:true,id:source.id});
  });
  await goal('engine-http-knowledge-renaming-keeps-document-version',catalog+':230-252; '+docs+':173-180',
    'Updating the source display name does not replace its editable document version.',async row=>{
    const source=await create('renamed-document-control');
    const before=await read(source.id), name='Inventory Zürich 東京';
    await ok(route+'/'+source.id,{...editor,method:'PATCH',body:{name}});
    const after=await read(source.id), detail=await ok(route+'/'+source.id,reader);
    row.actual={name:detail.name,stable:after.version===before.version,same:JSON.stringify(before.documents)===JSON.stringify(after.documents)};
    assert.notEqual(source.name,name);
    assert.deepEqual(row.actual,{name,stable:true,same:true});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
