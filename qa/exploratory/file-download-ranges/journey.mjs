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
  const basis = 'apps/engine/src/http/routes/files.ts:362-395; apps/engine/src/http/reference/reference-files-results-signals.en.md:52';
  async function fixture(filename, content) {
    const created = await upload(filename, 'text/plain', content);
    assert.equal(created.status, 201);
    const saved = await reopen(created.result.id);
    return '/v1/files/' + saved.attachment.file_id + '/content';
  }
  const take = (path, range) => api(path, { ...reader, binary: true,
    headers: range ? { range } : {} });
  const describe = reply => ({ status: reply.status, contentRange: reply.response.headers.get('content-range'),
    length: reply.result.length, hash: createHash('sha256').update(reply.result).digest('hex') });

  await goal('intake-file-resume-download-from-byte-offset', basis,
    'Download a prefix, resume at the next byte, and reconstruct the full original, even when the split lands inside a UTF-8 character.', async row => {
      const content = 'München · 東京 | synthetic original';
      const input = Buffer.from(content);
      const path = await fixture('Resume.txt', content);
      const prefix = await take(path, 'bytes=0-1');
      const remainder = await take(path, 'bytes=2-');
      const full = await take(path);
      row.actual = { prefix: describe(prefix), remainder: describe(remainder), full: describe(full) };
      assert.equal(prefix.status, 206);
      assert.equal(remainder.status, 206);
      assert.equal(prefix.response.headers.get('content-range'), 'bytes 0-1/' + input.length);
      assert.equal(remainder.response.headers.get('content-range'), 'bytes 2-' + (input.length-1) + '/' + input.length);
      assert.equal(full.status, 200);
      assert.deepEqual(full.result, input);
      assert.deepEqual(Buffer.concat([prefix.result, remainder.result]), full.result);
    });

  await goal('intake-file-out-of-bounds-range-leaves-download-available', basis,
    'A request starting at EOF returns 416 range_not_satisfiable. A fresh full download still returns the exact same bytes.', async row => {
      const content = 'Independent download control · Berlin';
      const input = Buffer.from(content);
      const path = await fixture('Range control.txt', content);
      const before = await take(path);
      const denied = await api(path, { ...reader, headers: { range: 'bytes=' + input.length + '-' } });
      const after = await take(path);
      row.actual = { before: describe(before), denied: status(denied), after: describe(after) };
      assert.equal(before.status, 200);
      assert.deepEqual(before.result, input);
      assert.deepEqual(status(denied), { http: 416, code: 'range_not_satisfiable' });
      assert.equal(after.status, 200);
      assert.deepEqual(after.result, before.result);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
