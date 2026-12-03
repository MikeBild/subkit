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

  const filter=async params=>(await ok(route+'?'+new URLSearchParams(params),reader)).items.map(item=>item.id).sort();
  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  await goal('clipper-http-collected-filter-excludes-discarded-in-same-category',
    'apps/engine/src/api/operations/intake.ts:61-70,337-346; apps/engine/src/http/reference/collect-ideas-and-turn-them-into-knowledge-or-skills.en.md:51-60',
    'Combining a category and collected state returns only matching clips after one peer is discarded.',async row=>{
    const category='qa-state-intersection';
    async function capture(label,category) {
      return ok(route,{key:first.key,method:'POST',body:{...baseBody(label,'Synthetic material for '+label),
        category,source_url:'https://fixture.example.test/'+label}},201);
    }
    const target=await capture('warehouse',category);
    const removed=await capture('inventory',category);
    const outside=await capture('brochure','qa-state-outside');
    const before=await filter({category,state:'collected'});
    const discarded=await patch(removed.id,{expected_version:removed.version,state:'discarded'});
    const [matching,negative,allCollected,saved]=await Promise.all([
      filter({category,state:'collected'}),filter({category,state:'discarded'}),
      filter({state:'collected'}),reopen(removed.id),
    ]);
    row.actual={before,matching,negative,allCollected,discardStatus:discarded.status,saved:{state:saved.state,category:saved.category}};
    assert.deepEqual(before,[target.id,removed.id].sort());
    assert.equal(discarded.status,200);
    assert.deepEqual(matching,[target.id]);
    assert.deepEqual(negative,[removed.id]);
    assert.deepEqual(allCollected,[target.id,outside.id].sort());
    assert.deepEqual(row.actual.saved,{state:'discarded',category});
  });
  await goal('desktop-http-mention-index-reflects-note-rename',
    'apps/engine/src/api/operations/intake.ts:404-435,542-564',
    'After a quick note is renamed, mention search finds its current title and version and the old title no longer matches.',async row=>{
    const oldTitle='Zürich Liefernotiz';
    const newTitle='東京 Wochenbericht';
    const data=baseBody(oldTitle,'Separate synthetic body content');
    const note=await ok(route,{method:'POST',key:first.key,body:data},201);
    const search=async q=>(await ok(route+'/mentions?'+new URLSearchParams({q}),reader)).items;
    const before=await search(oldTitle);
    const reply=await patch(note.id,{expected_version:note.version,title:newTitle});
    const [oldMatches,newMatches,saved]=await Promise.all([search(oldTitle),search(newTitle),reopen(note.id)]);
    row.actual={before,oldMatches,newMatches,status:reply.status,detail:{title:saved.title,version:saved.version,body:saved.body}};
    assert.deepEqual(before.map(x=>[x.id,x.title,x.version]),[[note.id,oldTitle,note.version]]);
    assert.equal(reply.status,200);
    assert.deepEqual(oldMatches,[]);
    assert.deepEqual(newMatches.map(x=>[x.id,x.title,x.version]),[[note.id,newTitle,note.version+1]]);
    assert.deepEqual(row.actual.detail,{title:newTitle,version:note.version+1,body:data.body});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
