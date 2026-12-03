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


  const create = (title, body, category, extra = {}) => ok(route, {method:'POST',key:first.key,
    body:{...baseBody(title,body),category,...extra}},201);
  const clip = (title, body, category, slug, extra = {}) => create(title,body,category,
    {source_url:'https://source.example.test/'+slug,...extra});
  const change = (item, fields) => api(route+'/'+item.id,{method:'PATCH',key:first.key,
    body:{expected_version:item.version,...fields}});
  const changed = async (item, fields) => {
    const receipt = await change(item,fields);
    if (receipt.status !== 200) throw new Error('Fixture update returned '+receipt.status+' '+receipt.result?.code);
    return receipt.result;
  };
  const inventory = async params => (await ok(route+'?'+new URLSearchParams(params),reader)).items;
  const ids = items => items.map(item=>item.id).sort();
  const selected = ({id,title,body,note,state,version,original_snapshot}) =>
    ({id,title,body,note,state,version,original_snapshot});
  const representation = 'apps/engine/src/api/operations/intake-representation.ts';
  const guide = 'apps/engine/src/http/reference/web-clipper.en.md';

  await goal('clipper-http-recapture-keeps-manual-working-copy-and-adds-source-evidence',
    guide+':103-123; apps/engine/src/api/operations/intake.ts:470-502',
    'A fresh collection of the same open source keeps its existing item and edited working copy, and increments its evidence with a new source capture.',async row=>{
    const category='qa-edit-recapture';
    const a=await clip('Original clipping','Original synthetic article',category,'working-recapture');
    await changed(a,{title:'Working edit',body:'Curator revision'});
    const before=await reopen(a.id);
    const retry=await clip('Later article title','New synthetic capture excerpt',category,'working-recapture');
    const after=await reopen(a.id);
    const control=await clip('Sibling source','Independent page supplies a positive control',category,'sibling-recapture');
    row.actual={first:a.id,retry:retry.id,control:control.id,inventory:ids(await inventory({category})),
      before:selected(before),after:selected(after),evidenceTotals:[before.evidence_total,after.evidence_total],
      excerpts:after.evidence.map(e=>e.excerpt)};
    assert.equal(retry.id,a.id);
    assert.notEqual(control.id,a.id);
    assert.deepEqual(row.actual.inventory,[a.id,control.id].sort());
    assert.equal(after.title,'Working edit');
    assert.equal(after.body,'Curator revision');
    assert.deepEqual(after.original_snapshot,before.original_snapshot);
    assert.equal(after.evidence_total,before.evidence_total+1);
    assert.ok(row.actual.excerpts.some(e=>e.includes('New synthetic capture excerpt')));
  });

  await goal('clipper-http-clear-annotation-without-replacing-source-or-body',
    guide+':105-111; '+representation+':157-175',
    'An explicit empty note clears only the working annotation and persists an unchanged source snapshot and article body.',async row=>{
    const a=await clip('Annotation cleanup','Preserved article','qa-annotation-clear','clear-note',{note:'Temporary annotation'});
    const before=await reopen(a.id);
    const saved=await changed(a,{note:''});
    const after=await reopen(a.id);
    row.actual={before:selected(before),after:selected(after),savedVersion:saved.version};
    assert.equal(before.note,'Temporary annotation');
    assert.equal(after.note,'');
    assert.equal(after.body,before.body);
    assert.deepEqual(after.original_snapshot,before.original_snapshot);
    assert.equal(after.version,before.version+1);
    assert.equal(after.version,saved.version);
  });

  await goal('clipper-http-ordinary-update-cannot-admit-capture',
    guide+':118-125; '+representation+':157-175',
    'An ordinary edit cannot jump to admitted. It returns 400 bad_request, preserves the clip, and accepts a subsequent reviewing edit.',async row=>{
    const a=await clip('Awaiting human review','Draft source remains unchanged','qa-admit-state','admit-boundary');
    const before=await reopen(a.id);
    const refused=await change(a,{state:'admitted'});
    const unchanged=await reopen(a.id);
    const accepted=await changed(a,{state:'reviewing'});
    const after=await reopen(accepted.id);
    row.actual={rejected:{http:refused.status,code:refused.result?.code},
      before:selected(before),afterRefusal:selected(unchanged),afterValidUpdate:selected(after),
      target:[after.admitted_target_kind,after.admitted_target_id]};
    assert.deepEqual(row.actual.rejected,{http:400,code:'bad_request'});
    assert.deepEqual(row.actual.afterRefusal,row.actual.before);
    assert.equal(after.state,'reviewing');
    assert.equal(after.version,before.version+1);
    assert.deepEqual(row.actual.target,[null,null]);
  });

  await goal('desktop-http-empty-note-patch-does-not-increment-version',
    representation+':157-175',
    'A version-only quick-note update is rejected without changing its version. A real edit with that same version succeeds.',async row=>{
    const a=await create('Versioned quick note','Original quick note','qa-version-only');
    const before=await reopen(a.id);
    const refused=await change(a,{});
    const retained=await reopen(a.id);
    const accepted=await changed(a,{title:'Explicit edit'});
    const after=await reopen(accepted.id);
    row.actual={rejected:{http:refused.status,code:refused.result?.code},before:selected(before),
      retained:selected(retained),after:selected(after)};
    assert.deepEqual(row.actual.rejected,{http:400,code:'bad_request'});
    assert.deepEqual(row.actual.retained,row.actual.before);
    assert.equal(after.title,'Explicit edit');
    assert.equal(after.version,before.version+1);
  });

  await goal('desktop-http-trims-localized-quick-note-title-only',
    representation+':123-138',
    'Saving a localized quick note trims outer title whitespace while storing the note body and its original body verbatim.',async row=>{
    const body='  Première ligne\n\n  東京\n';
    const a=await create('  Réunion – 東京  ',body,'qa-localized-note');
    const saved=await reopen(a.id);
    row.actual=selected(saved);
    assert.equal(saved.title,'Réunion – 東京');
    assert.equal(saved.original_snapshot.title,saved.title);
    assert.equal(saved.body,body);
    assert.equal(saved.original_snapshot.body,body);
  });

  await goal('desktop-http-return-note-from-review-to-collected',
    representation+':157-175; apps/engine/src/api/operations/intake.ts:61-70',
    'Returning a reviewing note to collected keeps its ID and original snapshot and removes it from the reviewing list.',async row=>{
    const category='qa-review-return';
    const a=await create('Return this note','Keep its original material',category);
    const control=await create('Review stays open','Control stays in review',category);
    await changed(control,{state:'reviewing'});
    const review=await changed(a,{state:'reviewing'});
    const before=await reopen(a.id);
    const from=ids(await inventory({category,state:'reviewing'}));
    await changed(review,{state:'collected'});
    const after=await reopen(a.id);
    row.actual={before:selected(before),after:selected(after),beforeReview:from,
      afterReview:ids(await inventory({category,state:'reviewing'})),
      collected:ids(await inventory({category,state:'collected'})),control:control.id};
    assert.deepEqual(from,[a.id,control.id].sort());
    assert.equal(after.id,before.id);
    assert.deepEqual(after.original_snapshot,before.original_snapshot);
    assert.equal(after.state,'collected');
    assert.deepEqual(row.actual.afterReview,[control.id]);
    assert.deepEqual(row.actual.collected,[a.id]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
