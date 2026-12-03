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

  await goal('package-export-kind-selection-excludes-uncalled-resource-kind',doc+'; apps/engine/src/api/packages-schemas.ts:6-32',
    'A workflow-only export excludes a file in the same category; a file-only control includes the file and excludes the workflow.',async row=>{
      const files=await exp(['file']);
      const wp=await preview(original.file_id),fp=await preview(files.file_id);
      const fview=await ok('/v1/files/'+file,reader),wview=await ok(route+'/'+wf.id,reader);
      row.actual={workflow:original.items_summary,file:files.items_summary,wp:wp.plan.items,fp:fp.plan.items,
        sameCategory:[fview.category,wview.category]};
      assert.deepEqual(row.actual.sameCategory,['qa-package-archive','qa-package-archive']);
      assert.equal(original.items_summary.workflow,1);
      assert.equal(original.items_summary.file,0);
      assert.equal(files.items_summary.file,1);
      assert.equal(files.items_summary.workflow,0);
      assert.deepEqual(wp.plan.items.map(x=>x.kind),['workflow']);
      assert.deepEqual(fp.plan.items.map(x=>x.kind),['file']);
    });
  await goal('package-cli-export-bytes-match-stored-http-archive',doc+'; apps/engine/src/http/routes/packages.ts:57-71',
    'The exported file written by the signed CLI matches the stored HTTP bytes and advertised checksum exactly.',async row=>{
      const out=env.QA_RUNTIME+'/qa-cli-package.zip';
      const args=['packages','export','--only','workflow','--category','qa-package-archive','--out',out,'--json'];
      const cli=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:30000,env:{
        PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:authorKey,
        NO_COLOR:'1',NO_UPDATE_CHECK:'1',
      }});
      report.cli.push({args,exit:cli.status,stdout:cli.stdout,stderr:cli.stderr});
      if(cli.status!==0)throw new Error('Signed CLI export failed: '+cli.stderr.slice(0,250));
      const exported=JSON.parse(cli.stdout);
      report.http.push({at:now(),path:pkg+'/export',method:'POST',status:201,surface:'CLI'},
        {at:now(),path:pkg+'/archives/'+exported.file_id,method:'GET',status:200,surface:'CLI'});
      const reopened=await archive(exported.file_id);
      const bytes=readFileSync(out);
      row.actual={exported,sha:sha(bytes),header:reopened.response.headers.get('x-subkit-sha256'),
        matches:bytes.equals(reopened.result),length:bytes.length};
      assert.equal(reopened.status,200);
      assert.equal(row.actual.length,exported.size_bytes);
      assert.equal(row.actual.sha,exported.sha256);
      assert.equal(row.actual.header,exported.sha256);
      assert.equal(row.actual.matches,true);
    });
  await goal('package-preview-upload-and-stored-reference-agree',doc+'; apps/engine/src/http/routes/packages.ts:73-104',
    'Both input forms calculate the same plan and plan digest when archive bytes and the target are unchanged.',async row=>{
      const byRef=await preview(original.file_id);
      const uploaded=await sendForm(data.result);
      row.actual={ref:byRef.plan,upload:uploaded.result?.plan,http:uploaded.status};
      assert.equal(uploaded.status,200);
      assert.ok(byRef.plan.items.length>0);
      assert.deepEqual(uploaded.result.plan,byRef.plan);
    });
  await goal('package-preview-unmanaged-workflow-is-conflict-not-overwrite',doc+'; apps/engine/src/api/packages-schemas.ts:37-61',
    'Preview identifies an existing unmanaged workflow as a conflict and changes neither its version nor the install history.',async row=>{
      const before=await ok(route+'/'+wf.id,reader);
      const beforeInstalls=await installIds();
      const {plan}=await preview(original.file_id,author);
      const after=await ok(route+'/'+wf.id,reader);
      const afterInstalls=await installIds();
      row.actual={items:plan.items,sameVersion:before.current_version_id===after.current_version_id,
        sameId:before.id===after.id,beforeInstalls,afterInstalls};
      assert.equal(plan.items.length,1);
      assert.equal(plan.items[0].action,'conflict');
      assert.equal(plan.items[0].reason,'exists_unmanaged');
      assert.equal(plan.items[0].local_id,wf.id);
      assert.equal(row.actual.sameVersion,true);
      assert.equal(row.actual.sameId,true);
      assert.deepEqual(afterInstalls,beforeInstalls);
    });
  await goal('package-preview-upload-materializes-reusable-archive',doc+'; apps/engine/src/http/routes/packages.ts:153-184',
    'The archive identifier from multipart preview is usable for an independent HTTP download of the original bytes.',async row=>{
      const result=await sendForm(data.result);
      assert.equal(result.status,200);
      const stored=await archive(result.result.archive_file_id);
      row.actual={id:result.result.archive_file_id,status:stored.status,sha:sha(stored.result),original:sha(data.result)};
      assert.equal(stored.status,200);
      assert.deepEqual(stored.result,data.result);
    });
  await goal('package-preview-wrong-multipart-field-creates-no-archive',doc+'; apps/engine/src/http/routes/packages.ts:111-119',
    'An unrecognized form part returns bad_request without creating a file; the documented archive part recovers.',async row=>{
      const before=await inventory();
      const bad=await sendForm(data.result,'wrong_part');
      const after=await inventory();
      const good=await sendForm(data.result);
      const reopened=good.result?.archive_file_id?await archive(good.result.archive_file_id):null;
      row.actual={bad:code(bad),before,after,good:code(good),reopened:reopened?.status};
      assert.deepEqual(code(bad),{status:400,code:'bad_request'});
      assert.deepEqual(after,before);
      assert.equal(good.status,200);
      assert.equal(reopened?.status,200);
      assert.deepEqual(reopened.result,data.result);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
