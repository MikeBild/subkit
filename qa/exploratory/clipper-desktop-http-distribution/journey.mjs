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
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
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
  await goal('clipper-http-download-matches-independent-signed-archive-bytes',
    'packages/cli-core/src/engine-api/openapi.json:52272-52288',
    'The Clipper download header matches its archive bytes, and the bytes match the separate signed release asset.',async row=>{
    const expected=readFileSync(env.QA_SIGNED_ASSETS+'/subkit-clipper.zip');
    const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
    const download=await api('/install/clipper.zip',{binary:true});
    row.actual={status:download.status,contentType:download.response.headers.get('content-type'),
      header:download.response.headers.get('x-subkit-sha256'),served:sha(download.result),signed:sha(expected),
      bytes:download.result.length,signedBytes:expected.length};
    assert.equal(download.status,200);
    assert.equal(row.actual.contentType,'application/zip');
    assert.equal(row.actual.header,row.actual.served);
    assert.equal(row.actual.served,row.actual.signed);
    assert.equal(row.actual.bytes,row.actual.signedBytes);
  });
  await goal('desktop-http-descriptor-advertises-feedback-destinations',
    'apps/engine/src/http/reference/desktop-sign-in.en.md:25-44 and send-feedback.en.md:118',
    'A fresh Desktop client can discover both feedback destinations from the service descriptor.',async row=>{
    const path='/.well-known/service-descriptor.json';
    const response=await ok(path);
    const independent=await ok(path,{headers:{'cache-control':'no-cache','user-agent':'Synthetic Desktop QA'}});
    const project=data=>({version:data.version,feedback:data.clients.desktop.feedback_path,
      anonymous:data.clients.desktop.anonymous_feedback_path});
    const expected=JSON.parse(readFileSync(env.QA_RESULTS+'/release.json','utf8')).tag.replace(/^v/,'');
    row.actual={default:project(response),freshClient:project(independent)};
    assert.deepEqual(row.actual.default,{version:expected,feedback:'/cockpit?feedback=1',anonymous:'/v1/feedback/anonymous'});
    assert.deepEqual(row.actual.freshClient,row.actual.default);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
