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

  const fileIds = async () => (await ok('/v1/files', reader)).items.map(file => file.id).sort();
  const upload = (filename, content_type, text) => api(route + '/file', {
    method: 'POST', key: first.key, body: {
      filename, content_type, content_base64: Buffer.from(text).toString('base64'),
      client_request_id: randomUUID(), captured_at: now(),
    },
  });
  const basis = 'apps/engine/src/api/operations/intake-files.ts:32-51,99-111';

  await goal('intake-file-rejects-unsupported-media-type', basis,
    'An unsupported media type returns 422 unsupported_file_type and adds neither an inbox item nor a file. A valid text control is collected.', async row => {
      const accepted = await upload('Control.txt', 'text/plain', 'Synthetic valid inventory control.');
      assert.equal(accepted.status, 201);
      const control = await reopen(accepted.result.id);
      const before = { items: await inventory(), files: await fileIds() };
      const rejected = await upload('Source.bin', 'application/octet-stream', 'Ordinary synthetic source bytes.');
      const after = { items: await inventory(), files: await fileIds() };
      row.actual = { control, before, after, rejected: status(rejected) };
      assert.equal(control.body, 'Synthetic valid inventory control.');
      assert.ok(before.items.includes(control.id));
      assert.ok(before.files.includes(control.attachment.file_id));
      assert.deepEqual(status(rejected), { http: 422, code: 'unsupported_file_type' });
      assert.deepEqual(after, before);
    });

  await goal('intake-file-rejects-text-declared-as-pdf', basis,
    'Ordinary UTF-8 text labeled PDF returns 422 content_type_mismatch and leaves both inventories unchanged. Correcting the declaration allows collection.', async row => {
      const content = 'Ordinary UTF-8 text · München';
      const before = { items: await inventory(), files: await fileIds() };
      const rejected = await upload('Report.pdf', 'application/pdf', content);
      const afterRejection = { items: await inventory(), files: await fileIds() };
      const accepted = await upload('Report.txt', 'text/plain', content);
      row.actual = { before, afterRejection, rejected: status(rejected), accepted: status(accepted) };
      assert.deepEqual(status(rejected), { http: 422, code: 'content_type_mismatch' });
      assert.deepEqual(afterRejection, before);
      assert.equal(accepted.status, 201);
      const saved = await reopen(accepted.result.id);
      row.actual.saved = saved;
      assert.equal(saved.body, content);
      assert.equal(saved.attachment.content_type, 'text/plain');
      assert.ok((await fileIds()).includes(saved.attachment.file_id));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
