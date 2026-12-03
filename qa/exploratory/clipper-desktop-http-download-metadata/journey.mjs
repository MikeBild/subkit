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
  await goal('clipper-http-download-suggests-portable-archive-filename',
    'apps/engine/src/http/reference/web-clipper.en.md:41-45 and apps/engine/src/http/routes/install-clipper.ts:67-73',
    'The Engine download is an attachment named clipper.zip and announces the byte length of the received archive.',async row=>{
    const result=await api('/install/clipper.zip',{binary:true});
    const disposition=result.response.headers.get('content-disposition');
    const length=Number(result.response.headers.get('content-length'));
    const signed=readFileSync(env.QA_SIGNED_ASSETS+'/subkit-clipper.zip');
    row.actual={status:result.status,disposition,length,received:result.result.length,signed:signed.length};
    assert.equal(result.status,200);
    assert.equal(disposition,'attachment; filename="clipper.zip"');
    assert.ok(length>0);
    assert.equal(length,result.result.length);
    assert.equal(length,signed.length);
  });
  await goal('desktop-http-descriptor-discloses-sign-in-request-metadata',
    'apps/engine/src/http/reference/desktop-sign-in.en.md:25-56',
    'The service descriptor identifies both Desktop sign-in routes and the sole supported challenge method.',async row=>{
    const path='/.well-known/service-descriptor.json';
    const project=data=>({start:data.clients.desktop.login.start,
      session:data.clients.desktop.login.session,methods:data.clients.desktop.login.code_challenge_methods});
    const first=project(await ok(path));
    const second=project(await ok(path,{headers:{'cache-control':'no-cache','user-agent':'Synthetic Desktop QA'}}));
    row.actual={first,second};
    assert.deepEqual(first,{start:'/v1/identity/desktop-login/start',session:'/v1/identity/desktop-session',methods:['S256']});
    assert.deepEqual(second,first);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
