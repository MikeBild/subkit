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
  await goal('desktop-http-correct-blank-note-title-before-any-item-is-created',schema+':122-141',
    'A whitespace-only create title is refused without creating a note; a corrected Unicode title creates one independently visible note.',async row=>{
    const before=await itemIds(),input={...baseBody(' \t ','A synthetic quick note'),category:'correct-title'};
    const refused=await post(input), refusedInventory=await itemIds();
    row.actual={status:refused.status,reason:refused.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(refusedInventory)};
    assert.equal(refused.status,400);assert.equal(refused.result?.code,'bad_request');assert.deepEqual(before,refusedInventory);
    const corrected=await capture({...input,title:'Résumé 東京'});
    const saved=await reopen(corrected.id),after=await category('correct-title');
    row.actual.recovered={title:saved.title,body:saved.body,count:after.length};
    assert.deepEqual(row.actual.recovered,{title:'Résumé 東京',body:input.body,count:1});
  });
  await goal('desktop-http-file-with-utf8-bom-keeps-original-bytes',
    'apps/engine/src/knowledge/intake-file.ts:32-66; apps/engine/src/api/operations/intake-files.ts:36-97',
    'The inbox renders UTF-8 text without a byte-order marker while the original downloadable attachment remains byte-identical.',async row=>{
    const text='Résumé — Tokyo 東京\n';
    const raw=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(text)]);
    const saved=await save(file('bom-localized.txt','text/plain',raw));
    const read=await reopen(saved.id);
    const data=await download(read.attachment.file_id);
    row.actual={text:read.body,exactBytes:data.equals(raw),size:read.attachment.size_bytes,prefix:data.subarray(0,3).toString('hex')};
    assert.deepEqual(row.actual,{text,exactBytes:true,size:raw.length,prefix:'efbbbf'});
  });
  await goal('desktop-http-independent-note-edits-do-not-conflict',intake+':540-582',
    'Optimistic versions are per note: edits to different notes from two identities succeed concurrently without mixing their working copies.',async row=>{
    const a=await capture({...baseBody('Desk note A','Original A'),category:'parallel-notes',independent_note:true});
    const b=await capture({...baseBody('Desk note B','Original B'),category:'parallel-notes',independent_note:true});
    const second=(await reopen(b.id));
    const [x,y]=await Promise.all([edit(a,{body:'Revision α'}),edit(second,{body:'Revision β'},observer.key)]);
    const afterA=await reopen(a.id),afterB=await ok(route+'/'+b.id,{key:first.key});
    row.actual={codes:[x.status,y.status],bodies:[afterA.body,afterB.body],
      versions:[afterA.version,afterB.version],original:[afterA.original_snapshot.body,afterB.original_snapshot.body]};
    assert.deepEqual(row.actual.codes,[200,200]);
    assert.deepEqual(row.actual.bodies,['Revision α','Revision β']);
    assert.deepEqual(row.actual.versions,[a.version+1,b.version+1]);
    assert.deepEqual(row.actual.original,['Original A','Original B']);
  });
  await goal('clipper-http-recapture-keeps-original-category-despite-new-selection',ref+':103-120; apps/engine/src/knowledge/intake.ts:170-235',
    'When an open page is clipped again, an alternate category choice neither moves that open item nor creates a second inbox item.',async row=>{
    const original=await clip('Original article','original-collection','category-test');
    const again=await clip('Second source observation','different-collection','category-test');
    const read=await reopen(original.id);
    const originalItems=await category('original-collection'),different=await category('different-collection');
    row.actual={same:original.id===again.id,category:read.category,originalCount:originalItems.length,
      differentCount:different.length,evidenceCount:read.evidence_total};
    assert.deepEqual(row.actual,{same:true,category:'original-collection',originalCount:1,differentCount:0,evidenceCount:1});
  });
  await goal('clipper-http-evidence-returns-newest-capture-not-last-received',intake+':470-487; apps/engine/src/knowledge/intake-session.ts:310-333',
    'The clip detail reports newer capture timestamps first even if the earlier capture was received last.',async row=>{
    const original=await clip('Original dated article','date-evidence','evidence-order','2026-11-10T00:00:00Z');
    const recentAt='2026-11-19T02:15:00.000Z',olderAt='2026-11-12T01:15:00.000Z';
    const firstAgain=await clip('A later capture','date-evidence','evidence-order',recentAt);
    const secondAgain=await clip('A delayed earlier capture','date-evidence','evidence-order',olderAt);
    const read=await reopen(original.id);
    row.actual={same:firstAgain.id===original.id&&secondAgain.id===original.id,total:read.evidence_total,
      captures:read.evidence.map(e=>e.captured_at)};
    assert.equal(row.actual.same,true);assert.equal(row.actual.total,2);assert.deepEqual(row.actual.captures,[recentAt,olderAt]);
  });
  await goal('clipper-http-edited-inbox-item-moves-to-top-without-changing-capture-date',intake+':338-354,545-581; apps/engine/src/knowledge/intake.ts:287-313',
    'The reopened inbox orders the last-edited clip first but preserves its immutable capture timestamp.',async row=>{
    const firstAt='2026-10-03T09:15:00.000Z',secondAt='2026-10-05T11:20:00.000Z';
    const a=await capture({...baseBody('Greenhouse orchids','Vanilla cultivation in volcanic soil.'),category:'sort-inbox',
      source_url:'https://orchid.example.test/botany',captured_at:firstAt});
    const b=await capture({...baseBody('Aircraft fuel gauges','Calibration procedure for the hydraulic instruments.'),category:'sort-inbox',
      source_url:'https://aviation.example.test/calibration',captured_at:secondAt});
    if(a.id===b.id) throw new Error('Two independently collected clips are required to test ordering');
    const before=(await category('sort-inbox')).map(x=>x.id);
    const edited=await edit(a,{title:'Earlier reading — edited'});
    const after=await category('sort-inbox');
    const read=await reopen(a.id);
    row.actual={before,after:after.map(x=>x.id),status:edited.status,title:read.title,capturedAt:read.original_snapshot.captured_at};
    assert.deepEqual(before,[b.id,a.id]);assert.deepEqual(row.actual.after,[a.id,b.id]);
    assert.equal(edited.status,200);assert.equal(read.title,'Earlier reading — edited');assert.equal(row.actual.capturedAt,firstAt);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
