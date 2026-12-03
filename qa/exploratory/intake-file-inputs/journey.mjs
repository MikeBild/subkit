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
  const basis = 'apps/engine/src/api/operations/intake-files.ts:13-28; apps/engine/src/http/openapi.ts:28-39';
  const state = async () => ({ inbox: await inventory(), files: await fileIds() });
  await goal('intake-file-filename-boundary-keeps-accepted-attachment', basis,
    'A 255-character filename is retained. A 256-character filename returns 400 bad_request without changing either inventory.', async row => {
      const name = 'a'.repeat(251) + '.txt';
      const accepted = await upload(name, 'text/plain', 'Synthetic filename boundary control.');
      row.actual = { accepted: status(accepted) };
      assert.equal(accepted.status, 201);
      const reopened = await reopen(accepted.result.id);
      const before = await state();
      const denied = await upload('b' + name, 'text/plain', 'Synthetic overlong filename fixture.');
      const after = await state();
      Object.assign(row.actual, { nameLength: reopened.attachment.filename.length, before, after, denied: status(denied) });
      assert.equal(reopened.attachment.filename, name);
      assert.ok(before.files.includes(reopened.attachment.file_id));
      assert.deepEqual(status(denied), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, before);
    });

  await goal('intake-file-empty-upload-retains-both-inventories', basis,
    'An empty payload returns 400 bad_request and creates neither a file nor an intake item. A nonempty replacement is accepted.', async row => {
      const before = await state();
      const denied = await upload('Recovery.txt', 'text/plain', '');
      const after = await state();
      const accepted = await upload('Recovery.txt', 'text/plain', 'Synthetic recovery content.');
      row.actual = { before, after, denied: status(denied), accepted: status(accepted) };
      assert.deepEqual(status(denied), { http: 400, code: 'bad_request' });
      assert.deepEqual(after, before);
      assert.equal(accepted.status, 201);
      const saved = await reopen(accepted.result.id);
      assert.equal(saved.body, 'Synthetic recovery content.');
      assert.ok((await fileIds()).includes(saved.attachment.file_id));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
