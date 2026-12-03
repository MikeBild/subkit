import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  const schema='apps/engine/src/api/operations/feedback.ts';
  const accepted=async body=>{
    const r=await submit(body);
    assert.equal(r.status,201);
    return r.result;
  };
  const note=body=>body.split('\n\n## Report')[0];
  await goal('desktop-http-feedback-future-device-time-uses-server-clock',schema+':64-70; apps/engine/src/feedback/service.ts:78-87',
    'A future-dated feedback report is stored with the server capture time, not the future device time.',async row=>{
    const future=new Date(Date.now()+3600000).toISOString();
    const start=Date.now();
    const result=await accepted({message:'Synthetic fast-clock feedback.',created_on_device_at:future});
    const end=Date.now();
    const stored=(await reopen(result.intake_item_id)).original_snapshot.captured_at;
    row.actual={future,stored,start,end};
    assert.notEqual(stored,future);assert.ok(Date.parse(stored)>=start&&Date.parse(stored)<=end);
  });
  await goal('desktop-http-feedback-assigns-receipt-when-client-id-omitted',schema+':56-63,117-123,229-237',
    'A feedback request without a client identifier receives a generated receipt that identifies the stored report.',async row=>{
    const result=await accepted({client_request_id:undefined,message:'Synthetic server-assigned receipt.'});
    const stored=await reopen(result.intake_item_id);
    row.actual={generated:result.id,stored:fields(stored).includes('- Report id: '+result.id),replayed:result.replayed};
    assert.match(result.id,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
    assert.equal(row.actual.stored,true);assert.equal(row.actual.replayed,false);
  });
  await goal('desktop-http-feedback-retains-app-and-server-version',schema+':26-39; '+reportDoc+':29-47',
    'When the Desktop client supplies distinct app and server versions, they appear under the right diagnostic labels.',async row=>{
    const versions={app_version:'13.1.1',server_version:'13.1.2',client_kind:'desktop'};
    const result=await accepted({message:'Synthetic diagnostics for version comparison.',diagnostics:versions});
    const source=fields(await reopen(result.intake_item_id)).split('## Diagnostics')[1];
    row.actual={source};
    assert.match(source,/- App version: 13\.1\.1/);
    assert.match(source,/- Server version: 13\.1\.2/);
    assert.match(source,/- Client: desktop/);
  });
  await goal('desktop-http-feedback-without-attachments-does-not-create-files',schema+':73-88; '+reportDoc+':74-85',
    'Submitting only feedback text does not create any file or attachment section.',async row=>{
    const before=(await files()).map(x=>x.id).sort();
    const result=await accepted({message:'Synthetic feedback alone leaves the file catalog intact.'});
    const saved=await reopen(result.intake_item_id);
    row.actual={unchanged:JSON.stringify(before)===JSON.stringify((await files()).map(x=>x.id).sort()),attachment:fields(saved).includes('## Attachments'),message:note(fields(saved))};
    assert.deepEqual(row.actual,{unchanged:true,attachment:false,message:'Synthetic feedback alone leaves the file catalog intact.'});
  });
  await goal('desktop-http-feedback-attachment-count-over-limit-is-atomic',schema+':73-86; apps/engine/src/feedback/core/attachments.ts:1',
    'Submitting four attachments instead of at most three refuses the report before any attachment or intake item is persisted.',async row=>{
    const before={files:(await files()).map(x=>x.id).sort(),items:(await listing()).map(x=>x.id).sort()};
    const filesToSend=Array.from({length:4},(_,i)=>attachment('file-number-'+i+'.txt','Synthetic boundary payload '+i));
    const rejected=await submit({message:'Synthetic attachment count boundary.',attachments:filesToSend});
    const after={files:(await files()).map(x=>x.id).sort(),items:(await listing()).map(x=>x.id).sort()};
    row.actual={status:rejected.status,code:rejected.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(after)};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',unchanged:true});
  });
  await goal('desktop-http-feedback-empty-diagnostic-block-is-omitted',reportDoc+':29-47,70-77',
    'An empty diagnostic object creates no blank diagnostics heading and the feedback text remains readable.',async row=>{
    const message='Synthetic report with no diagnostic values.';
    const result=await accepted({message,diagnostics:{}});
    const stored=fields(await reopen(result.intake_item_id));
    row.actual={message:note(stored),diagnostics:stored.includes('## Diagnostics')};
    assert.deepEqual(row.actual,{message,diagnostics:false});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
