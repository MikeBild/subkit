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
  const mentions=params=>route+'/mentions?'+new URLSearchParams(params);
  await goal('clipper-http-mention-preview-keeps-source-without-article-text',
    'packages/cli-core/src/engine-api/openapi.json:75333-75424',
    'A title search returns a source preview with its URL but without article text or a collector annotation.',async row=>{
    const source='https://archive.example.test/qa-preview';
    const item=await collect('Synthetic reference preview','qa-reference-preview',{source_url:source,
      note:'Unique synthetic annotation marker'});
    const preview=await ok(mentions({q:item.title}),{key:first.key});
    const detail=await reopen(item.id);
    row.actual={preview,persisted:{body:detail.body,note:detail.note,source:detail.original_snapshot.source_url}};
    assert.deepEqual(preview,{total:1,items:[{id:item.id,title:item.title,source_url:source,
      category:detail.category,state:detail.state,version:detail.version}]});
    assert.deepEqual(row.actual.persisted,{body:'Synthetic inbox body',
      note:'Unique synthetic annotation marker',source});
  });
  await goal('desktop-http-mention-matches-accented-title-regardless-of-case',
    'packages/cli-core/src/engine-api/openapi.json:75333-75424; apps/engine/src/api/operations/intake.ts:404-418',
    'An accented quick-note title can be found by case-insensitive search, while its original title is retained.',async row=>{
    const target=await collect('ÉTÉ à ZÜRICH','qa-accented-mentions');
    const control=await collect('ÉTÉ à GENÈVE','qa-accented-mentions');
    const lower=await ok(mentions({q:'été à zürich'}),reader);
    const upper=await ok(mentions({q:'ÉTÉ À ZÜRICH'}),{key:first.key});
    const peer=await ok(mentions({q:'été à genève'}),reader);
    row.actual={lower,upper,peer};
    assert.deepEqual(lower.items.map(item=>[item.id,item.title]),[[target.id,'ÉTÉ à ZÜRICH']]);
    assert.deepEqual(upper,lower);
    assert.deepEqual(peer.items.map(item=>item.id),[control.id]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
