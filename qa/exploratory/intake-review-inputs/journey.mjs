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

  await goal('intake-explicit-snapshot-separates-original-and-working-content',
    'apps/engine/src/api/operations/intake-representation.ts:10-20,121-136',
    'An explicitly supplied original title and body remain separate from edited working text at collection time.', async row => {
      const original_snapshot = { title: 'Unedited sheet · 東京', body: 'Unedited Markdown.' };
      const edited = baseBody('Editor heading · Zürich', 'Edited Markdown.');
      const created = await post({ ...edited, original_snapshot, source_url: 'https://fixture.example.test/original' });
      row.actual = { created: status(created) };
      assert.equal(created.status, 201);
      const saved = await reopen(created.result.id);
      row.actual.saved = saved;
      assert.equal(saved.title, edited.title);
      assert.equal(saved.body, edited.body);
      assert.equal(saved.original_snapshot.title, original_snapshot.title);
      assert.equal(saved.original_snapshot.body, original_snapshot.body);
    });

  await goal('intake-reviewing-state-reopens-in-state-filter',
    'apps/engine/src/api/operations/intake-representation.ts:155-173; apps/engine/src/api/operations/intake.ts:61-70,339-353',
    'An item moved into reviewing appears in the reviewing list, while its untouched collected sibling does not.', async row => {
      const item = await post(baseBody('Bridge survey', 'Inspect timber bearings.'));
      const sibling = await post(baseBody('Library order', 'Order replacement atlases.'));
      assert.equal(item.status, 201);
      assert.equal(sibling.status, 201);
      const before = await ok(route + '?state=reviewing', reader);
      const id = item.result.id;
      const transition = await api(route + '/' + id, { method: 'PATCH', key: first.key,
        body: { expected_version: item.result.version, state: 'reviewing' } });
      const reviewing = await ok(route + '?state=reviewing', reader);
      const saved = await reopen(id);
      const untouched = await reopen(sibling.result.id);
      row.actual = { before, transition: status(transition), reviewing, saved, untouched };
      assert.deepEqual(before.items, []);
      assert.equal(transition.status, 200);
      assert.deepEqual(reviewing.items.map(entry => entry.id), [id]);
      assert.equal(saved.state, 'reviewing');
      assert.equal(untouched.state, 'collected');
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
