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
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP intake',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  await goal('clipper-http-duplicate-source-intake',
    'web-clipper.en.md:103-111; existing Clipper issue #755',
    'Check the HTTP leg of the documented duplicate collection behavior with distinct capture IDs.',async row=>{
      const source_url='https://fixture.example.test/duplicate';
      const before=await inventory();
      const firstCapture=await post({...baseBody('Synthetic clip','Same source'),source_url});
      const secondCapture=await post({...baseBody('Synthetic clip','Same source'),source_url});
      const after=await inventory();
      const added=await Promise.all(after.filter(id=>!before.includes(id)).map(reopen));
      row.actual={first:status(firstCapture),second:status(secondCapture),sources:added.map(item=>item.original_snapshot.source_url)};
      assert.equal(firstCapture.status,201);
      assert.equal(secondCapture.status,409);
      assert.deepEqual(row.actual.sources,[source_url]);
    });

  await goal('desktop-http-intake-accepts-markdown-with-charset-parameter',
    'apps/engine/src/http/reference/subkit-desktop.en.md:135-146; apps/engine/src/http/reference/reference-files-results-signals.en.md:37-52; apps/engine/src/knowledge/intake-file.ts:38-57',
    'Explicit UTF-8 Markdown media type is normalized, with the Markdown body and bytes retained.',async row=>{
      const markdown='# Übergabe · 東京\n\n- Prüfen: Café\n';
      const bytes=Buffer.from(markdown);
      const filename='Übergabe.md';
      const uploaded=await api(route+'/file',{method:'POST',key:first.key,body:{
        client_request_id:randomUUID(),captured_at:now(),filename,content_type:'text/markdown; charset=utf-8',content_base64:bytes.toString('base64'),
      }});
      row.actual={uploaded:status(uploaded),expectedBody:markdown};
      assert.equal(uploaded.status,201);
      const saved=await reopen(uploaded.result.id);
      row.actual.saved=saved;
      assert.equal(saved.title,filename);
      assert.equal(saved.body,markdown);
      assert.equal(saved.attachment.filename,filename);
      assert.equal(saved.attachment.content_type,'text/markdown');
      assert.equal(saved.attachment.size_bytes,bytes.length);
      const fileId=saved.attachment.file_id;
      const files=(await ok('/v1/files',reader)).items;
      const matching=files.filter(file=>file.id===fileId||file.id==='fid_'+fileId);
      assert.equal(matching.length,1);
      const downloaded=await ok('/v1/files/'+matching[0].id+'/content',{...reader,binary:true});
      const hash=value=>createHash('sha256').update(value).digest('hex');
      Object.assign(row.actual,{expectedHash:hash(bytes),downloadHash:hash(downloaded)});
      assert.deepEqual(downloaded,bytes);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
