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
  await goal('clipper-http-groups-distinct-pages-by-source-host',
    'apps/engine/src/api/operations/intake-representation.ts:59-65; apps/engine/src/http/reference/web-clipper.en.md:125-136',
    'Different pages from one host remain separate inbox items with a shared source group, unlike a page from another host.',async row=>{
    const a=await clip('Museum calendar','List of afternoon workshops','https://museum.example.test/calendar');
    const b=await clip('Collection index','Printed atlas and maps catalog','https://museum.example.test/maps');
    const c=await clip('Music program','Quartet rehearsal plan','https://school.example.test/calendar');
    const selected=await Promise.all([a,b,c].map(x=>reopen(x.id)));
    row.actual={ids:selected.map(x=>x.id),groups:selected.map(x=>x.group_key)};
    assert.equal(new Set(row.actual.ids).size,3);
    assert.deepEqual(row.actual.groups,['site:museum.example.test','site:museum.example.test','site:school.example.test']);
  });
  await goal('clipper-http-recapture-evidence-attributes-second-collector',
    'apps/engine/src/api/operations/intake-representation.ts:46-54,70-80; apps/engine/src/http/reference/web-clipper.en.md:113-117',
    'When a second collector recaptures a shared source, the first collector remains on the item and the evidence names the second collector.',async row=>{
    const url='https://garden.example.test/attribution';
    const a=await clip('Garden layout','Orchard layout on paper',url);
    const b=await ok(route,{method:'POST',key:observer.key,body:{...baseBody('Late visit notes','Inventory of winter seeds'),source_url:url}},201);
    const third=await identity('independent-provenance');
    const stored=await ok(route+'/'+a.id,{key:third.key});
    row.actual={same:a.id===b.id,collector:stored.collected_by,evidence:stored.evidence.map(x=>x.recorded_by),total:stored.evidence_total};
    assert.equal(row.actual.same,true);
    assert.deepEqual(row.actual.collector,{kind:'user',id:first.id});
    assert.deepEqual(row.actual.evidence,[{kind:'user',id:observer.id}]);
    assert.equal(row.actual.total,1);
  });
  await goal('clipper-http-recapture-keeps-open-review-state',
    'apps/engine/src/http/reference/web-clipper.en.md:113-122; apps/engine/src/api/operations/intake.ts:420-434',
    'Recapturing a page during an open review adds source evidence without restarting or discarding the review.',async row=>{
    const url='https://library.example.test/reading-room';
    const a=await clip('Original reading room guide','Where to find current reference books',url);
    await patch(a,{state:'reviewing'});
    const before=await reopen(a.id);
    const again=await clip('Follow-up room visit','New notes about the desk opening hours',url);
    const after=await reopen(a.id);
    row.actual={states:[before.state,after.state],same:a.id===again.id,evidence:[before.evidence_total,after.evidence_total]};
    assert.equal(row.actual.same,true);
    assert.deepEqual(row.actual.states,['reviewing','reviewing']);
    assert.deepEqual(row.actual.evidence,[0,1]);
  });
  await goal('desktop-http-text-quick-note-does-not-create-attachment',
    'apps/engine/src/api/operations/intake-representation.ts:55-58,125-138',
    'A text-only quick note is readable in the inbox but advertises no downloadable file attachment.',async row=>{
    const text='Synthetic planning memo with a printable inventory.';
    const a=await send(baseBody('Synthetic planning memo',text));
    const stored=await reopen(a.id);
    const list=await ok(query({origin:'note'}),reader);
    const listed=list.items.find(x=>x.id===a.id);
    row.actual={origin:stored.original_snapshot.origin,attachment:stored.attachment,listedAttachment:listed?.attachment,body:stored.body};
    assert.deepEqual(row.actual,{origin:'note',attachment:null,listedAttachment:null,body:text});
  });
  await goal('desktop-http-quick-note-reset-default-applies-inbox',
    'apps/engine/src/api/operations/intake.ts:272-323; packages/cli-core/src/engine-api/openapi.json:75220-75274',
    'Returning a personal default to Inbox makes the next uncategorized quick note land there and leaves the earlier note in its category.',async row=>{
    const path='/v1/intake/default-category';
    const key={key:first.key};
    const initial=await ok(path,key);
    const select=category=>ok(path,{...key,method:'PATCH',body:{category}});
    await select('qa-note-custom-default');
    const a=await send(baseBody('Workshop checklist','Synthetic soldering workshop equipment'));
    await select(initial.category);
    const b=await send(baseBody('Community route plan','Synthetic route from station to library'));
    row.actual={initial:initial.category,earlier:(await reopen(a.id)).category,next:(await reopen(b.id)).category,preference:(await ok(path,key)).category};
    assert.equal(row.actual.initial,'inbox');
    assert.equal(row.actual.earlier,'qa-note-custom-default');
    assert.equal(row.actual.next,'inbox');
    assert.equal(row.actual.preference,'inbox');
  });
  await goal('clipper-http-evidence-time-preserves-fractional-offset-instant',
    'apps/engine/src/api/intake-schemas.ts:11-14; apps/engine/src/api/operations/intake-representation.ts:70-80',
    'Evidence from a recapture preserves the full captured instant including milliseconds when submitted with a UTC offset.',async row=>{
    const url='https://science.example.test/observations';
    const a=await clip('Initial source observation','Synthetic tree survey record',url,{captured_at:'2026-10-23T11:00:00.000Z'});
    const b=await clip('A second source observation','Synthetic water level note',url,{captured_at:'2026-10-24T09:50:03.125+05:45'});
    const stored=await reopen(a.id);
    row.actual={same:a.id===b.id,original:stored.original_snapshot.captured_at,timestamps:stored.evidence.map(x=>x.captured_at)};
    assert.equal(row.actual.same,true);
    assert.equal(row.actual.original,'2026-10-23T11:00:00.000Z');
    assert.deepEqual(row.actual.timestamps,['2026-10-24T04:05:03.125Z']);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
