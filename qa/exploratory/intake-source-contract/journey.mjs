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

  await goal('intake-source-group-follows-host-across-distinct-pages',
    'apps/engine/src/api/operations/intake-representation.ts:55-62,121-136',
    'Separate captures from the same source host share site:<host>. A capture from a different host gets a different group key.', async row => {
      const inputs = [
        ['Alpine geology field notes', 'Sediment samples and trail elevations.', 'https://field.example.test/geology'],
        ['Printing supply inventory', 'Reorder paper and ink for the office.', 'https://field.example.test/supplies'],
        ['Violin practice schedule', 'Warm up with scales in D major.', 'https://music.example.test/lesson'],
      ];
      const saved = [];
      for (const [title, body, source_url] of inputs) {
        const created = await post({ ...baseBody(title, body), source_url });
        assert.equal(created.status, 201);
        const detail = await reopen(created.result.id);
        saved.push({ id: detail.id, title: detail.title, source: detail.original_snapshot.source_url, group: detail.group_key });
      }
      row.actual = { saved };
      assert.equal(new Set(saved.map(item => item.id)).size, 3);
      assert.deepEqual(saved.map(item => item.source), inputs.map(input => input[2]));
      assert.deepEqual(saved.map(item => item.group), ['site:field.example.test', 'site:field.example.test', 'site:music.example.test']);
    });

  await goal('intake-source-author-length-boundary-preserves-inbox',
    'apps/engine/src/api/operations/intake-representation.ts:10-19,121-136; apps/engine/src/http/openapi.ts:28-39',
    'An author of 1,000 characters is retained verbatim. A 1,001-character author returns 400 bad_request and adds no item.', async row => {
      const source_author = 'É'.repeat(999) + '界';
      const before = await inventory();
      const accepted = await post({ ...baseBody('Synthetic author list', 'Conference proceedings attribution.'),
        source_url: 'https://fixture.example.test/accepted', source_author });
      const denied = await post({ ...baseBody('Rejected attribution', 'Synthetic rejected article.'),
        source_url: 'https://fixture.example.test/rejected', source_author: source_author + 'x' });
      const after = await inventory();
      row.actual = { accepted: status(accepted), denied: status(denied), before, after };
      assert.equal(accepted.status, 201);
      const saved = await reopen(accepted.result.id);
      row.actual.authorLength = saved.original_snapshot.source_author?.length;
      assert.equal(saved.original_snapshot.source_author, source_author);
      assert.deepEqual(status(denied), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, [...before, saved.id].sort());
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
