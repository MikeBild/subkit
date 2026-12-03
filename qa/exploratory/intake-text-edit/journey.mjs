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

  await goal('intake-trims-title-and-rejects-blank-title',
    'apps/engine/src/api/operations/intake-representation.ts:121-135; apps/engine/src/http/openapi.ts:28-39',
    'Accept a nonblank title and trim only its outer whitespace. Reject a blank title without creating an item.', async row => {
      const before = await inventory();
      const title = 'Übergabe  ·  東京';
      const opened = await post(baseBody('  ' + title + '  ', 'Synthetic body'));
      const rejected = await post(baseBody('   ', 'Synthetic body'));
      const after = await inventory();
      row.actual = { before, after, opened: status(opened), rejected: status(rejected) };
      assert.equal(opened.status, 201);
      const saved = await reopen(opened.result.id);
      row.actual.savedTitle = saved.title;
      assert.equal(saved.title, title);
      assert.equal(saved.original_snapshot.title, title);
      assert.deepEqual(status(rejected), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, [...before, saved.id].sort());
    });

  await goal('intake-empty-patch-preserves-item-version',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/http/openapi.ts:28-39',
    'A current-version PATCH without editable fields returns 400 bad_request without changing state or consuming the version. A valid edit can then use that version.', async row => {
      const created = await post(baseBody('Synthetic working note', 'Original body'));
      assert.equal(created.status, 201);
      const id = created.result.id;
      const before = await reopen(id);
      const patch = fields => api(route + '/' + id, { method: 'PATCH', key: first.key,
        body: { expected_version: before.version, ...fields } });
      const rejected = await patch({});
      const afterRejection = await reopen(id);
      const edited = await patch({ note: 'Synthetic reviewer note' });
      const afterEdit = await reopen(id);
      row.actual = { before, afterRejection, afterEdit, rejected: status(rejected), edited: status(edited) };
      assert.deepEqual(status(rejected), { http: 400, code: 'bad_request' });
      assert.deepEqual(afterRejection, before);
      assert.equal(edited.status, 200);
      assert.equal(afterEdit.version, before.version + 1);
      assert.equal(afterEdit.note, 'Synthetic reviewer note');
      assert.deepEqual(afterEdit.original_snapshot, before.original_snapshot);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
