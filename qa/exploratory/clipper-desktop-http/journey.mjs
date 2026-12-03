import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/intake/items';
const docs = 'apps/engine/src/http/reference/reference-files-results-signals.en.md';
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
  report.http.push({ at: now(), path, method, status: response.status,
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
const shape = row => ({ id:row.id,title:row.title,body:row.body,attachment:row.attachment });
const sha = value => createHash('sha256').update(value).digest('hex');
const ids = value => (value.items ?? value).map(row=>row.id).sort();
const payload = (filename, data, fields = {}) => ({
  client_request_id:randomUUID(),captured_at:now(),filename,
  content_type:'text/plain',content_base64:data.toString('base64'),...fields,
});
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic Clipper and Desktop HTTP',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const writer=await identity('collector');
  const independent=await identity('reader');
  assert.notEqual(writer.id, independent.id);
  const reader={key:independent.key};
  const post = body=>api(route+'/file',{method:'POST',body,key:writer.key});
  const reopen = id=>ok(route+'/'+id,reader);
  const download = async id=>{
    const inventory=await ok('/v1/files',reader);
    const found=ids(inventory).filter(candidate=>candidate===id||candidate==='fid_'+id);
    assert.equal(found.length,1);
    return {canonicalId:found[0],hash:sha(await ok('/v1/files/'+found[0]+'/content',{...reader,binary:true}))};
  };
  await goal('clipper-http-download-exact-engine-version',
    'apps/engine/src/http/reference/web-clipper.en.md:31-43; apps/engine/src/http/routes/install-clipper.ts:39-50',
    'An anonymous HTTP download returns a valid ZIP whose digest matches its header and whose extension version matches the independently signed release archive.',async row=>{
      const asset = env.QA_RUNTIME+'/clipper-release.zip';
      const downloaded = env.QA_RUNTIME+'/clipper-http.zip';
      const zipManifest = path => JSON.parse(execFileSync('unzip',['-p',path,'manifest.json'],{encoding:'utf8'}));
      const expected = zipManifest(asset);
      const reply = await api('/install/clipper.zip',{binary:true});
      const header = reply.response.headers.get('x-subkit-sha256');
      row.actual = {status:reply.status,contentType:reply.response.headers.get('content-type'),header,
        downloadedSha256:sha(reply.result),referenceSha256:sha(readFileSync(asset)),expectedVersion:expected.version};
      assert.equal(reply.status,200);
      assert.equal(row.actual.contentType,'application/zip');
      assert.equal(row.actual.downloadedSha256,header);
      writeFileSync(downloaded,reply.result);
      execFileSync('unzip',['-tq',downloaded]);
      const manifest = zipManifest(downloaded);
      Object.assign(row.actual,{version:manifest.version,manifestVersion:manifest.manifest_version,zipIntegrity:true});
      assert.equal(manifest.version,expected.version);
      assert.equal(manifest.manifest_version,expected.manifest_version);
    });

  await goal('desktop-http-pdf-inbox-keeps-binary-original-and-readable-summary',
    docs+':37-58; apps/engine/src/http/reference/subkit-desktop.en.md:135-146',
    'A PDF appears as a one-line filename summary with an exact, downloadable attachment. Non-PDF bytes labeled application/pdf get 422 and create neither an item nor a file.',async row=>{
      const filename='Übergabe 東京.pdf';
      const pdf=execFileSync('python3',['-c',`
import sys
from reportlab.pdfgen import canvas
document=canvas.Canvas(sys.stdout.buffer, invariant=1)
document.drawString(72,720,"Synthetic QA handover")
document.showPage()
document.save()
`]);
      const inventory=async()=>({items:ids(await ok(route,reader)),files:ids(await ok('/v1/files',reader))});
      const before=await inventory();
      const wrong=await post(payload(filename,Buffer.from('Synthetic text only'),{content_type:'application/pdf'}));
      const afterRejected=await inventory();
      const accepted=await post(payload(filename,pdf,{content_type:'application/pdf'}));
      row.actual={before,afterRejected,rejected:{status:wrong.status,code:wrong.result?.code},
        accepted:{status:accepted.status,code:accepted.result?.code},expectedHash:sha(pdf)};
      assert.deepEqual(row.actual.rejected,{status:422,code:'content_type_mismatch'});
      assert.deepEqual(afterRejected,before);
      assert.equal(accepted.status,201);
      const saved=shape(await reopen(accepted.result.id));
      row.actual.saved=saved;
      const stored=await download(saved.attachment.file_id);
      row.actual.download=stored;
      row.actual.afterAccepted=await inventory();
      assert.equal(saved.title,filename);
      assert.ok(!saved.body.includes('\n'));
      assert.ok(saved.body.includes(filename));
      assert.equal(saved.attachment.filename,filename);
      assert.equal(saved.attachment.content_type,'application/pdf');
      assert.equal(saved.attachment.size_bytes,pdf.length);
      assert.equal(stored.hash,sha(pdf));
      assert.deepEqual(row.actual.afterAccepted.items,[...before.items,saved.id].sort());
      assert.deepEqual(row.actual.afterAccepted.files,[...before.files,stored.canonicalId].sort());
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
