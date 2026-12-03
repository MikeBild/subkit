import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/workflows';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP workflow checks',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session = { session: true };
  const owner = await ok(prefix+'/v1/identity/whoami', session);
  const authorKey = (await ok(prefix+'/v1/identity/api-keys', {
    ...session, method:'POST', body:{owner_kind:'user',owner_id:owner.id,name:'Workflow fixture author'},
  },201)).plaintext_key;
  const independent = await identity('reader');
  assert.notEqual(owner.id, independent.id);
  const reader = {key: independent.key};
  const author = {key: authorKey};
  const suite = 'apps/engine/src/workflows/core/validator.ts';
  const list = async slug => (await ok(route+'?name_contains='+slug,reader)).items.map(item=>item.id);
  const save = (slug,steps) => api(route,{...author,method:'POST',body:{slug,name:slug,steps}});
  const seed = {kind:'transform',id:'seed',language:'javascript',expression:'return {items: []};'};
  const tail = {kind:'transform',id:'tail',language:'javascript',expression:'return 1;'};
  await goal('http-workflow-legacy-loop-rewrite-guidance',suite+':68-82; release retest priority 5',
    'The HTTP response rejects the retired loop shape, names for_each, and saves no workflow.',async row=>{
      const slug='qa-legacy-loop';
      const before=await list(slug);
      const rejected=await save(slug,[seed,{kind:'loop',id:'old-loop',body:['tail'],data_selector:'(sourceData) => sourceData.seed.data.items'},tail]);
      const after=await list(slug);
      row.actual={before,after,status:rejected.status,body:rejected.result};
      assert.ok([400,422].includes(rejected.status));
      assert.match(JSON.stringify(rejected.result),/for_each/);
      assert.deepEqual(after,before);
    });
  await goal('http-workflow-foreach-selector-correction',suite+':100-109',
    'A placeholder selector is rejected with arrow-function guidance and no saved workflow; the corrected form is accepted and independently visible.',async row=>{
      const slug='qa-selector-correction';
      const before=await list(slug);
      const rejected=await save(slug,[seed,{...tail,for_each:'${scope.seed.data.items}'}]);
      const afterRejected=await list(slug);
      const accepted=await save(slug,[seed,{...tail,for_each:'(sourceData) => sourceData.seed.data.items'}]);
      const after=await list(slug);
      row.actual={before,afterRejected,after,rejected:{status:rejected.status,body:rejected.result},accepted:{status:accepted.status,id:accepted.result?.id}};
      assert.ok([400,422].includes(rejected.status));
      assert.match(JSON.stringify(rejected.result),/arrow function/);
      assert.deepEqual(afterRejected,before);
      assert.equal(accepted.status,201);
      assert.deepEqual(after,[accepted.result.id]);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
