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
  await goal('engine-http-knowledge-chunk-ceiling-refuses-201-and-recovers',docs+':93-118,131-169',
    'A limit above 200 returns a bad request, and the maximum accepted limit reopens the same persisted chunks.',async row=>{
    const control=await chunks(knowledge.id);
    const rejected=await api(route+'/'+knowledge.id+'/chunks?limit=201',editor), recovered=await chunks(knowledge.id,{limit:200});
    row.actual={rejected:[rejected.status,rejected.result?.code],control:control.chunk_count,
      before:control.items.map(x=>x.ordinal),after:recovered.items.map(x=>x.ordinal)};
    assert.deepEqual(row.actual.rejected,[400,'bad_request']);assert.ok(control.items.length>0);assert.deepEqual(recovered,control);
  });
  await goal('engine-http-knowledge-chunk-offset-beyond-end-retains-source-total',docs+':93-118,131-169',
    'An offset past the last chunk returns an empty page, with the same source identity and full chunk count.',async row=>{
    const all=await chunks(knowledge.id), past=await chunks(knowledge.id,{offset:all.chunk_count+10});
    row.actual={before:all.chunk_count,after:past.chunk_count,source:past.knowledge_source_id,returned:past.items.length,controlCount:all.items.length};
    assert.ok(all.items.length>0);assert.equal(past.knowledge_source_id,knowledge.id);
    assert.equal(past.chunk_count,all.chunk_count);assert.deepEqual(past.items,[]);
  });
  await goal('engine-http-knowledge-chunk-path-distinguishes-localized-filenames',docs+':93-118,131-169',
    'The exact localized path containing a literal plus sign returns only that document, not a similarly named sibling.',async row=>{
    const path='/Zürich + 東京.md', neighbor='/Zürich 東京.md';
    const all=await chunks(knowledge.id), focus=await chunks(knowledge.id,{path});
    row.actual={all:all.items.map(x=>x.path),selected:focus.items.map(x=>x.path),selectedText:focus.items.map(x=>x.content)};
    assert.ok(row.actual.all.includes(path));assert.ok(row.actual.all.includes(neighbor));assert.ok(focus.items.length>0);
    assert.ok(focus.items.every(x=>x.path===path));assert.ok(focus.items.some(x=>x.content.includes('winter')));
    assert.ok(!focus.items.some(x=>x.content.includes('summer')));
  });
  await goal('engine-http-knowledge-replace-one-document-keeps-sibling',docs+':173-189,223-273',
    'Replacing a selected Markdown document changes its version and content without rewriting a colocated sibling.',async row=>{
    const fixture=await bundle('replace-one-document',[{path:'/a.md',content:'# Old A\n\nFixture feature A.'},{path:'/b.md',content:'# Stable B\n\nFixture feature B.'}]);
    const before=await read(fixture.id);
    const content='# Updated A\n\nRévision pour Genève.';
    const changed=await put(fixture.id,{expected_version:before.version,path:'/a.md',content}), after=await read(fixture.id);
    const files=x=>Object.fromEntries(x.documents.map(doc=>[doc.path,doc.content]));
    row.actual={status:changed.status,changedVersion:after.version!==before.version,after:files(after),before:files(before)};
    assert.equal(changed.status,200);assert.equal(row.actual.changedVersion,true);
    assert.deepEqual(files(after),{...files(before),'/a.md':content});assert.equal(after.knowledge_source_id,fixture.id);
  });
  await goal('engine-http-knowledge-stale-document-editor-refreshes-before-retry',docs+':182-189,223-273',
    'The stale editor receives a version conflict with no change, then can resubmit explicitly using the refreshed version.',async row=>{
    const fixture=await create('stale-editor-control');
    const before=await read(fixture.id), path=before.documents[0].path;
    const firstText='# Save from editor one\n\nKeep until a deliberate retry.';
    const secondText='# Save from editor two\n\nRetry with fresh version.';
    const firstResult=await put(fixture.id,{expected_version:before.version,path,content:firstText});
    const stale=await put(fixture.id,{expected_version:before.version,path,content:secondText},observerKey);
    const afterStale=await ok(route+'/'+fixture.id+'/content',editor);
    const retry=await put(fixture.id,{expected_version:afterStale.version,path,content:secondText},observerKey);
    const after=await ok(route+'/'+fixture.id+'/content',editor);
    row.actual={first:firstResult.status,refused:[stale.status,stale.result?.code],afterConflict:afterStale.documents[0].content,
      retry:retry.status,afterRetry:after.documents[0].content,versionChanged:after.version!==afterStale.version};
    assert.equal(firstResult.status,200);assert.deepEqual(row.actual.refused,[409,'conflict']);
    assert.equal(row.actual.afterConflict,firstText);assert.equal(retry.status,200);
    assert.equal(row.actual.afterRetry,secondText);assert.equal(row.actual.versionChanged,true);
  });
  await goal('engine-http-knowledge-catalog-intersects-status-scope-and-category',catalog+':45-73,119-141',
    'Filtering by category, scope and status covers their intersection while a separate control matches each omitted filter.',async row=>{
    const category='knowledge-intersection';
    const target=await create('wanted-in-intersection',{category});
    const closed=await create('inactive-in-intersection',{category});
    await ok(route+'/'+closed.id,{...editor,method:'PATCH',body:{status:'inactive'}});
    const other=await create('other-knowledge-category',{category:'knowledge-other'});
    const wf=await ok('/v1/workflows',{...editor,method:'POST',body:{slug:'knowledge-scope-workflow',name:'Scope control',
      trigger:{kind:'request'},steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}]}},201);
    const bound=await create('workflow-in-intersection',{category,scope:'workflow',workflow_id:wf.id});
    const known=new Set([target.id,closed.id,other.id,bound.id]);
    const ids=async p=>(await ok(route+'?'+new URLSearchParams(p),reader)).items.map(x=>x.id).filter(x=>known.has(x)).sort();
    row.actual={intersection:await ids({category,scope:'global',status:'active'}),allStatus:await ids({category,scope:'global'}),
      allScopes:await ids({category,status:'active'}),allCategories:await ids({scope:'global',status:'active'})};
    assert.deepEqual(row.actual,{intersection:[target.id],allStatus:[target.id,closed.id].sort(),
      allScopes:[target.id,bound.id].sort(),allCategories:[target.id,other.id].sort()});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
