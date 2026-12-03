import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {createHash} from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP + CLI', cli: [], executions: [], http: [], attempts: [] };
const route = '/v1/workflows';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
let cookie, prefix, csrf;
async function api(path, options = {}) {
  const { method = 'GET', body, key, session, headers, binary, form } = options;
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...((body || form) ? { body: form ?? JSON.stringify(body) } : {}),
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
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP workflow checks',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session = { session: true };
  const owner = await ok(prefix+'/v1/identity/whoami', session);
  const authorKey = (await ok(prefix+'/v1/identity/api-keys', {
    ...session, method:'POST', body:{owner_kind:'user',owner_id:owner.id,name:'Workflow fixture author'},
  },201)).plaintext_key;
  const independent = await identity('reader');
  assert.notEqual(owner.id, independent.id);
  const reader = {key: independent.key};
  const author = {key: authorKey};
  const pkg='/v1/packages';
  const authorityKey=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:owner.id,name:'Archive independent reader',
  }},201)).plaintext_key;
  const adminRead={key:authorityKey};
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const code=r=>({status:r.status,code:r.result?.code??null});
  const doc='apps/engine/src/http/reference/http-api.en.md:195-208';
  const exp=kinds=>ok(pkg+'/export',{...author,method:'POST',body:{kinds,categories:['qa-package-archive']}},201);
  const archive=id=>api(pkg+'/archives/'+id,{...adminRead,binary:true});
  const preview=(id,options=adminRead)=>ok(pkg+'/import/preview',{...options,method:'POST',body:{archive_file_id:id}});
  const installIds=async()=>(await ok(pkg+'/installs',adminRead)).items.map(x=>x.id);
  const inventory=async()=>(await ok('/v1/files?limit=100',reader)).items.map(x=>x.id).sort();
  const formOf=(bytes,part='archive')=>{const f=new FormData();f.set(part,new Blob([bytes],{type:'application/zip'}),'qa-reusable.zip');return f;};
  const sendForm=(bytes,part)=>api(pkg+'/import/preview',{...author,method:'POST',form:formOf(bytes,part)});
  const slug='qa-package-archive-workflow';
  const wf=await ok(route,{...author,method:'POST',body:{slug,name:'Package local control',
    steps:[{kind:'transform',id:'answer',language:'javascript',expression:'return 28;'}]}},201);
  await ok(route+'/'+wf.id+'/metadata',{...author,method:'PATCH',body:{category:'qa-package-archive'}});
  const upload=await ok('/v1/intake/items/file',{...author,method:'POST',body:{
    filename:'fixture.txt',content_type:'text/plain',content_base64:Buffer.from('QA package fixture content').toString('base64'),
    captured_at:now(),client_request_id:randomUUID(),
  }},201);
  const file=upload.attachment.file_id;
  await ok('/v1/files/'+file,{...author,method:'PATCH',body:{category:'qa-package-archive'}});
  const original=await exp(['workflow']);
  const data=await archive(original.file_id);
  assert.equal(data.status,200);

  await goal('package-preview-wrong-multipart-field-creates-no-archive',doc+'; apps/engine/src/http/routes/packages.ts:111-119',
    'An unrecognized form part returns bad_request without creating a file; the documented archive part recovers.',async row=>{
      const freshPath=env.QA_RUNTIME+'/qa-fresh-form.zip';
      writeFileSync(freshPath,data.result);
      const commented=spawnSync('zip',['-z',freshPath],{input:'Independent synthetic upload '+randomUUID()+'\n',encoding:'utf8',timeout:10000});
      assert.equal(commented.status,0);
      const fresh=readFileSync(freshPath);
      assert.notEqual(sha(fresh),sha(data.result));
      const before=await inventory();
      const bad=await sendForm(fresh,'wrong_part');
      const after=await inventory();
      const good=await sendForm(fresh);
      const reopened=good.result?.archive_file_id?await archive(good.result.archive_file_id):null;
      const final=await inventory();
      row.actual={freshHash:sha(fresh),storedId:good.result?.archive_file_id,final,bad:code(bad),before,after,good:code(good),reopened:reopened?.status};
      assert.deepEqual(code(bad),{status:400,code:'bad_request'});
      assert.deepEqual(after,before);
      assert.equal(good.status,200);
      assert.equal(reopened?.status,200);
      assert.deepEqual(reopened.result,fresh);
      assert.ok(!before.includes(good.result.archive_file_id));
      assert.deepEqual(final,[...before,good.result.archive_file_id].sort());
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===1&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
