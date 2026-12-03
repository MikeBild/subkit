import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/files';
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
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP upload checks',owner:{name:'Fixture owner'}}});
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
  const spec='apps/engine/src/http/routes/files.ts';
  const sha=x=>createHash('sha256').update(x).digest('hex');
  const post=(path,body)=>api(path,{...author,method:'POST',body});
  const entry=(name,data,known=false)=>({filename:name+'.txt',content_type:'text/plain',size_bytes:Buffer.byteLength(data),...(known?{sha256:sha(data)}:{})});
  const batch=async entries=>{
    const a=await post(route+'/batch-create',{files:entries});
    assert.equal(a.status,201);
    return a.result.files;
  };
  const alloc=async(name,data)=>(await batch([entry(name,data)]))[0];
  const put=async(f,data)=>{
    assert.equal(f.upload_url,route+'/'+f.id+'/upload');
    const res=await fetch(base+f.upload_url,{method:'PUT',signal:AbortSignal.timeout(20000),headers:{authorization:'Bearer '+authorKey,'content-length':String(Buffer.byteLength(data))},body:data});
    const result=await res.json().catch(()=>null);
    report.http.push({at:now(),path:f.upload_url,method:'PUT',status:res.status,code:result?.code??null});
    assert.equal(res.status,200);
  };
  const finish=(f,data,digest=sha(data))=>post(route+'/'+f.id+'/finalize',{sha256:digest});
  const peer=f=>ok(route+'/'+f.id,reader);
  const bytes=async f=>{
    const a=await api(route+'/'+f.id+'/content',{...reader,binary:true});
    return {status:a.status,text:a.status===200?a.result.toString('utf8'):null,code:a.status===200?null:JSON.parse(a.result.toString('utf8')).code};
  };
  const ready=async(f,data)=>{await put(f,data);const a=await finish(f,data);assert.equal(a.status,200);assert.equal(a.result.status,'ready');};
  await goal('http-file-batch-mixed-slot-map','apps/engine/src/api/files-schemas.ts:130-147; '+spec+':228-248',
    'A mixed batch maps each input position to its existing file or a separate upload grant for new bytes.',async row=>{
    const oldText='Synthetic established batch content';
    const newText='New Zürich synthetic batch content';
    const old=await alloc('established',oldText);await ready(old,oldText);
    const [reused,fresh]=await batch([entry('known',oldText,true),entry('new',newText,true)]);
    await ready(fresh,newText);
    row.actual={reused:{id:reused.id,dedup:reused.dedup,url:reused.upload_url},fresh:{id:fresh.id,dedup:fresh.dedup,length:fresh.headers['content-length']},old:await bytes(old),new:await bytes(fresh)};
    assert.deepEqual(row.actual.reused,{id:old.id,dedup:true,url:''});
    assert.equal(fresh.dedup,false);assert.notEqual(fresh.id,old.id);
    assert.equal(row.actual.fresh.length,String(Buffer.byteLength(newText)));
    assert.equal(row.actual.old.text,oldText);assert.equal(row.actual.new.text,newText);
  });
  await goal('http-file-finalize-before-upload-recovers',spec+':251-273,295-311',
    'Finalizing an empty slot reports the missing object without consuming the slot, so normal upload and finalization can recover it.',async row=>{
    const data='Synthetic upload following a premature finalize';
    const f=await alloc('premature',data);
    const missing=await finish(f,data), state=(await peer(f)).status;
    await ready(f,data);
    row.actual={error:missing.status,code:missing.result?.code,state,readback:await bytes(f)};
    assert.equal(missing.status,404);assert.equal(missing.result.code,'not_found');
    assert.equal(state,'pending');assert.equal(row.actual.readback.text,data);
  });
  await goal('http-file-finalize-repeat-preserves-content',spec+':263-273,294-300; apps/engine/src/files/service/intake.ts:304-309',
    'A second finalize reports a conflict after publication and neither changes the content version nor makes the file unreadable.',async row=>{
    const data='Synthetic released content';
    const f=await alloc('repeat-finalize',data);await ready(f,data);
    const before=await peer(f), again=await finish(f,data), after=await peer(f);
    row.actual={status:again.status,code:again.result?.code,before:[before.version,before.sha256],after:[after.version,after.sha256],readback:await bytes(f)};
    assert.equal(again.status,409);assert.equal(again.result.code,'conflict');
    assert.deepEqual(row.actual.before,row.actual.after);
    assert.equal(row.actual.readback.text,data);
  });
  await goal('http-file-batch-rejects-invalid-entry-atomically','apps/engine/src/api/files-schemas.ts:115-132; '+spec+':206-230',
    'An invalid member rejects the entire batch without reserving the valid sibling; submitting that sibling alone then succeeds.',async row=>{
    const data='Synthetic atomic batch member';
    const good=entry('atomic-valid-member',data);
    const snapshot=()=>ok(route+'?q=atomic-valid-member',reader);
    const before=await snapshot(), rejected=await post(route+'/batch-create',{files:[good,{...good,filename:'atomic-invalid-member.txt',size_bytes:-1}]}), after=await snapshot();
    const [f]=await batch([good]);await ready(f,data);
    row.actual={status:rejected.status,code:rejected.result?.code,before:before.total,after:after.total,readback:await bytes(f)};
    assert.equal(rejected.status,400);assert.equal(rejected.result.code,'bad_request');
    assert.equal(before.total,0);assert.equal(after.total,0);assert.equal(row.actual.readback.text,data);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===4&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
