import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';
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
  await allowWorkspaceEgress({base,prefix,cookie});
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

  const history = id => ok(files + '/' + id + '/versions', reader);
  const content = id => ok(files + '/' + id + '/content', { ...reader, binary: true });
  async function makeHistory(filename, initial, revised) {
    const id = await savedFile(filename, 'text/plain', initial);
    const replacement = await api(files + '/' + id + '/replace', { key: first.key, method: 'POST', body: {
      filename, content_type: 'text/plain', content_base64: Buffer.from(revised).toString('base64'),
    } });
    assert.equal(replacement.status, 200);
    assert.equal(replacement.result.version, 2);
    return id;
  }
  await goal('files-undo-restore-preserves-history',
    'apps/engine/src/api/operations/files.ts:311-334,362-371',
    'Restore the initial bytes and undo that restore using the displaced version. Both restores appear as new versions under the same identity.', async row => {
      const id = await makeHistory('Undo fixture.txt', 'Synthetic starting text.', 'Synthetic updated text.');
      const restore = version => api(files + '/' + id + '/versions/' + version + '/restore', { key: first.key, method: 'POST' });
      const firstRestore = await restore(1);
      const interim = (await content(id)).toString('utf8');
      const undo = await restore(2);
      const final = (await content(id)).toString('utf8');
      const versions = (await history(id)).items.map(({ version, current }) => ({ version, current }));
      row.actual = { first: status(firstRestore), undo: status(undo), interim, final, versions };
      assert.equal(firstRestore.status, 200);
      assert.equal(undo.status, 200);
      assert.equal(undo.result.id, id);
      assert.equal(interim, 'Synthetic starting text.');
      assert.equal(final, 'Synthetic updated text.');
      assert.deepEqual(versions, [4,3,2,1].map(version => ({version,current:version===4})));
    });
  await goal('files-duplicate-replacement-retains-both-originals',
    'apps/engine/src/api/operations/files.ts:247-253,288-305',
    'A replacement matching a different live file returns 409 duplicate_content. Both files and target history are retained. Distinct bytes can still replace the target.', async row => {
      const filename = 'Replace target.txt';
      const target = await savedFile(filename, 'text/plain', 'Synthetic target original.');
      const twinText = 'Synthetic sibling original.';
      const twin = await savedFile('Replace sibling.txt', 'text/plain', twinText);
      const replace = text => api(files + '/' + target + '/replace', { key:first.key, method:'POST', body:{
        filename, content_type:'text/plain', content_base64:Buffer.from(text).toString('base64'),
      } });
      const before = await history(target);
      const denied = await replace(twinText);
      const after = await history(target);
      const targetText = (await content(target)).toString('utf8');
      const duplicateText = (await content(twin)).toString('utf8');
      const accepted = await replace('Synthetic replacement control.');
      const recovered = (await content(target)).toString('utf8');
      row.actual = { before, after, denied:status(denied), targetText, duplicateText, accepted:status(accepted), recovered };
      assert.deepEqual(status(denied), { http:409, code:'duplicate_content' });
      assert.deepEqual(after, before);
      assert.equal(targetText, 'Synthetic target original.');
      assert.equal(duplicateText, twinText);
      assert.equal(accepted.status, 200);
      assert.equal(recovered, 'Synthetic replacement control.');
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
