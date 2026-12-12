import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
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
  report.http.push({ at: now(), path: new URL(path,base).pathname, query: new URL(path,base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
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
  },body:{device_id:randomUUID(),device_label:'Synthetic setup preferences',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const signedInOwner=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Setup preferences write key',
  }},201)).plaintext_key;
  const route='/v1/identity/me/setup';
  const put=body=>ok(route,{method:'PUT',key:owner,body});
  const read=()=>ok(prefix+route,session);
  const docs='apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md';
  await goal('http-setup-environment-choice-clears-only-environment-unset',
    docs+':83,91',
    'Explicitly selecting the recommended dev environment resolves just the environment setup choice.',async row=>{
    async function snapshot() {
      const {default_environment,recommended,unset}=await read();
      return {environment:default_environment,recommended:recommended.default_environment,unset:unset.toSorted()};
    }
    const before=await snapshot();
    await put({default_environment:'dev'});
    const after=await snapshot();
    await put({default_environment:'prod'});
    const changed=await snapshot();
    row.actual={before,after,changed};
    assert.deepEqual(before,{environment:'dev',recommended:'dev',unset:['approver','default_environment','notifications']});
    assert.deepEqual(after,{environment:'dev',recommended:'dev',unset:['approver','notifications']});
    assert.deepEqual(changed,{...after,environment:'prod'});
  });
  await goal('http-setup-writing-rule-persists-through-unrelated-update',
    docs+':82,88; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:163',
    'Ask before writing starts as the inherited workspace default, documented as on unless the workspace administrator changes it; an explicit choice survives a first-job-only update and can be explicitly disabled.',async row=>{
    async function snapshot() {
      const {ask_before_writing,ask_before_writing_chosen,first_job}=await read();
      return {ask_before_writing,ask_before_writing_chosen,first_job};
    }
    const initial=await snapshot();
    await put({ask_before_writing:true});
    const enabled=await snapshot();
    const first_job='Prüfbericht für Zürich · 東京';
    await put({first_job});
    const retained=await snapshot();
    await put({ask_before_writing:false});
    const disabled=await snapshot();
    row.actual={initial,enabled,retained,disabled};
    assert.equal(initial.ask_before_writing_chosen,false);
    assert.deepEqual(enabled,{...initial,ask_before_writing:true,ask_before_writing_chosen:true});
    assert.deepEqual(retained,{ask_before_writing:true,ask_before_writing_chosen:true,first_job});
    assert.deepEqual(disabled,{ask_before_writing:false,ask_before_writing_chosen:true,first_job});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
