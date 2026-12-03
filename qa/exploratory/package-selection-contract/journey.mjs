import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {createHash} from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', cli: [], executions: [], http: [], attempts: [] };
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

  async function zipManifest(id,label) {
    const reply=await archive(id);
    assert.equal(reply.status,200);
    const path=env.QA_RUNTIME+'/'+label+'.zip';
    writeFileSync(path,reply.result);
    const unzip=entry=>{
      const r=spawnSync('unzip',['-p',path,entry],{timeout:10000});
      assert.equal(r.status,0);
      return r.stdout;
    };
    return {manifest:JSON.parse(unzip('manifest.json').toString('utf8')),unzip};
  }
  async function fixture(slug,category) {
    const item=await ok(route,{...author,method:'POST',body:{slug,name:slug,
      steps:[{kind:'transform',id:'answer',language:'javascript',expression:'return 28;'}]}},201);
    await ok(route+'/'+item.id+'/metadata',{...author,method:'PATCH',body:{category}});
    return item;
  }
  const peer=await fixture('qa-active-peer','qa-package-archive');
  const second=await fixture('qa-second','qa-second-category');
  await fixture('qa-excluded','qa-excluded-category');
  const cats=['qa-package-archive','qa-second-category'];
  const byCategories=categories=>ok(pkg+'/export',{...author,method:'POST',body:{kinds:['workflow'],categories}},201);
  const keys=m=>m.items.map(x=>x.key).sort();
  const expectedKeys=[slug,peer.slug,second.slug].sort();
  const selectDoc=doc+'; apps/engine/src/identity/portability/collect.ts:513-541';
  const manifestDoc=doc+'; apps/engine/src/identity/portability/export.ts:40-80';
  const cliEnv={PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,
    SUBKIT_API_KEY:authorKey,NO_COLOR:'1',NO_UPDATE_CHECK:'1'};
  await goal('package-multiple-category-selection-exports-union',selectDoc,
    'A CLI export of two categories includes both sets of workflows and excludes the third.',async row=>{
      const args=['packages','export','--only','workflow','--category',cats.join(','),'--out',env.QA_RUNTIME+'/cli.zip','--json'];
      const cli=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:30000,env:cliEnv});
      report.cli.push({args,exit:cli.status,stdout:cli.stdout,stderr:cli.stderr});
      assert.equal(cli.status,0);
      const exported=JSON.parse(cli.stdout);
      report.http.push({at:now(),path:pkg+'/export',method:'POST',status:201,surface:'CLI'},
        {at:now(),path:pkg+'/archives/'+exported.file_id,method:'GET',status:200,surface:'CLI'});
      const stored=await zipManifest(exported.file_id,'cli-readback');
      row.actual={keys:keys(stored.manifest)};
      assert.deepEqual(row.actual.keys,expectedKeys);
    });
  await goal('package-duplicate-category-arguments-do-not-duplicate-members',selectDoc,
    'Repeating an export category leaves the selected membership and canonical package ID unchanged.',async row=>{
      const a=await byCategories(cats);
      const b=await byCategories([cats[0],cats[1],cats[0]]);
      const x=(await zipManifest(a.file_id,'dedup-control')).manifest;
      const y=(await zipManifest(b.file_id,'dedup-repeat')).manifest;
      row.actual={control:keys(x),repeat:keys(y),controlId:x.package_id,repeatId:y.package_id};
      assert.deepEqual(row.actual.control,expectedKeys);
      assert.deepEqual(row.actual.repeat,expectedKeys);
      assert.equal(y.package_id,x.package_id);
    });
  await goal('package-content-identity-stable-on-repeated-export',manifestDoc,
    'Without resource changes, repeated exports retain the manifest content digest and version.',async row=>{
      const a=await byCategories(cats);
      const b=await byCategories(cats);
      const x=(await zipManifest(a.file_id,'stable-one')).manifest;
      const y=(await zipManifest(b.file_id,'stable-two')).manifest;
      row.actual={first:x.content_digest,second:y.content_digest,firstVersion:x.version,secondVersion:y.version};
      assert.deepEqual(keys(x),expectedKeys);
      assert.deepEqual(keys(y),expectedKeys);
      assert.match(x.content_digest,/^[a-f0-9]{64}$/);
      assert.equal(x.content_digest,y.content_digest);
      assert.equal(x.version,y.version);
    });
  await goal('package-file-manifest-blob-preserves-original-binary',manifestDoc,
    'A selected file has a separate ZIP blob whose bytes and SHA-256 reconcile with the original synthetic upload.',async row=>{
      const entry=await exp(['file']);
      const stored=await zipManifest(entry.file_id,'file-blob');
      const items=stored.manifest.items.filter(x=>x.kind==='file');
      assert.equal(items.length,1);
      const item=items[0];
      assert.equal(typeof item.blob_path,'string');
      const bytes=stored.unzip(item.blob_path);
      const expected=Buffer.from('QA package fixture content');
      row.actual={blob:item.blob_path,recorded:item.blob_sha256,actual:sha(bytes),expected:sha(expected)};
      assert.equal(item.blob_sha256,sha(bytes));
      assert.ok(bytes.equals(expected));
    });
  await goal('package-export-manifest-identifies-origin-release',manifestDoc,
    'The exported manifest gives the originating Engine release, matching the signed release version.',async row=>{
      const manifest=(await zipManifest(original.file_id,'origin')).manifest;
      const release=JSON.parse(readFileSync(env.QA_RESULTS+'/release.json','utf8'));
      row.actual={recorded:manifest.source?.engine_version,expected:release.tag};
      assert.equal(typeof row.actual.recorded,'string');
      assert.equal(row.actual.recorded.replace(/^v/,''),release.tag.replace(/^v/,''));
    });
  await goal('package-export-excludes-archived-workflow',doc+'; apps/engine/src/identity/portability/collect.ts:300-318',
    'Archiving one workflow removes it from category exports while the active workflow remains.',async row=>{
      const before=(await zipManifest((await exp(['workflow'])).file_id,'before-archive')).manifest;
      await ok(route+'/'+wf.id+'/metadata',{...author,method:'PATCH',body:{lifecycle:'archived'}});
      const archived=await ok(route+'/'+wf.id,reader);
      const after=(await zipManifest((await exp(['workflow'])).file_id,'after-archive')).manifest;
      row.actual={before:keys(before),after:keys(after),lifecycle:archived.lifecycle};
      assert.equal(archived.lifecycle,'archived');
      assert.deepEqual(row.actual.before,[slug,peer.slug].sort());
      assert.deepEqual(row.actual.after,[peer.slug]);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
