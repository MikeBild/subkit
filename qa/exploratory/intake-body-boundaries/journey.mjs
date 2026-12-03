import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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
  report.http.push({ at: now(), path, method, status: response.status,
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

  await goal('intake-body-edit-rejects-empty-replacement-without-changing-original',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/operations/intake.ts:542-579; apps/engine/src/http/openapi.ts:28-39',
    'A valid body edit changes the working body while retaining the original. An empty replacement returns 400 bad_request and leaves the edited record intact.', async row => {
      const original = 'Original synthetic body';
      const updated = 'Revised text · München';
      const created = await post(baseBody('Synthetic editable note', original));
      assert.equal(created.status, 201);
      const id = created.result.id;
      const patch = (expected_version, body) => api(route + '/' + id, {
        method: 'PATCH', body: { expected_version, body }, key: first.key,
      });
      const accepted = await patch(created.result.version, updated);
      const saved = await reopen(id);
      const denied = await patch(saved.version, '');
      const after = await reopen(id);
      row.actual = { accepted: status(accepted), denied: status(denied), saved, after };
      assert.equal(accepted.status, 200);
      assert.equal(saved.version, created.result.version + 1);
      assert.equal(saved.body, updated);
      assert.equal(saved.original_snapshot.body, original);
      assert.deepEqual(status(denied), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, saved);
    });

  await goal('intake-mention-lookup-ignores-body-only-matches',
    'apps/engine/src/api/operations/intake.ts:404-435',
    'A mention lookup returns the title match and excludes a separate item that contains the same term only in its body.', async row => {
      const included = await post(baseBody('Synthetic Quartzneedle title', 'Survey of mountain paths.'));
      const excluded = await post(baseBody('Printer stock checklist', 'Synthetic Quartzneedle body token.'));
      assert.equal(included.status, 201);
      assert.equal(excluded.status, 201);
      const matchingDetail = await reopen(included.result.id);
      const excludedDetail = await reopen(excluded.result.id);
      const mentions = await ok(route + '/mentions?q=Quartzneedle', reader);
      row.actual = { matchingDetail, excludedDetail, mentions };
      assert.notEqual(included.result.id, excluded.result.id);
      assert.ok(matchingDetail.title.includes('Quartzneedle'));
      assert.ok(excludedDetail.body.includes('Quartzneedle'));
      assert.ok(!excludedDetail.title.includes('Quartzneedle'));
      assert.equal(mentions.total, 1);
      assert.deepEqual(mentions.items.map(item => item.id), [included.result.id]);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
