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
  await goal('package-export-empty-category-does-not-fall-back-to-all',doc+'; apps/engine/src/api/packages-schemas.ts:16-32',
    'Explicitly exporting an unpopulated category produces a package with no items, while a populated control exports its workflow.',async row=>{
      const selected=await ok(pkg+'/export',{...author,method:'POST',body:{
        kinds:['workflow'],categories:['qa-no-resources-in-this-block'],
      }},201);
      const empty=await zipManifest(selected.file_id,'empty');
      const control=await zipManifest(original.file_id,'populated');
      row.actual={emptySummary:selected.items_summary,emptyItems:empty.manifest.items,control:control.manifest.items.map(x=>x.key)};
      assert.ok(Object.values(selected.items_summary).every(n=>n===0));
      assert.deepEqual(empty.manifest.items,[]);
      assert.deepEqual(row.actual.control,[slug]);
    });
  await goal('package-archive-manifest-reconciles-embedded-workflow-digest',doc+'; apps/engine/src/identity/portability/export.ts:40-80',
    'The manifest identifies the selected workflow with an exact payload checksum and the content digest matches export metadata.',async row=>{
      const stored=await zipManifest(original.file_id,'manifest');
      const items=stored.manifest.items;
      assert.equal(items.length,1);
      const found=items[0];
      const binary=stored.unzip(found.path);
      const calculated=sha(binary);
      row.actual={key:found.key,kind:found.kind,digest:stored.manifest.content_digest,exportDigest:original.content_digest,
        claimed:found.sha256,calculated,containsFixture:binary.toString('utf8').includes('return 28;')};
      assert.equal(found.key,slug);
      assert.equal(found.kind,'workflow');
      assert.equal(calculated,found.sha256);
      assert.equal(stored.manifest.content_digest,original.content_digest);
      assert.equal(row.actual.containsFixture,true);
    });
  await goal('package-content-digest-changes-after-definition-revision',doc+'; apps/engine/src/identity/portability/export.ts:40-80',
    'An updated workflow creates a different package content digest and the prior archive retained its prior workflow bytes.',async row=>{
      const changed=await ok(route+'/'+wf.id,{...author,method:'PUT',body:{
        slug,name:'Package local control',category:'qa-package-archive',
        steps:[{kind:'transform',id:'answer',language:'javascript',expression:'return 61;'}],
      }});
      const again=await exp(['workflow']);
      const prior=await zipManifest(original.file_id,'before-revision');
      const next=await zipManifest(again.file_id,'after-revision');
      const oldBytes=prior.unzip(prior.manifest.items[0].path);
      const newBytes=next.unzip(next.manifest.items[0].path);
      const read=await ok(route+'/'+wf.id,reader);
      row.actual={before:original.content_digest,after:again.content_digest,oldHasPrior:oldBytes.toString().includes('return 28;'),
        newHasRevision:newBytes.toString().includes('return 61;'),version:read.current_version_id};
      assert.notEqual(original.content_digest,again.content_digest);
      assert.equal(row.actual.oldHasPrior,true);
      assert.equal(row.actual.newHasRevision,true);
      assert.equal(read.current_version_id,changed.current_version_id);
    });
  await goal('package-download-advertises-private-named-zip',
    'apps/engine/src/http/routes/packages.ts:57-71,140-152; '+doc,
    'A stored package downloads as a named ZIP attachment with a private, non-cacheable response.',async row=>{
      const second=await archive(original.file_id);
      const h=second.response.headers;
      row.actual={http:second.status,cache:h.get('cache-control'),filename:h.get('content-disposition'),
        type:h.get('content-type'),length:Number(h.get('content-length')),same:second.result.equals(data.result)};
      assert.equal(second.status,200);
      assert.equal(row.actual.cache,'private, no-store');
      assert.match(row.actual.filename,/^attachment; filename="[^"]+\.zip"$/);
      assert.equal(row.actual.type,'application/zip');
      assert.equal(row.actual.length,original.size_bytes);
      assert.equal(row.actual.same,true);
    });
  await goal('package-archive-route-rejects-ordinary-file-and-preserves-it',
    'apps/engine/src/http/routes/packages.ts:57-71; apps/engine/src/identity/portability/registry.ts:27-42; apps/engine/src/api/operations/package.ts:85-91',
    'An ordinary file ID returns not_found on the package route without changing the original file, while a real archive is downloadable.',async row=>{
      const before=await api('/v1/files/'+file+'/content',{...reader,binary:true});
      const refusal=await api(pkg+'/archives/'+file,adminRead);
      const after=await api('/v1/files/'+file+'/content',{...reader,binary:true});
      const good=await archive(original.file_id);
      row.actual={refusal:code(refusal),before:sha(before.result),after:sha(after.result),good:good.status};
      assert.equal(before.status,200);
      assert.equal(after.status,200);
      assert.equal(before.result.toString(),'QA package fixture content');
      assert.deepEqual(code(refusal),{status:404,code:'not_found'});
      assert.deepEqual(after.result,before.result);
      assert.equal(good.status,200);
      assert.deepEqual(good.result,data.result);
    });
  await goal('package-conflict-only-apply-does-not-record-install',doc+'; apps/engine/src/api/packages-schemas.ts:101-117; apps/engine/src/identity/portability/apply.ts:529-541',
    'Applying a reviewed conflict-only plan reports the conflict, does not record an installation, and preserves the same workflow revision.',async row=>{
      const before=await ok(route+'/'+wf.id,reader);
      const history=await installIds();
      const reviewed=await preview(original.file_id);
      const applied=await ok(pkg+'/import/apply',{...author,method:'POST',body:{
        archive_file_id:original.file_id,expected_plan_digest:reviewed.plan.plan_digest,
      }});
      const after=await ok(route+'/'+wf.id,reader);
      const afterHistory=await installIds();
      row.actual={plan:reviewed.plan.summary,applied,history,afterHistory,prior:before.current_version_id,after:after.current_version_id};
      assert.equal(reviewed.plan.summary.conflict,1);
      assert.equal(applied.summary.conflict,1);
      assert.equal(applied.summary.create+applied.summary.update,0);
      assert.equal(applied.install_id,null);
      assert.deepEqual(afterHistory,history);
      assert.equal(after.current_version_id,before.current_version_id);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
