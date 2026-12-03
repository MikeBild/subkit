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
  await goal('http-file-upload-checksum-matches-byte-stream',
    'apps/engine/src/api/files-schemas.ts:55-62; apps/engine/src/http/routes/files.ts:335-349',
    'A retrieved file advertises the SHA-256 of its actual byte stream, including multibyte text.',async row=>{
    const data='Synthetic Zürich · 東京\n';
    const file=await save('qa-checksum.txt','text/plain',data);
    const stored=await detail(file.id);
    const bytes=await ok(route+'/'+file.id+'/content',{...reader,binary:true});
    row.actual={stored:stored.sha256,source:sha(data),download:sha(bytes),size:stored.size_bytes,bytes:bytes.length};
    assert.equal(row.actual.stored,row.actual.source);
    assert.equal(row.actual.download,row.actual.source);
    assert.equal(row.actual.size,row.actual.bytes);
  });
  await goal('http-file-bounded-range-returns-exact-inclusive-slice',
    'apps/engine/src/http/routes/files.ts:335-389',
    'A closed byte range returns precisely its inclusive endpoints and range headers, leaving the full download unchanged.',async row=>{
    const data='0123456789abcdefghijklmnopqrstuvwxyz';
    const file=await save('qa-byte-slice.txt','text/plain',data);
    const r=await api(route+'/'+file.id+'/content',{...author,binary:true,headers:{range:'bytes=7-12'}});
    const full=await ok(route+'/'+file.id+'/content',{...reader,binary:true});
    row.actual={status:r.status,length:r.response.headers.get('content-length'),range:r.response.headers.get('content-range'),slice:r.result.toString(),full:full.toString()};
    assert.deepEqual(row.actual,{status:206,length:'6',range:'bytes 7-12/36',slice:'789abc',full:data});
  });
  await goal('http-file-history-keeps-original-name-and-media-type',
    'apps/engine/src/api/operations/files.ts:314-333; apps/engine/src/api/files-schemas.ts:270-290',
    'Replacing content with a different filename and media type leaves the original filename and media type in history.',async row=>{
    const original=await save('qa-history-original.txt','text/plain','Synthetic previous format');
    await ok(route+'/'+original.id+'/replace',{...author,method:'POST',body:payload('qa-history-replacement.json','application/json','{"value":8}')});
    const versions=(await history(original.id)).items.map(x=>({version:x.version,filename:x.filename,type:x.content_type,current:x.current}));
    row.actual={versions};
    assert.deepEqual(versions,[{version:2,filename:'qa-history-replacement.json',type:'application/json',current:true},{version:1,filename:'qa-history-original.txt',type:'text/plain',current:false}]);
  });
  await goal('http-file-first-version-is-current-on-create',
    'apps/engine/src/api/operations/files.ts:314-333; apps/engine/src/api/files-schemas.ts:89-92',
    'A file with no replacement already exposes exactly one current version, version one.',async row=>{
    const file=await save('qa-first-revision.txt','text/plain','Synthetic initial file');
    const independently=await detail(file.id);
    const versions=(await history(file.id)).items.map(x=>({version:x.version,current:x.current}));
    row.actual={save:file.version,independent:independently.version,versions};
    assert.equal(independently.version,1);
    assert.equal(file.version,1);
    assert.deepEqual(versions,[{version:1,current:true}]);
  });
  await goal('http-file-unused-upload-has-empty-usage',
    'apps/engine/src/api/files-schemas.ts:245-260; apps/engine/src/api/operations/files.ts:379-399',
    'An unattached upload exists in the file inventory but shows no workflows, conversations or other links.',async row=>{
    const file=await save('qa-unused-upload.txt','text/plain','Synthetic unattached upload');
    const inventory=await ok(route+'?q=qa-unused-upload',reader);
    const usage=await ok(route+'/'+file.id+'/usage',reader);
    row.actual={inventory:inventory.items.map(x=>x.id),usage};
    assert.deepEqual(row.actual.inventory,[file.id]);
    assert.deepEqual(usage.workflows,[]);
    assert.deepEqual(usage.conversations,[]);
    assert.equal(usage.other,0);
  });
  await goal('http-file-uncategorized-filter-excludes-classified-peer',
    'apps/engine/src/api/catalog-metadata.ts:4,63-76 and apps/engine/src/api/files-schemas.ts:197-209',
    'The uncategorized filter returns the unclassified file and excludes a similarly named classified peer.',async row=>{
    const a=await save('qa-classification-a.txt','text/plain','Synthetic draft uncategorized');
    const b=await save('qa-classification-b.txt','text/plain','Synthetic independent report');
    await ok(route+'/'+b.id,{...author,method:'PATCH',body:{category:'qa-categorized'}});
    const filter=category=>ok(route+'?'+new URLSearchParams({q:'qa-classification',category}),reader);
    const uncategorized=await filter('other'), categorized=await filter('qa-categorized');
    const ids=x=>x.items.map(row=>row.id);
    row.actual={uncategorized:ids(uncategorized),categorized:ids(categorized)};
    assert.deepEqual(row.actual.uncategorized,[a.id]);
    assert.deepEqual(row.actual.categorized,[b.id]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
