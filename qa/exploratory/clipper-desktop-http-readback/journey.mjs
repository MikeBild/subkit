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
  const clip=(title,category,slug)=>collect(title,category,{source_url:'https://source.example.test/'+slug});
  const send=body=>ok(route,{method:'POST',key:first.key,body},201);
  await goal('clipper-http-retry-absorbed-capture-keeps-one-evidence-entry',
    'apps/engine/src/http/reference/web-clipper.en.md:106-111; apps/engine/src/knowledge/tests/intake.dedupe.test.ts:93-119',
    'Retrying a second capture absorbed by an open clip does not append the same evidence twice.',async row=>{
    const source_url='https://example.test/absorbed-retry';
    const original=await send({...baseBody('Synthetic orchid inventory','Orchid greenhouse annual count'),source_url});
    const body={...baseBody('Field visit memo','Additional observations from synthetic field work'),source_url};
    const captured=await send(body);
    const before=await reopen(original.id);
    const retry=await send(body);
    const after=await reopen(original.id);
    row.actual={original:original.id,captured:captured.id,retry:retry.id,totals:[before.evidence_total,after.evidence_total]};
    assert.equal(captured.id,original.id);
    assert.equal(retry.id,original.id);
    assert.deepEqual(row.actual.totals,[1,1]);
    assert.deepEqual(after.evidence,before.evidence);
  });
  await goal('clipper-http-reopen-shows-bounded-evidence-with-full-count',
    'apps/engine/src/api/operations/intake-representation.ts:70-87 and intake.ts:475-503',
    'Reopening a heavily recaptured page returns at most 20 evidence entries but counts all 21.',async row=>{
    const source_url='https://example.test/bounded-evidence';
    const original=await send({...baseBody('Synthetic municipal register','Original register item'),source_url});
    const returned=[];
    for(let i=1;i<=21;i++) returned.push((await send({...baseBody('Register revisit '+i,'Synthetic observation '+i),source_url})).id);
    const detail=await reopen(original.id);
    row.actual={ids:[...new Set(returned)],original:original.id,total:detail.evidence_total,returned:detail.evidence?.length};
    assert.deepEqual(row.actual.ids,[original.id]);
    assert.equal(row.actual.total,21);
    assert.equal(row.actual.returned,20);
  });
  await goal('clipper-http-update-check-reads-version-without-account',
    'apps/engine/src/http/reference/web-clipper.en.md:69-74; apps/clipper/src/update.ts:5',
    'A fresh Clipper update check can read the running Engine version without an account or API key.',async row=>{
    const path='/.well-known/service-descriptor.json';
    const expected=JSON.parse(readFileSync(env.QA_RESULTS+'/release.json','utf8')).tag.replace(/^v/,'');
    const anonymous=await api(path,{headers:{'cache-control':'no-cache','user-agent':'Synthetic Clipper update check'}});
    const independent=await ok(path,reader);
    row.actual={status:anonymous.status,version:anonymous.result?.version,independent:independent.version,expected};
    assert.equal(anonymous.status,200);
    assert.equal(row.actual.version,expected);
    assert.equal(row.actual.independent,expected);
  });
  await goal('desktop-http-mention-address-is-null-for-quick-note',
    'packages/cli-core/src/engine-api/openapi.json:75395-75495; apps/engine/src/api/operations/intake.ts:420-434',
    'Quick-note references have a null source address, unlike clipped-page references.',async row=>{
    const a=await send({...baseBody('Synthetic tram reminder','Renew the tram timetable on Tuesday')});
    const source_url='https://example.test/synthetic-travel-guide';
    const b=await send({...baseBody('Synthetic travel guide','Ideas for a footpath across the hills'),source_url});
    const mention=async id=>(await ok(route+'/mentions?'+new URLSearchParams({id}),reader)).items[0];
    const quick=await mention(a.id), page=await mention(b.id);
    row.actual={quick:{id:quick?.id,url:quick?.source_url},page:{id:page?.id,url:page?.source_url}};
    assert.deepEqual(row.actual.quick,{id:a.id,url:null});
    assert.deepEqual(row.actual.page,{id:b.id,url:source_url});
  });
  await goal('desktop-http-rename-at-title-limit-preserves-original',
    'apps/engine/src/api/operations/intake-representation.ts:156-168 and packages/cli-core/src/engine-api/openapi.json:75617-75667',
    'Renaming an existing quick note to exactly 1000 characters preserves its original title.',async row=>{
    const title='Original quick note title';
    const a=await send(baseBody(title,'Synthetic bicycle repair checklist'));
    const newTitle='x'.repeat(999)+'z';
    await patch(a,{title:newTitle});
    const stored=await reopen(a.id);
    row.actual={length:stored.title.length,first:stored.title[0],last:stored.title.at(-1),original:stored.original_snapshot.title};
    assert.equal(stored.title,newTitle);
    assert.equal(row.actual.original,title);
  });
  await goal('desktop-http-annotation-at-edit-limit-keeps-quick-note-body',
    'apps/engine/src/api/operations/intake-representation.ts:156-168 and packages/cli-core/src/engine-api/openapi.json:75617-75667',
    'Saving a 20000-character annotation on a quick note preserves both the working and original body.',async row=>{
    const body='Synthetic book sale supplies: spare signs and reusable bags.';
    const a=await send(baseBody('Synthetic book sale list',body));
    const note='r'.repeat(19999)+'s';
    await patch(a,{note});
    const stored=await reopen(a.id);
    row.actual={annotationLength:stored.note.length,last:stored.note.at(-1),working:stored.body,original:stored.original_snapshot.body};
    assert.equal(stored.note,note);
    assert.equal(stored.body,body);
    assert.equal(stored.original_snapshot.body,body);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
