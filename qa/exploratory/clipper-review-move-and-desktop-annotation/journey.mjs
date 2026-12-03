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

  await goal('clipper-http-move-and-start-review-in-one-edit',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/operations/intake.ts:542-564',
    'A single edit applies the new category and reviewing status together while retaining the original snapshot.',async row=>{
    const category='qa-review-incoming';
    const destination='qa-review-staged';
    const item=await ok(route,{method:'POST',key:first.key,body:{
      ...baseBody('Exhibit guide','Synthetic opening hours and admissions'),category,
      source_url:'https://museum.example.test/exhibit-guide',
    }},201);
    const before=await reopen(item.id);
    const beforeList=await filter({category,state:'collected'});
    const reply=await patch(item.id,{expected_version:before.version,state:'reviewing',category:destination});
    const after=await reopen(item.id);
    const oldList=await filter({category,state:'collected'});
    const currentList=await filter({category:destination,state:'reviewing'});
    row.actual={status:reply.status,beforeList,oldList,currentList,category:after.category,state:after.state,
      version:after.version,original:after.original_snapshot};
    assert.equal(reply.status,200);
    assert.deepEqual(beforeList,[item.id]);
    assert.deepEqual(oldList,[]);
    assert.deepEqual(currentList,[item.id]);
    assert.equal(after.category,destination);
    assert.equal(after.state,'reviewing');
    assert.equal(after.version,before.version+1);
    assert.deepEqual(after.original_snapshot,before.original_snapshot);
  });
  await goal('desktop-http-body-edit-keeps-existing-annotation',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/operations/intake.ts:542-564',
    'A body-only edit retains the separate annotation and original body of a quick note.',async row=>{
    const note='Rückfrage zu Zürich · 東京';
    const item=await ok(route,{method:'POST',key:first.key,body:{
      ...baseBody('Meeting reminder','Synthetic first draft'),note,
    }},201);
    const before=await reopen(item.id);
    const body='Revised agenda\n\n- Café';
    const reply=await patch(item.id,{expected_version:before.version,body});
    const after=await reopen(item.id);
    row.actual={status:reply.status,before:{body:before.body,note:before.note},after:{body:after.body,note:after.note},
      original:after.original_snapshot};
    assert.equal(before.note,note);
    assert.equal(reply.status,200);
    assert.deepEqual(row.actual.after,{body,note});
    assert.notEqual(after.body,before.body);
    assert.deepEqual(after.original_snapshot,before.original_snapshot);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
