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
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  const filter=async params=>(await ok(route+'?'+new URLSearchParams(params),reader)).items.map(item=>item.id).sort();
  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  await goal('clipper-http-explicit-category-preserves-personal-default',
    'apps/engine/src/api/operations/intake.ts:268-322,439-466; apps/engine/src/knowledge/intake.ts:217-223',
    'A clip without a category uses the caller default. An explicit choice applies only to that clip, and the other user keeps a different default.',async row=>{
    const defaults='/v1/intake/default-category';
    const set=(key,category)=>ok(defaults,{method:'PATCH',key,body:{category}});
    const get=(key)=>ok(defaults,{key});
    const capture=(name,key,extra={})=>ok(route,{method:'POST',key,body:{
      ...baseBody('Synthetic '+name,'Reference '+name),source_url:'https://fixture.example.test/'+name,...extra,
    }},201);
    await set(first.key,'qa-alpha');
    await set(observer.key,'qa-beta');
    const a=await capture('alpha',first.key);
    const one=await capture('explicit',first.key,{category:'qa-once'});
    const b=await capture('beta',observer.key);
    const next=await capture('alpha-next',first.key);
    const rows=await Promise.all([reopen(a.id),reopen(one.id),ok(route+'/'+b.id,{key:first.key}),reopen(next.id)]);
    const final=await Promise.all([get(first.key),get(observer.key)]);
    row.actual={clips:rows.map(x=>({id:x.id,category:x.category})),defaults:final.map(x=>x.category)};
    assert.deepEqual(row.actual.clips.map(x=>x.category),['qa-alpha','qa-once','qa-beta','qa-alpha']);
    assert.deepEqual(row.actual.defaults,['qa-alpha','qa-beta']);
  });
  await goal('desktop-http-note-request-conflict-preserves-first-capture',
    'apps/engine/src/api/operations/intake.ts:439-466; apps/engine/src/knowledge/intake.ts:223-239',
    'Retrying an identical quick-note request returns the same item. Changed content with that request ID gets 409 and must not replace or duplicate the original.',async row=>{
    const data=baseBody('Arbeitsnotiz · 東京','Synthetischer Originaltext');
    const initial=await post(data);
    row.actual={initial:status(initial)};
    assert.equal(initial.status,201);
    const before=await inventory();
    const replay=await post(data);
    const conflict=await post({...data,body:'Changed synthetic note'});
    const last=await reopen(initial.result.id);
    const after=await inventory();
    Object.assign(row.actual,{firstId:initial.result.id,replay:{...status(replay),id:replay.result?.id},conflict:status(conflict),last:{body:last.body,title:last.title,version:last.version},before,after});
    assert.equal(replay.status,201);
    assert.equal(replay.result.id,initial.result.id);
    assert.deepEqual(row.actual.conflict,{http:409,code:'conflict'});
    assert.equal(last.body,data.body);
    assert.equal(last.title,data.title);
    assert.equal(last.version,initial.result.version);
    assert.deepEqual(after,before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
