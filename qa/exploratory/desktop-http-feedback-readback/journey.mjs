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
  await goal('desktop-http-feedback-long-title-keeps-full-message',reportDoc+':14-25,50-71',
    'Long first lines are abbreviated for the inbox title without truncating the stored feedback text.',async row=>{
    const head='Warehouse inspection '.repeat(8).trim();
    const message=head+'\n\nSecond line for Zürich.';
    const receipt=await accepted({kind:'bug',message});
    const saved=await reopen(receipt.intake_item_id);
    row.actual={title:saved.title,body:note(fields(saved))};
    assert.deepEqual(row.actual,{title:'Bug report: '+head.slice(0,119).trimEnd()+'…',body:message});
  });
  await goal('desktop-http-feedback-diagnostics-error-limit-recovers',schema+':40-51; '+reportDoc+':5-8,29-47',
    'A report with more than ten diagnostic events is refused without filing, while ten events succeed.',async row=>{
    const message='Diagnostic count boundary marker.';
    const recent_errors=Array.from({length:11},(_,i)=>({code:'SYNTHETIC_EVENT_'+i,at:'2026-11-26T00:01:00.000Z'}));
    const count=async()=>(await listing()).filter(x=>fields(x).includes(message)).length;
    const invalid=await submit({message,diagnostics:{client_kind:'desktop',recent_errors}});
    row.actual={status:invalid.status,code:invalid.result?.code,before:await count()};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',before:0});
    const receipt=await accepted({message,diagnostics:{client_kind:'desktop',recent_errors:recent_errors.slice(0,10)}});
    const stored=fields(await reopen(receipt.intake_item_id));
    assert.equal((stored.match(/SYNTHETIC_EVENT_/g)??[]).length,10);
    assert.ok(!stored.includes('SYNTHETIC_EVENT_10'));assert.equal(await count(),1);
  });
  await goal('desktop-http-feedback-offset-time-keeps-instant',schema+':64-70; apps/engine/src/feedback/service.ts:82-87',
    'A recent offline timestamp with a non-hour offset is preserved as the same absolute instant.',async row=>{
    const utc=new Date(Date.now()-3600000);
    const local=new Date(utc.valueOf()+345*60000).toISOString().replace('Z','+05:45');
    const receipt=await accepted({message:'Timestamp control for offline feedback.',created_on_device_at:local});
    const saved=await reopen(receipt.intake_item_id);
    row.actual={local,stored:saved.original_snapshot.captured_at,expected:utc.toISOString()};
    assert.equal(row.actual.stored,row.actual.expected);
  });
  await goal('desktop-http-feedback-attachment-name-trims-padding',schema+':73-86; '+reportDoc+':74-85',
    'An attachment with a padded name appears under its trimmed filename and retains its original bytes.',async row=>{
    const filename='regional-stock-note.txt', text='Synthetic stock entries for Malmö.';
    const receipt=await accepted({message:'Attachment name padding control.',attachments:[attachment('  '+filename+'  ',text)]});
    const item=await reopen(receipt.intake_item_id);
    const saved=(await files()).find(x=>x.filename===filename);
    assert.ok(saved);
    const data=await ok('/v1/files/'+saved.id+'/content',{...reader,binary:true});
    row.actual={name:saved.filename,reopened:data.toString('utf8'),reference:fields(item).includes('- '+filename+' (')};
    assert.deepEqual(row.actual,{name:filename,reopened:text,reference:true});
  });
  await goal('desktop-http-feedback-receipt-identifies-stored-report',schema+':117-124; '+reportDoc+':59-71',
    'The feedback receipt links to the exact stored inbox item and that item includes the same report ID.',async row=>{
    const message='Fresh receipt for synthetic records.';
    const receipt=await accepted({message});
    const stored=await reopen(receipt.intake_item_id);
    row.actual={personDidNotReplay:!receipt.replayed,item:stored.id,message:note(fields(stored)),reportIdOnItem:fields(stored).includes('- Report id: '+receipt.id)};
    assert.deepEqual(row.actual,{personDidNotReplay:true,item:receipt.intake_item_id,message,reportIdOnItem:true});
  });
  await goal('desktop-http-feedback-invalid-kind-does-not-create-report',schema+':71-73; '+reportDoc+':3-6',
    'An unsupported feedback kind does not write a report or change a previous report.',async row=>{
    const before=(await listing()).map(x=>x.id).sort();
    const invalid=await submit({kind:'unsupported',message:'Rejected kind marker.'});
    const after=(await listing()).map(x=>x.id).sort();
    row.actual={status:invalid.status,code:invalid.result?.code,unchanged:JSON.stringify(before)===JSON.stringify(after),prior:before.length};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',unchanged:true,prior:5});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
