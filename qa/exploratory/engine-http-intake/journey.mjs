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
const docs = 'apps/engine/src/http/reference/reference-files-results-signals.en.md';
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
const shape = row => ({ id:row.id,title:row.title,body:row.body,attachment:row.attachment });
const sha = value => createHash('sha256').update(value).digest('hex');
const ids = value => (value.items ?? value).map(row=>row.id).sort();
const payload = (filename, data, fields = {}) => ({
  client_request_id:randomUUID(),captured_at:now(),filename,
  content_type:'text/plain',content_base64:data.toString('base64'),...fields,
});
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
  const writer=await identity('collector');
  const independent=await identity('reader');
  assert.notEqual(writer.id, independent.id);
  const reader={key:independent.key};
  const post = body=>api(route+'/file',{method:'POST',body,key:writer.key});
  const reopen = id=>ok(route+'/'+id,reader);
  const download = async id=>{
    const inventory=await ok('/v1/files',reader);
    const found=ids(inventory).filter(candidate=>candidate===id||candidate==='fid_'+id);
    assert.equal(found.length,1);
    return {canonicalId:found[0],hash:sha(await ok('/v1/files/'+found[0]+'/content',{...reader,binary:true}))};
  };
  await goal('intake-file-collector-rejects-one-byte-over-size-boundary',
    docs+':47-56; packages/shared/src/files-constants.ts:1',
    '5 MiB succeeds and downloads intact. 5 MiB plus one byte gets 413 too_large and creates neither item nor file.',async row=>{
    const cap=5*1024*1024;
    const allowed=Buffer.alloc(cap,65);
    const accepted=await post(payload('exact-limit.txt',allowed));
    row.actual={accepted:accepted.status,acceptedCode:accepted.result?.code};
    const before={items:ids(await ok(route,reader)),files:ids(await ok('/v1/files',reader))};
    const over=await post(payload('one-byte-over.txt',Buffer.alloc(cap+1,66)));
    const after={items:ids(await ok(route,reader)),files:ids(await ok('/v1/files',reader))};
    Object.assign(row.actual,{over:over.status,overCode:over.result?.code,before,after});
    assert.equal(accepted.status,201);
    const saved=await reopen(accepted.result.id);
    const {hash:recordedHash,canonicalId}=await download(saved.attachment.file_id);
    Object.assign(row.actual,{size:saved.attachment.size_bytes,canonicalId,hash:recordedHash,expectedHash:sha(allowed)});
    assert.equal(saved.attachment.size_bytes,cap);
    assert.equal(recordedHash,sha(allowed));
    assert.equal(over.status,413);
    assert.equal(over.result.code,'too_large');
    assert.deepEqual(after,before);
  });
  await goal('intake-file-collector-keeps-explicit-title-separate-from-filename',
    docs+':50-52','An omitted title defaults to the filename; an explicit title does not replace the attachment filename or contents.',async row=>{
    const filename='München 東京.txt';
    const text='Synthetic minutes · Genève\n';
    const custom='Besprechungsnotiz · 11:30';
    const original=Buffer.from(text);
    const first=await post(payload(filename,original));
    const second=await post(payload(filename,original,{title:custom}));
    row.actual={statuses:[first.status, second.status]};
    assert.deepEqual(row.actual.statuses,[201,201]);
    assert.notEqual(first.result.id,second.result.id);
    const defaulted=shape(await reopen(first.result.id));
    const titled=shape(await reopen(second.result.id));
    Object.assign(row.actual,{defaulted,titled});
    assert.equal(defaulted.title,filename);
    assert.equal(titled.title,custom);
    for(const item of [defaulted,titled]){
      assert.equal(item.attachment.filename,filename);
      assert.equal(item.body,text);
      assert.equal((await download(item.attachment.file_id)).hash,sha(original));
    }
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
