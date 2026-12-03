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

  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  await goal('clipper-http-invalid-category-preserves-companion-title',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/catalog-metadata.ts:29-78',
    'A clip edit with an invalid category is rejected before changing the title, and a corrected edit applies both fields.',async row=>{
    const item=await ok(route,{method:'POST',key:first.key,body:{
      ...baseBody('Exhibit invitation','Synthetic event invitation'),category:'qa-collection',
      source_url:'https://museum.example.test/invitation',
    }},201);
    const pick=({title,category,version})=>({title,category,version});
    const before=pick(await reopen(item.id));
    const title='Ausstellung · 東京';
    const denied=await patch(item.id,{expected_version:before.version,category:'Invalid Category',title});
    const after=pick(await reopen(item.id));
    const accepted=await patch(item.id,{expected_version:before.version,category:'qa-staged',title});
    const corrected=pick(await reopen(item.id));
    row.actual={before,after,corrected,rejected:{status:denied.status,code:denied.result?.code},accepted:accepted.status};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(after,before);
    assert.equal(accepted.status,200);
    assert.deepEqual(corrected,{title,category:'qa-staged',version:before.version+1});
  });
  await goal('desktop-http-mention-reflects-discard-and-restore-state',
    'apps/engine/src/api/operations/intake.ts:404-435,542-564; apps/engine/src/api/operations/intake-representation.ts:155-162',
    'New mention reads expose the current state and version as a quick note is discarded and restored.',async row=>{
    const item=await ok(route,{method:'POST',key:first.key,body:baseBody('Zeitplan · 東京','Synthetic reminder')},201);
    const view=({id,state,version})=>({id,state,version});
    const read=async()=>{
      const mention=await ok(route+'/mentions?'+new URLSearchParams({id:item.id}),reader);
      return {mention:mention.items.map(view),detail:view(await reopen(item.id))};
    };
    const initial=await read();
    const discard=await patch(item.id,{expected_version:item.version,state:'discarded'});
    const archived=await read();
    const restore=await patch(item.id,{expected_version:item.version+1,state:'collected'});
    const restored=await read();
    row.actual={initial,archived,restored,statuses:[discard.status,restore.status]};
    const expected=(state,version)=>({mention:[{id:item.id,state,version}],detail:{id:item.id,state,version}});
    assert.deepEqual(row.actual.statuses,[200,200]);
    assert.deepEqual(initial,expected('collected',item.version));
    assert.deepEqual(archived,expected('discarded',item.version+1));
    assert.deepEqual(restored,expected('collected',item.version+2));
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
