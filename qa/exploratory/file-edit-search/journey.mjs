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
  report.http.push({ at: now(), path: new URL(path,base).pathname, method, status: response.status,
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

  const basis = 'apps/engine/src/api/files-schemas.ts:228-242; apps/engine/src/api/operations/files.ts:208-234; apps/engine/src/files/service/read.ts:74-85';
  const patch = (id, body) => api(files + '/' + id, { method: 'PATCH', body, key: first.key });
  const detail = id => ok(files + '/' + id, reader);
  const matches = async query => (await ok(files + '?' + query, reader)).items.map(file => file.id);

  await goal('files-mixed-invalid-metadata-patch-is-atomic',
    'apps/engine/src/api/files-schemas.ts:228-242; apps/engine/src/http/openapi.ts:28-39',
    'A blank filename rejects the full PATCH with 400 bad_request. The supplied description is stored only after a valid patch.', async row => {
      const id = await savedFile('Original QA name.txt', 'text/plain', 'Synthetic atomic patch control.');
      const before = await detail(id);
      const description = 'Synthetic proposed description';
      const denied = await patch(id, { filename: '   ', description });
      const after = await detail(id);
      const allowed = await patch(id, { filename: 'Valid QA name.txt', description });
      const saved = await detail(id);
      row.actual = { before, after, denied: status(denied), allowed: status(allowed), saved };
      assert.deepEqual(status(denied), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, before);
      assert.equal(allowed.status, 200);
      assert.equal(saved.filename, 'Valid QA name.txt');
      assert.equal(saved.description, description);
    });
  await goal('files-search-finds-unicode-filename-case-insensitively',
    'apps/engine/src/api/files-schemas.ts:197-211; apps/engine/src/files/service/read.ts:78-87',
    'A lowercase query finds the stored uppercase Unicode filename and excludes the unrelated control.', async row => {
      const target = await savedFile('QA-Search MÜNCHEN.txt', 'text/plain', 'Synthetic first search fixture.');
      const sibling = await savedFile('QA-Search Basel.txt', 'text/plain', 'Synthetic other search fixture.');
      const baseline = await matches('q=QA-Search');
      const result = await matches('q=' + encodeURIComponent('münchen'));
      const saved = await detail(target);
      row.actual = { baseline, result, filename: saved.filename };
      assert.deepEqual(baseline.sort(), [target, sibling].sort());
      assert.deepEqual(result, [target]);
      assert.equal(saved.filename, 'QA-Search MÜNCHEN.txt');
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
