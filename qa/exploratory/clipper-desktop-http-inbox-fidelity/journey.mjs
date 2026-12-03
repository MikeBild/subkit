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
  await goal('clipper-http-repeat-identical-capture-reuses-item',
    'packages/cli-core/src/engine-api/openapi.json:75350-75391',
    'A retry of the same capture returns its original ID without a second entry.',async row=>{
    const category='qa-replay';
    const body={...baseBody('Synthetic page','Synthetic body'),category,source_url:'https://source.example.test/retry'};
    const a=await ok(route,{method:'POST',body,key:first.key},201);
    const b=await ok(route,{method:'POST',body,key:first.key},201);
    row.actual={first:a.id,retry:b.id,list:ids(await ok(query({category}),reader)),versions:[a.version,b.version]};
    assert.equal(b.id,a.id);
    assert.equal(b.version,a.version);
    assert.deepEqual(row.actual.list,[a.id]);
  });
  await goal('desktop-http-identical-notes-keep-separate-request-ids',
    'packages/cli-core/src/engine-api/openapi.json:75350-75391',
    'Two intentional saves of the same quick note with fresh request IDs remain separate.',async row=>{
    const a=await collect('Intentional duplicate note','qa-separate-notes');
    const b=await collect('Intentional duplicate note','qa-separate-notes');
    const list=await ok(query({category:a.category,origin:'note'}),reader);
    row.actual={list:ids(list),ids:[a.id,b.id],requestIds:list.items.map(x=>x.client_request_id)};
    assert.notEqual(a.id,b.id);
    assert.deepEqual(ids(list),[a.id,b.id].sort());
    assert.equal(new Set(row.actual.requestIds).size,2);
  });
  await goal('clipper-http-review-state-filter-isolates-current-work',
    'packages/cli-core/src/engine-api/openapi.json:75280-75330,75617-75667',
    'A reviewing-only inbox excludes pending and discarded clips in the same category.',async row=>{
    const category='qa-review-filter';
    const a=await clip('Pending reference',category,'pending');
    const b=await clip('In review reference',category,'reviewing');
    const c=await clip('Dropped reference',category,'discarded');
    await patch(b,{state:'reviewing'});
    await patch(c,{state:'discarded'});
    const all=await ok(query({category}),reader);
    const selected=await ok(query({category,state:'reviewing'}),reader);
    row.actual={all:ids(all),reviewing:ids(selected),totals:[all.total,selected.total]};
    assert.deepEqual(ids(all),[a.id,b.id,c.id].sort());
    assert.deepEqual(ids(selected),[b.id]);
    assert.deepEqual(row.actual.totals,[3,1]);
  });
  await goal('desktop-http-mention-search-returns-all-matching-titles',
    'packages/cli-core/src/engine-api/openapi.json:75395-75495',
    'A shared term in multiple quick-note titles returns every matching reference.',async row=>{
    const a=await collect('Before Blue Finch','qa-mentions-a');
    const b=await collect('Blue Finch after','qa-mentions-b');
    const c=await collect('Unrelated sparrow','qa-mentions-a');
    const found=await ok(route+'/mentions?'+new URLSearchParams({q:'Blue Finch'}),reader);
    row.actual={matches:found.items.map(x=>[x.id,x.title,x.category]),other:c.id};
    assert.deepEqual(ids(found),[a.id,b.id].sort());
    assert.deepEqual(found.items.map(x=>x.category).sort(),['qa-mentions-a','qa-mentions-b']);
  });
  await goal('clipper-http-source-group-survives-working-title-edit',
    'packages/cli-core/src/engine-api/openapi.json:75617-75667',
    'Renaming a saved clip preserves its source-site group in the independently loaded inbox.',async row=>{
    const a=await clip('Original label','qa-group-edit','edit');
    const before=await reopen(a.id);
    await patch(a,{title:'New working label'});
    const after=(await ok(query({category:a.category}),reader)).items.find(x=>x.id===a.id);
    row.actual={before:before.group_key,after:after?.group_key,title:after?.title,original:after?.original_snapshot.title};
    assert.equal(after?.title,'New working label');
    assert.equal(before.group_key,'site:source.example.test');
    assert.equal(after?.group_key,before.group_key);
    assert.equal(after?.original_snapshot.title,'Original label');
  });
  await goal('desktop-http-multiline-note-preserves-indentation',
    'packages/cli-core/src/engine-api/openapi.json:75350-75391',
    'A reopened quick note preserves internal blank lines and indentation.',async row=>{
    const fixture='Synthetic checklist\n\n  First detail\n    Nested detail\nFinal detail';
    const a=await ok(route,{method:'POST',key:first.key,body:{...baseBody('Synthetic checklist',fixture),category:'qa-note-format'}},201);
    const stored=await reopen(a.id);
    row.actual={workingBody:stored.body,originalBody:stored.original_snapshot.body};
    assert.equal(stored.body,fixture);
    assert.equal(stored.original_snapshot.body,fixture);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
