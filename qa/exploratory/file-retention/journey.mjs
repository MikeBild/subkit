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
async function identity(label, role = 'member') {
  const session = true;
  const user = await ok(prefix+'/v1/identity/users',{session,method:'POST',body:{
    email:label+'@example.test',display_name:label,role,invite:{},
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
  const first=await identity('collector', 'admin');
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

  await goal('files-content-history-retains-twenty-earlier-versions',
    'apps/engine/src/api/operations/files.ts:288-307,311-334; apps/engine/src/api/files-schemas.ts:299',
    'After 21 replacements, version 22 is current, versions 21 through 2 remain, and version 1 has aged out.', async row => {
      const filename = 'Annex history.txt';
      const id = await savedFile(filename, 'text/plain', 'Synthetic initial annex.');
      const text = version => 'Synthetic annex revision ' + version + '.';
      const accepted = [];
      for (let version = 2; version <= 22; version++) {
        const reply = await api(files + '/' + id + '/replace', { key: first.key, method: 'POST', body: {
          filename, content_type: 'text/plain', content_base64: Buffer.from(text(version)).toString('base64'),
        } });
        accepted.push({ status: status(reply), version: reply.result?.version });
        row.actual = { accepted };
        assert.equal(reply.status, 200);
        assert.equal(reply.result.id, id);
        assert.equal(reply.result.version, version);
      }
      const page = await ok(files + '/' + id + '/versions', reader);
      const bytes = await ok(files + '/' + id + '/content', { ...reader, binary: true });
      row.actual.versions = page.items.map(({ version, current }) => ({ version, current }));
      row.actual.currentText = bytes.toString('utf8');
      assert.deepEqual(row.actual.versions, Array.from({length:21}, (_, i) => ({version:22-i,current:i===0})));
      assert.deepEqual(bytes, Buffer.from(text(22)));
    });
  await goal('files-stats-exclude-deleted-file',
    'apps/engine/src/api/operations/files.ts:65-102,129-151; apps/engine/src/files/service/read.ts:172-191',
    'Deleting one file removes it from the independent list and live file statistics, while retaining the sibling.', async row => {
      const removed = await savedFile('Retire fixture.txt', 'text/plain', 'Synthetic item to delete.');
      const kept = await savedFile('Keep fixture.txt', 'text/plain', 'Synthetic surviving file.');
      const before = await ok(files + '/stats', reader);
      const deniedOrDeleted = await api(files + '/' + removed, { key: first.key, method: 'DELETE' });
      const after = await ok(files + '/stats', reader);
      const visible = await ok(files, reader);
      const ids = visible.items.map(item => item.id);
      row.actual = { before, after, deleted: status(deniedOrDeleted), ids };
      assert.equal(deniedOrDeleted.status, 204);
      assert.equal(after.total, before.total - 1);
      assert.equal(after.total, visible.total);
      assert.ok(ids.includes(kept));
      assert.ok(!ids.includes(removed));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
