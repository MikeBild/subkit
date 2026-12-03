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

  const upload = (filename, content_type, text) => api(route + '/file', {
    method: 'POST', key: first.key, body: {
      filename, content_type, content_base64: Buffer.from(text).toString('base64'),
      client_request_id: randomUUID(), captured_at: now(),
    },
  });
  const files = '/v1/files';
  const savedFile = async (filename, type, text) => {
    const created = await upload(filename, type, text);
    assert.equal(created.status, 201);
    return (await reopen(created.result.id)).attachment.file_id;
  };

  await goal('files-size-sort-is-numeric',
    'apps/engine/src/api/files-schemas.ts:197-211; apps/engine/src/files/service/read.ts:113-132',
    'The size sort orders files numerically by byte size and the requested descending direction reverses the ascending order.', async row => {
      const first = await savedFile('fixture-sort-z.txt', 'text/plain', 'small');
      const second = await savedFile('fixture-sort-a.txt', 'text/plain', '012345678901234567890123456789');
      const third = await savedFile('fixture-sort-m.txt', 'text/plain', 'larger fixture row.\n'.repeat(10));
      const asc = await ok(files + '?q=fixture-sort&sort=size_bytes&order=asc', reader);
      const desc = await ok(files + '?q=fixture-sort&sort=size_bytes&order=desc', reader);
      const read = page => page.items.map(item => ({ id: item.id, size: item.size_bytes }));
      row.actual = { asc: read(asc), desc: read(desc) };
      assert.deepEqual(row.actual.asc.map(item => item.id), [first, second, third]);
      assert.deepEqual(row.actual.asc.map(item => item.size), [5, 30, 200]);
      assert.deepEqual(row.actual.desc, [...row.actual.asc].reverse());
    });

  await goal('files-search-finds-media-type-with-neutral-filename',
    'apps/engine/src/api/files-schemas.ts:197-211; apps/engine/src/files/service/read.ts:77-88',
    'A search term found only in a file media type selects that file and excludes the plain-text control.', async row => {
      const target = await savedFile('media-fixture-one', 'application/json', '{"fixture":"synthetic media"}');
      const control = await savedFile('media-fixture-two', 'text/plain', 'Synthetic comparison content.');
      const baseline = await ok(files + '?q=media-fixture', reader);
      const subset = await ok(files + '?q=' + encodeURIComponent('application/json'), reader);
      row.actual = { baseline: baseline.items.map(item => item.id),
        subset: subset.items.map(({ id, filename, content_type }) => ({ id, filename, content_type })) };
      assert.deepEqual(row.actual.baseline.sort(), [target, control].sort());
      assert.deepEqual(row.actual.subset, [{ id: target, filename: 'media-fixture-one', content_type: 'application/json' }]);
      assert.equal(subset.total, 1);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
