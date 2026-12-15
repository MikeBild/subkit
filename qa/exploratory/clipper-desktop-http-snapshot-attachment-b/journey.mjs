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
  const {goals,doc_proof}=JSON.parse(readFileSync(env.QA_RESULTS+'/reservation.json','utf8'));
  const check=(id,fn)=>goal(id,doc_proof[id],goals[id],fn);
  const files=async()=>(await ok('/v1/files?limit=100',reader)).items.map(x=>x.id).sort();
  const inbox=async()=>(await ok('/v1/intake/items?limit=100',reader)).items.map(x=>x.id).sort();
  const upload=(filename,bytes,extra={})=>api(route+'/file',{key:first.key,method:'POST',body:{
    filename,content_type:'text/plain',content_base64:Buffer.from(bytes).toString('base64'),
    captured_at:now(),client_request_id:randomUUID(),...extra}});
  const verdict=res=>[res.status,res.result?.code];
  await check('desktop-http-filename-boundary-without-partial-collection',async row=>{
    const name='É'.repeat(251)+'.txt', text='Synthetic luggage receipt for the Stockholm rail trip.';
    const before=await inbox();
    const bad=await upload('Z'+name,text);
    const middle=await inbox();
    const made=await file(name,'text/plain',text);
    const item=await reopen(made.id);
    row.actual={refusal:verdict(bad),unchanged:JSON.stringify(before)===JSON.stringify(middle),
      title:item.title,filename:item.original_snapshot.attachment.filename,bytes:(await download(item.attachment.file_id)).toString()};
    assert.deepEqual(row.actual.refusal,[400,'bad_request']);
    assert.deepEqual(middle,before);
    assert.equal(row.actual.title,name); assert.equal(row.actual.filename,name);assert.equal(row.actual.bytes,text);
  });
  await check('desktop-http-oversized-file-annotation-leaves-no-attachment',async row=>{
    const name='qa-overlong-note.txt',text='Synthetic depot handoff checklist.';
    const before=await Promise.all([inbox(),files()]);
    const bad=await upload(name,text,{note:'x'.repeat(20001)});
    const after=await Promise.all([inbox(),files()]);
    const good=await file(name,'text/plain',text,{note:'Korrigierte Notiz'});
    const item=await reopen(good.id);
    row.actual={refusal:verdict(bad),before,after,item:good.id,note:item.note,bytes:(await download(item.attachment.file_id)).toString()};
    assert.deepEqual(row.actual.refusal,[400,'bad_request']);
    assert.deepEqual(after,before);
    assert.equal(row.actual.note,'Korrigierte Notiz');assert.equal(row.actual.bytes,text);
  });
  await check('desktop-http-stale-attachment-edit-keeps-winner-and-original',async row=>{
    const text='Synthetic material list for community class.';
    const made=await file('qa-original-list.txt','text/plain',text);
    const baseline=await reopen(made.id);
    const winner=await patch(baseline,{title:'Revised material list · Zürich'});
    const denied=await api(route+'/'+made.id,{method:'PATCH',key:observer.key,body:{expected_version:baseline.version,title:'Stale title'}});
    const stored=await reopen(made.id);
    row.actual={refusal:verdict(denied),title:stored.title,version:stored.version,original:stored.original_snapshot.attachment,
      bytes:(await download(stored.attachment.file_id)).toString()};
    assert.deepEqual(row.actual.refusal,[409,'conflict']);
    assert.equal(stored.title,winner.title); assert.equal(stored.version,winner.version);
    assert.deepEqual(stored.original_snapshot.attachment,baseline.original_snapshot.attachment);
    assert.equal(row.actual.bytes,text);
  });
  await check('clipper-http-explicit-original-byline-survives-restored-capture',async row=>{
    const a=await clip('Restored station notice','Working account of the station hours','https://station.example.test/notice',
      {source_author:'Working compiler',original_snapshot:{origin:'restored_draft',source_author:'Marta Šimek'}});
    const stored=await reopen(a.id);
    row.actual={origin:stored.original_snapshot.origin,byline:stored.original_snapshot.source_author,submitted:'Working compiler'};
    assert.equal(row.actual.origin,'restored_draft');assert.equal(row.actual.byline,'Marta Šimek');
    assert.notEqual(row.actual.byline,row.actual.submitted);
  });
  await check('clipper-http-partial-snapshot-retains-inherited-publication-label',async row=>{
    const label='26. November 2026, 09:45 MEZ';
    const a=await clip('Updated reading room times','Condensed synthetic notice','https://library.example.test/reading-room',
      {published_at:label,original_snapshot:{origin:'restored_draft',title:'Original reading room bulletin'}});
    const stored=await reopen(a.id);
    row.actual={working:stored.title,original:stored.original_snapshot.title,label:stored.original_snapshot.published_at};
    assert.notEqual(row.actual.working,row.actual.original);
    assert.equal(row.actual.original,'Original reading room bulletin');assert.equal(row.actual.label,label);
  });
  await check('clipper-http-image-link-remains-text-without-inbox-attachment',async row=>{
    const control=await file('qa-link-control.txt','text/plain','Control file for the inventory observer.');
    const controlId=(await reopen(control.id)).attachment.file_id;
    const before=await files();
    const text='Map of the synthetic exhibit.\n\n![Gallery map](https://museum.example.test/map.png)';
    const a=await clip('Museum exhibition notes',text,'https://museum.example.test/exhibit-notes');
    const stored=await reopen(a.id);
    const after=await files();
    row.actual={body:stored.body,original:stored.original_snapshot.body,attachment:stored.attachment??null,before,after,controlId};
    assert.ok(before.includes(controlId));
    assert.equal(row.actual.body,text);assert.equal(row.actual.original,text);
    assert.equal(row.actual.attachment,null);assert.deepEqual(after,before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
