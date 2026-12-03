import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/files';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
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
async function identity(label,role='member') {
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
  const payload=(filename,content_type,data)=>({filename,content_type,content_base64:Buffer.from(data).toString('base64')});
  const save=(...args)=>ok(route+'/inline',{...author,method:'POST',body:payload(...args)},201);
  const detail=id=>ok(route+'/'+id,reader);
  const history=id=>ok(route+'/'+id+'/versions',reader);
  const sha=x=>createHash('sha256').update(x).digest('hex');
  const httpDoc='apps/engine/src/http/routes/files.ts';
  const op='apps/engine/src/api/operations/files.ts';
  const content=id=>route+'/'+id+'/content';
  const full=async id=>(await ok(content(id),{...reader,binary:true})).toString('utf8');
  const restore=(id,version)=>api(route+'/'+id+'/versions/'+version+'/restore',{...author,method:'POST'});
  const replace=(id,name,body)=>ok(route+'/'+id+'/replace',{...author,method:'POST',body:payload(name,'text/plain',body)});
  await goal('http-file-open-ended-range-reads-tail',httpDoc+':364-389',
    'An open-ended byte request returns the rest of the file with its exact end and byte count.',async row=>{
    const source='Synthetic download tail: Zürich.';
    const item=await save('open-ended.txt','text/plain',source);
    const start=source.indexOf('Z');
    const r=await api(content(item.id),{...author,binary:true,headers:{range:'bytes='+start+'-'}});
    const total=Buffer.byteLength(source);
    row.actual={status:r.status,range:r.response.headers.get('content-range'),length:r.response.headers.get('content-length'),tail:r.result.toString(),full:await full(item.id)};
    assert.deepEqual(row.actual,{status:206,range:'bytes '+start+'-'+(total-1)+'/'+total,length:String(total-start),tail:'Zürich.',full:source});
  });
  await goal('http-file-out-of-bounds-range-recovers',httpDoc+':335-377',
    'A byte request starting exactly at EOF is rejected and a corrected request still retrieves the last byte.',async row=>{
    const source='Boundary ledger';
    const item=await save('end-boundary.txt','text/plain',source);
    const bad=await api(content(item.id),{...author,headers:{range:'bytes='+source.length+'-'}});
    const good=await api(content(item.id),{...reader,binary:true,headers:{range:'bytes='+(source.length-1)+'-'}});
    row.actual={status:bad.status,reason:bad.result?.code,recovered:good.status,last:good.result.toString(),source:await full(item.id)};
    assert.deepEqual(row.actual,{status:416,reason:'range_not_satisfiable',recovered:206,last:'r',source});
  });
  await goal('http-file-restore-current-version-is-noop',op+':337-375',
    'Attempting to restore the currently served version gives an explicit conflict without adding a revision.',async row=>{
    const item=await save('already-current.txt','text/plain','Original fixture');
    await replace(item.id,'already-current.txt','Current distinct fixture');
    const rejected=await restore(item.id,2);
    const version=(await detail(item.id)).version;
    row.actual={status:rejected.status,code:rejected.result?.code,version,body:await full(item.id)};
    assert.deepEqual(row.actual,{status:409,code:'current_version',version:2,body:'Current distinct fixture'});
    const accepted=await restore(item.id,1);
    assert.equal(accepted.status,200);assert.equal(await full(item.id),'Original fixture');
  });
  await goal('http-file-restore-unknown-version-preserves-history',op+':337-375',
    'Restoring a nonexistent revision returns not_found without mutating the existing version history.',async row=>{
    const item=await save('missing-version.txt','text/plain','Stock version alpha');
    await replace(item.id,'missing-version.txt','Stock version beta');
    const before=await history(item.id);
    const failed=await restore(item.id,9);
    row.actual={status:failed.status,code:failed.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(await history(item.id)),body:await full(item.id)};
    assert.deepEqual(row.actual,{status:404,code:'not_found',unchanged:true,body:'Stock version beta'});
    assert.equal((await restore(item.id,1)).status,200);
    assert.equal(await full(item.id),'Stock version alpha');
  });
  await goal('http-file-version-download-keeps-original-bytes','apps/engine/src/http/routes/files-manage.ts:37-72',
    'Downloading a historical revision returns its original text without rolling back the current download.',async row=>{
    const original='Previous Berlin opening times.';
    const revised='Current Tokyo opening times.';
    const item=await save('version-download.txt','text/plain',original);
    await replace(item.id,'version-download.txt',revised);
    const old=await ok(route+'/'+item.id+'/versions/1/content',{...author,binary:true});
    row.actual={old:old.toString(),current:await full(item.id),version:(await detail(item.id)).version};
    assert.deepEqual(row.actual,{old:original,current:revised,version:2});
  });
  await goal('http-file-statistics-adjust-after-deletion',op+':89-102; apps/engine/src/files/service/read.ts:172-208',
    'The live file total increases after an upload and returns to its previous value once the file is deleted.',async row=>{
    const total=async()=>(await ok(route+'/stats',reader)).total;
    const before=await total();
    const item=await save('live-total.txt','text/plain','Unique live statistics payload.');
    const uploaded=await total();
    const removed=await api(route+'/'+item.id,{...author,method:'DELETE'});
    const after=await total();
    row.actual={uploaded,after,deleted:removed.status,missing:(await api(route+'/'+item.id,reader)).status};
    assert.deepEqual(row.actual,{uploaded:before+1,after:before,deleted:204,missing:404});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
