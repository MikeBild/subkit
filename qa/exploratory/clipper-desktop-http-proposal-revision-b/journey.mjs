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


  const collect=async (title,category,extra={})=>ok(route,{method:'POST',key:first.key,
    body:{...baseBody(title,'Synthetic inbox body'),category,...extra}},201);
  const query=params=>route+'?'+new URLSearchParams(params);
  const ids=result=>result.items.map(item=>item.id).sort();
  const patch=(item,body)=>ok(route+'/'+item.id,{method:'PATCH',key:first.key,
    body:{expected_version:item.version,...body}});
  const send=body=>ok(route,{method:'POST',key:first.key,body},201);
  const clip=(title,body,url,extra={})=>send({...baseBody(title,body),source_url:url,...extra});
  const fileContract='apps/engine/src/api/operations/intake-files.ts';
  const file=(filename,content_type,bytes,extra={})=>ok(route+'/file',{key:first.key,method:'POST',
    body:{filename,content_type,content_base64:Buffer.from(bytes).toString('base64'),captured_at:now(),client_request_id:randomUUID(),...extra}},201);
  const download=fileId=>ok('/v1/files/'+fileId+'/content',{...reader,binary:true});
  const proposals='/v1/intake/proposals';
  const proposalDoc='apps/engine/src/api/operations/intake-proposals.ts';
  const guide='apps/engine/src/http/reference/web-clipper.en.md';
  const writer={key:first.key};
  const getProposal=id=>ok(proposals+'/'+id,reader);
  const draft=(items,title,body='Synthetic fact for later review.',target={name:title})=>ok(proposals,{...writer,method:'POST',body:{item_ids:items.map(x=>x.id),title,body,target}},201);
  const land='apps/engine/src/knowledge/intake.ts';
  const revise=(p,items,title,body,target={name:title},key=first.key)=>
    api(proposals+'/'+p.id,{key,method:'PATCH',body:{item_ids:items.map(x=>x.id),title,body,target,expected_revision:p.current_revision}});
  await goal('clipper-http-proposal-deduplicates-selected-source',guide+':119-122; '+land+':530-549',
    'A clip selected twice is represented by one citation, and a different selected clip retains its own citation.',async row=>{
    const a=await clip('Café opening hours','Opens daily at seven.','https://cafes.example.test/hours');
    const b=await clip('Market closing hours','Closes at eighteen.','https://markets.example.test/hours');
    const p=await draft([a,a,b],'Opening and closing hours');
    const saved=await getProposal(p.id);
    row.actual={ids:saved.revision.items.map(x=>x.id),urls:saved.revision.items.map(x=>x.source_url)};
    const expected=[a,b].sort((left,right)=>left.id.localeCompare(right.id));
    assert.deepEqual(row.actual.ids,expected.map(item=>item.id));
    assert.deepEqual(row.actual.urls,expected.map(item=>item.original_snapshot.source_url));
  });
  await goal('clipper-http-proposal-freshens-after-source-edit',guide+':132-133; '+land+':756-785',
    'After editing a cited clip, a reviewer sees a stale proposal and can save a new draft with the current source version.',async row=>{
    const a=await clip('Synthetic lane map','Lane starts at Pier A.','https://lanes.example.test/pier');
    const p=await draft([a],'Lane draft','Lane starts at Pier A.');
    const updated=await patch(a,{body:'Lane starts at Pier B.'});
    const stale=await getProposal(p.id);
    const response=await revise(p,[updated],'Lane draft','Lane starts at Pier B.');
    const saved=await getProposal(p.id);
    const reopened=await reopen(a.id);
    row.actual={stale:stale.status,revised:response.status,newStatus:saved.status,revision:saved.current_revision,cited:saved.revision.items[0]?.version,persisted:reopened.version};
    assert.equal(stale.status,'stale');
    assert.equal(response.status,200);
    assert.equal(saved.status,'draft');
    assert.equal(saved.current_revision,p.current_revision+1);
    assert.equal(saved.revision.items[0].version,reopened.version);
  });
  await goal('clipper-http-proposal-replaces-unselected-citation',guide+':119-133; '+proposalDoc+':378-406',
    'Revising the selected sources replaces one citation and preserves its still-selected sibling.',async row=>{
    const a=await clip('Old depot map','Original map.','https://maps.example.test/old');
    const b=await clip('Road map','Road map remains.','https://maps.example.test/road');
    const c=await clip('New depot map','Replacement map.','https://maps.example.test/new');
    const p=await draft([a,b],'Fresh depot map');
    const response=await revise(p,[c,b],'Fresh depot map','Replacement and road map.');
    const saved=await getProposal(p.id);
    row.actual={status:response.status,old:p.revision.items.map(x=>x.id),next:saved.revision.items.map(x=>x.id)};
    assert.equal(response.status,200);
    assert.deepEqual([...row.actual.old].sort(),[a.id,b.id].sort());
    assert.deepEqual([...row.actual.next].sort(),[c.id,b.id].sort());
    assert.ok(!row.actual.next.includes(a.id));
  });
  await goal('desktop-http-proposal-rejects-parallel-stale-revision',proposalDoc+':378-406; '+land+':756-785',
    'Two saves based on the same Desktop proposal revision produce exactly one persisted winner and one conflict.',async row=>{
    const note=await collect('Shift switch note','dispatch-qa');
    const p=await draft([note],'Shift switch instructions');
    const edit=['First edit: shift starts at noon.','Second edit: shift starts at dusk.'];
    const answers=await Promise.all(edit.map((body,i)=>revise(p,[note],'Shift switch instructions',body,undefined,i?observer.key:first.key)));
    const saved=await getProposal(p.id);
    const winner=answers.findIndex(x=>x.status===200);
    row.actual={statuses:answers.map(x=>x.status),codes:answers.map(x=>x.result?.code??null),saved:saved.revision.body,revision:saved.current_revision};
    assert.deepEqual([...row.actual.statuses].sort(),[200,409]);
    assert.equal(answers.find(x=>x.status===409).result.code,'conflict');
    assert.equal(saved.current_revision,p.current_revision+1);
    assert.equal(saved.revision.body,edit[winner]);
  });
  await goal('desktop-http-proposal-reopens-rejected-note-in-new-draft',proposalDoc+':288-314,502-529; '+land+':919-947',
    'Rejecting a proposal leaves its source note available to a separately created draft.',async row=>{
    const note=await collect('Dispatch handover note','dispatch-qa');
    const old=await draft([note],'Incorrect handover destination');
    await ok(proposals+'/'+old.id+'/reject',{...writer,method:'POST',body:{expected_revision:old.current_revision}});
    const newDraft=await draft([note],'Revised handover destination');
    const [rejected,saved]=await Promise.all([getProposal(old.id),getProposal(newDraft.id)]);
    row.actual={oldId:rejected.id,newId:saved.id,old:rejected.status,new:saved.status,source:saved.revision.items[0]?.id};
    assert.notEqual(saved.id,rejected.id);
    assert.equal(rejected.status,'rejected');
    assert.equal(saved.status,'draft');
    assert.equal(row.actual.source,note.id);
  });
  await goal('desktop-http-proposal-retargets-existing-knowledge-version',proposalDoc+':378-406; apps/engine/src/api/intake-schemas.ts:100-117', 
    'Retargeting a desktop proposal to an existing knowledge bundle retains that version and does not modify its content.',async row=>{
    const note=await collect('Equipment note proposal','dispatch-qa');
    const seeded=await ok('/v1/knowledge-sources/bundle',{...writer,method:'POST',body:{slug:'equipment-reference',name:'Equipment reference',files:[{path:'/inventory.md',content:'# Inventory\n\nOne synthetic lamp.'}]}},200);
    const path='/v1/knowledge-sources/'+seeded.knowledge_source.id+'/content';
    const before=await ok(path,reader);
    const p=await draft([note],'New equipment handbook');
    const target={knowledge_source_id:seeded.knowledge_source.id,expected_version:before.version};
    const response=await revise(p,[note],'New equipment handbook','Propose two lamps.',target);
    const saved=await getProposal(p.id);
    const after=await ok(path,reader);
    row.actual={status:response.status,target:saved.revision.target,before:before.version,after:after.version,documents:after.documents.map(x=>x.path)};
    assert.equal(response.status,200);
    assert.deepEqual(saved.revision.target,target);
    assert.deepEqual(after,before);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
