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


  await goal('clipper-http-collector-defaults-remain-personal',
    'apps/engine/src/http/reference/collect-ideas-and-turn-them-into-knowledge-or-skills.en.md:27-35; apps/engine/src/api/operations/intake.ts:271-324',
    'Collectors in one workspace can save different personal category defaults, and category-free captures follow each collector’s choice.',async row=>{
    const second=await identity('second-collector');
    const defaults='/v1/intake/default-category';
    const getDefault=async key=>(await ok(defaults,{key})).category;
    const setDefault=(key,category)=>ok(defaults,{method:'PATCH',key,body:{category}});
    const initial=[await getDefault(first.key),await getDefault(second.key)];
    await setDefault(first.key,'qa-museum');
    await setDefault(second.key,'qa-library');
    const configured=[await getDefault(first.key),await getDefault(second.key)];
    async function capture(key,host,title,body) {
      const reply=await post({...baseBody(title,body),source_url:'https://'+host+'.example.test/exhibit'},key);
      assert.equal(reply.status,201);
      return reopen(reply.result.id);
    }
    const museum=await capture(first.key,'museum','Archive exhibit','Opening dates for the textile archive');
    const library=await capture(second.key,'library','New catalog','Index of music recordings and reading rooms');
    row.actual={initial,configured,readback:[museum.category,library.category]};
    assert.deepEqual(initial,['inbox','inbox']);
    assert.deepEqual(configured,['qa-museum','qa-library']);
    assert.deepEqual(row.actual.readback,configured);
    assert.notEqual(museum.id,library.id);
  });
  await goal('desktop-http-mention-id-selects-note-despite-conflicting-search',
    'apps/engine/src/api/operations/intake.ts:72-75,404-435',
    'Exact note ID lookup returns the selected note even when the accompanying title query would find a different note.',async row=>{
    const one=await ok(route,{method:'POST',key:first.key,body:baseBody('Zürich catalogue','Synthetic inventory')},201);
    const two=await ok(route,{method:'POST',key:first.key,body:baseBody('東京 library','Synthetic collection')},201);
    const q='東京';
    const lookup=async args=>(await ok(route+'/mentions?'+new URLSearchParams(args),reader)).items;
    const byTitle=await lookup({q});
    const exact=await lookup({id:one.id,q});
    const detail=await reopen(one.id);
    row.actual={byTitle,exact,detail:{id:detail.id,title:detail.title,version:detail.version}};
    const view=x=>({id:x.id,title:x.title,version:x.version});
    assert.deepEqual(byTitle.map(view),[view(two)]);
    assert.deepEqual(exact.map(view),[view(one)]);
    assert.deepEqual(row.actual.detail,view(one));
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
