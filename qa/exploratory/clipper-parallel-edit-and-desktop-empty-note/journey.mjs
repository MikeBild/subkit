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


  await goal('clipper-http-parallel-edits-save-one-version',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/operations/intake.ts:138-149,542-581',
    'Two concurrently submitted edits with the same expected version produce one accepted edit and one version conflict.',async row=>{
    const peer=await identity('second-editor');
    const item=await ok(route,{method:'POST',key:first.key,body:{
      ...baseBody('Catalog item','Synthetic first edition'),source_url:'https://museum.example.test/catalog',
    }},201);
    const before=await reopen(item.id);
    const titles=['Katalog A · Zürich','Katalog B · 東京'];
    const edit=(key,title)=>api(route+'/'+item.id,{method:'PATCH',key,
      body:{expected_version:before.version,title}});
    const responses=await Promise.all([edit(first.key,titles[0]),edit(peer.key,titles[1])]);
    const saved=await reopen(item.id);
    const results=responses.map(({status,result},index)=>({status,code:result?.code,title:titles[index]}));
    row.actual={results,saved:{title:saved.title,version:saved.version}};
    assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
    assert.equal(results.find(x=>x.status===409).code,'conflict');
    assert.equal(saved.title,results.find(x=>x.status===200).title);
    assert.equal(saved.version,before.version+1);
    assert.deepEqual(saved.original_snapshot,before.original_snapshot);
  });
  await goal('desktop-http-empty-note-retry-creates-one-item',
    'apps/engine/src/api/operations/intake-representation.ts:121-135; apps/engine/src/api/operations/intake.ts:457-466',
    'An empty Desktop quick note is rejected without leaving an inbox item and the corrected retry collects exactly one note.',async row=>{
    const category='qa-empty-note-retry';
    const payload={...baseBody('Erinnerung · 東京',''),category};
    const list=async()=>(await ok(route+'?'+new URLSearchParams({category}),reader)).items.map(x=>x.id);
    const denied=await post(payload);
    const empty=await list();
    const body='Revidierte Notiz · Café';
    const corrected=await post({...payload,body});
    const saved=corrected.status===201?await reopen(corrected.result.id):null;
    row.actual={rejected:{status:denied.status,code:denied.result?.code},empty,accepted:corrected.status,body:saved?.body,ids:await list()};
    assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
    assert.deepEqual(empty,[]);
    assert.equal(corrected.status,201);
    assert.equal(saved.body,body);
    assert.deepEqual(row.actual.ids,[saved.id]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
