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

  const mentions = route + '/mentions';
  await goal('intake-mention-search-trims-query-and-rejects-blank',
    'apps/engine/src/api/operations/intake.ts:72-75,404-435; apps/engine/src/http/openapi.ts:28-39',
    'A padded title query finds only the matching item. A blank query returns 400 bad_request, with both saved records still intact.', async row => {
      const match = await post(baseBody('Synthetic Zürich anchor', 'Body A'));
      const other = await post(baseBody('Synthetic Basel anchor', 'Body B'));
      assert.equal(match.status, 201);
      assert.equal(other.status, 201);
      const readPair = async () => [await reopen(match.result.id), await reopen(other.result.id)];
      const before = await readPair();
      const found = await ok(mentions + '?q=' + encodeURIComponent('  Zürich  '), reader);
      const denied = await api(mentions + '?q=%20%20', reader);
      const after = await readPair();
      row.actual = { found, rejected: status(denied), unchanged: JSON.stringify(before) === JSON.stringify(after) };
      assert.equal(found.total, 1);
      assert.deepEqual(found.items.map(item => item.id), [match.result.id]);
      assert.deepEqual(status(denied), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, before);
    });

  await goal('intake-mention-by-id-returns-metadata-for-the-correct-item',
    'apps/engine/src/api/operations/intake.ts:72-75,404-435; apps/engine/src/api/operations/intake-representation.ts:207-218',
    'An exact item ID returns only the corresponding metadata row, even if another item has the same title.', async row => {
      const firstEntry = await post({ ...baseBody('Alpine trail maintenance', 'Survey of bridge railings and drainage routes.'),
        source_url: 'https://fixture.example.test/first' });
      const secondEntry = await post({ ...baseBody('Quarterly printing inventory', 'Body B'),
        source_url: 'https://fixture.example.test/second' });
      assert.equal(firstEntry.status, 201);
      assert.equal(secondEntry.status, 201);
      for (const entry of [firstEntry.result, secondEntry.result]) {
        const renamed = await api(route + '/' + entry.id, { method: 'PATCH', key: first.key,
          body: { expected_version: entry.version, title: 'Duplicate title fixture' } });
        assert.equal(renamed.status, 200);
      }
      const id = secondEntry.result.id;
      const result = await ok(mentions + '?id=' + id, reader);
      const detail = await reopen(id);
      const firstDetail = await reopen(firstEntry.result.id);
      row.actual = { result, detail, firstDetail };
      assert.equal(firstDetail.title, detail.title);
      assert.notEqual(firstEntry.result.id, id);
      assert.deepEqual(result, { total: 1, items: [{ id, title: detail.title,
        source_url: detail.original_snapshot.source_url, category: detail.category,
        state: detail.state, version: detail.version }] });
      assert.equal(detail.body, 'Body B');
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
