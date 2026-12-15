import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP intake',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  await allowWorkspaceEgress({base,prefix,cookie});
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});


  const doc='apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md';
  const reportDoc='apps/engine/src/feedback/core/report.ts';
  const feedback=prefix+'/v1/feedback';
  const submit=body=>api(feedback,{session:true,method:'POST',body:{client_request_id:randomUUID(),kind:'other',...body}});
  const fields=row=>row.original_snapshot?.body??row.body;
  const listing=async()=>(await ok(route+'?category=feedback&limit=100',reader)).items;
  const files=async()=>(await ok('/v1/files?limit=100',reader)).items;
  const attachment=(filename,text)=>({filename,content_base64:Buffer.from(text).toString('base64')});
  const headline='Idée · Zürich 倉庫';
  const message=headline+'\n\nDeux lignes de contrôle.';
  const diagnostic={client_kind:'desktop',platform:'Synthetic Desktop',recent_errors:[
    {code:'DEPOT_UNAVAILABLE',at:'2026-11-24T08:00:00.000Z'},
    {code:'REPRISE_RÉUSSIE',at:'2026-11-24T08:03:00.000Z'}]};
  const initial=await submit({kind:'idea',message,diagnostics:diagnostic});
  assert.equal(initial.status,201);
  await goal('desktop-http-feedback-kind-projects-correct-inbox-title',doc+':128-143; '+reportDoc+':7-24','The Desktop report keeps its idea kind and localized message in the feedback Inbox',async row=>{
    const stored=await reopen(initial.result.intake_item_id);
    row.actual={title:stored.title,category:stored.category,body:fields(stored)};
    assert.equal(row.actual.title,'Idea: '+headline);
    assert.equal(row.actual.category,'feedback');
    assert.ok(row.actual.body.startsWith(message+'\n\n'));
    assert.match(row.actual.body,/- Kind: idea/);
  });
  await goal('desktop-http-feedback-diagnostics-preserves-client-and-error-order',doc+':136-140; '+reportDoc+':29-47','A Desktop diagnostic stores the client and the supplied error timeline in order',async row=>{
    const stored=await reopen(initial.result.intake_item_id);
    const chunk=fields(stored).split('## Diagnostics')[1]??'';
    row.actual={diagnostics:chunk};
    assert.match(chunk,/- Client: desktop/);
    assert.match(chunk,/- Platform: Synthetic Desktop/);
    const positions=diagnostic.recent_errors.map(x=>chunk.indexOf(x.at+' '+x.code));
    assert.ok(positions[0]>=0&&positions[1]>positions[0]);
  });
  await goal('desktop-http-feedback-max-length-rejects-oversized-text-and-recovers',doc+':133-143','Reject a 5001-character report without filing it, then store exactly 5000 characters when corrected',async row=>{
    const id=randomUUID();
    const prefixText='Length check: ';
    const body=prefixText+'x'.repeat(5000-prefixText.length);
    const before=(await listing()).length;
    const bad=await submit({client_request_id:id,message:body+'x'});
    const unchanged=(await listing()).length;
    const good=await submit({client_request_id:id,message:body});
    assert.equal(good.status,201);
    const saved=await reopen(good.result.intake_item_id);
    row.actual={before,unchanged,status:bad.status,code:bad.result?.code,replay:good.result.replayed,accepted:fields(saved).split('\n\n## Report')[0].length};
    assert.deepEqual(row.actual,{before,unchanged:before,status:400,code:'bad_request',replay:false,accepted:5000});
  });
  await goal('desktop-http-feedback-stale-offline-timestamp-uses-server-time','apps/engine/src/api/operations/feedback.ts:65-73; apps/engine/src/feedback/service.ts:82-87','An offline report older than 30 days is stored with server capture time',async row=>{
    const prior=new Date(Date.now()-45*24*3600_000).toISOString();
    const start=Date.now();
    const receipt=await submit({message:'Old offline fixture queued for support.',created_on_device_at:prior});
    const end=Date.now();
    assert.equal(receipt.status,201);
    const saved=await reopen(receipt.result.intake_item_id);
    const captured=saved.original_snapshot.captured_at;
    row.actual={prior,captured,start:new Date(start).toISOString(),end:new Date(end).toISOString()};
    assert.notEqual(captured,prior);
    assert.ok(Date.parse(captured)>=start&&Date.parse(captured)<=end);
  });
  await goal('desktop-http-feedback-multiple-text-files-retain-downloadable-bytes',doc+':137-143; '+reportDoc+':74-85','Two permitted text attachments stay distinct and their original bytes reopen through Files',async row=>{
    const samples=[['dispatcher-note.txt','Grüße aus Zürich.'],['queue-settings.json','{"city":"東京","lamps":4}']];
    const accepted=await submit({message:'Two synthetic reference attachments.',attachments:samples.map(x=>attachment(...x))});
    assert.equal(accepted.status,201);
    const saved=await reopen(accepted.result.intake_item_id);
    const inventory=await files();
    const readback=[];
    for(const [filename] of samples){
      const entry=inventory.find(x=>x.filename===filename);
      assert.ok(entry);
      const payload=await ok('/v1/files/'+entry.id+'/content',{...reader,binary:true});
      readback.push({filename,text:payload.toString('utf8'),listed:fields(saved).includes(filename)});
    }
    row.actual={attachments:readback};
    assert.deepEqual(readback,samples.map(([filename,text])=>({filename,text,listed:true})));
  });
  await goal('desktop-http-feedback-unsupported-attachment-leaves-no-partial-item',doc+':137-143; apps/engine/src/feedback/service.ts:160-179','Mixing a valid file and an unsupported one refuses the whole report without persisting either file',async row=>{
    const before={notes:(await listing()).length,files:(await files()).map(x=>x.id).sort()};
    const bad=await submit({message:'Do not file this synthetic mixed batch.',attachments:[
      attachment('should-not-persist.txt','Synthetic valid companion.'),
      attachment('not-a-supported-format.foo','Synthetic unsupported fixture.')]});
    const after={notes:(await listing()).length,files:(await files()).map(x=>x.id).sort()};
    row.actual={before,after,status:bad.status,code:bad.result?.code,reason:bad.result?.details?.reason};
    assert.equal(bad.status,422);
    assert.equal(row.actual.reason,'attachment_type');
    assert.deepEqual(after,before);
    assert.ok(before.notes>=4&&before.files.length>=2);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
