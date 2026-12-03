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
  const versions='apps/engine/src/api/operations/knowledge-version.ts';
  const history=(id,params={})=>ok(route+'/'+id+'/history?'+new URLSearchParams(params),reader);
  const version=(id,n)=>ok(route+'/'+id+'/history/'+n,reader);
  const restore=(id,n)=>api(route+'/'+id+'/restore/'+n,{...editor,method:'POST'});
  const text=async id=>(await read(id)).documents[0].content;
  async function edit(source,content,note,who=editor){
    const current=await read(source.id);
    const result=await put(source.id,{expected_version:current.version,path:current.documents[0].path,content,note},who);
    assert.equal(result.status,200);
    return result.result;
  }
  await goal('engine-http-knowledge-history-pages-preserve-total',versions+':89-123',
    'Newest-first pages preserve the full history total and a single current marker.',async row=>{
    const s=await create('paged-source-history');
    await edit(s,'# Second depot list','Second review');
    await edit(s,'# Third depot list','Third review');
    const result=await Promise.all([0,1,2,3].map(offset=>history(s.id,{offset,limit:1})));
    row.actual={versions:result.flatMap(x=>x.items.map(v=>v.version)),current:result.flatMap(x=>x.items.map(v=>v.current)),total:result.map(x=>x.total)};
    assert.deepEqual(row.actual,{versions:[3,2,1],current:[true,false,false],total:[3,3,3,3]});
    assert.equal((await version(s.id,3)).documents[0].content,await text(s.id));
  });
  await goal('engine-http-knowledge-history-note-identifies-editor',versions+':20-34,104-110',
    'A change note and its actual editor are visible on the new history row after a second person edits the source.',async row=>{
    const s=await create('history-editor-attribution');
    const note='Compte révisé à Zürich';
    await edit(s,'# Revised count',note,observerKey);
    const saved=(await history(s.id)).items[0];
    row.actual={note:saved.note,author:saved.author,current:saved.current};
    assert.deepEqual(row.actual,{note,author:{kind:'user',id:observer.id},current:true});
  });
  await goal('engine-http-knowledge-history-old-content-does-not-replace-current',versions+':126-143',
    'Reading an older knowledge document returns its original text without altering the current document.',async row=>{
    const s=await create('old-history-document');
    const original=await text(s.id), updated='# Latest Zürich version';
    await edit(s,updated,'Updated notes');
    const first=await version(s.id,1), newest=await version(s.id,2);
    row.actual={older:first.documents[0].content,latest:newest.documents[0].content,active:await text(s.id)};
    assert.deepEqual(row.actual,{older:original,latest:updated,active:updated});
  });
  await goal('engine-http-knowledge-restore-current-returns-conflict',versions+':149-181',
    'Restoring an already-current knowledge version is rejected and does not append a duplicate history row.',async row=>{
    const s=await create('restore-current-knowledge');
    await edit(s,'# Released details','Current update');
    const bad=await restore(s.id,2);
    row.actual={status:bad.status,code:bad.result?.code,reason:bad.result?.details?.reason,total:(await history(s.id)).total,current:await text(s.id)};
    assert.deepEqual(row.actual,{status:409,code:'conflict',reason:'version_already_current',total:2,current:'# Released details'});
    assert.equal((await restore(s.id,1)).status,200);
    assert.equal((await history(s.id)).total,3);
  });
  await goal('engine-http-knowledge-restore-missing-version-keeps-current',versions+':149-183',
    'A missing knowledge version cannot replace the current document or alter its retained history.',async row=>{
    const s=await create('restore-missing-knowledge');
    await edit(s,'# Retained current','Latest correction');
    const before=await history(s.id);
    const missing=await restore(s.id,90);
    row.actual={status:missing.status,code:missing.result?.code,history:JSON.stringify(before)===JSON.stringify(await history(s.id)),current:await text(s.id)};
    assert.deepEqual(row.actual,{status:404,code:'not_found',history:true,current:'# Retained current'});
    assert.equal((await restore(s.id,1)).status,200);
    assert.equal(await text(s.id),(await version(s.id,1)).documents[0].content);
  });
  await goal('engine-http-knowledge-undo-restore-reopens-newer-documents',versions+':149-184',
    'A restore can be undone by restoring the superseded revision, with both actions preserved in history.',async row=>{
    const s=await create('undo-knowledge-restore');
    const original=await text(s.id), revised='# Revised depot list';
    await edit(s,revised,'Rechecked stock');
    assert.equal((await restore(s.id,1)).status,200);
    const restored=await text(s.id);
    assert.equal((await restore(s.id,2)).status,200);
    const list=await history(s.id);
    row.actual={restored,undone:await text(s.id),versions:list.items.map(x=>x.version),notes:list.items.slice(0,2).map(x=>x.note)};
    assert.deepEqual(row.actual,{restored:original,undone:revised,versions:[4,3,2,1],notes:['restored from v2','restored from v1']});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
