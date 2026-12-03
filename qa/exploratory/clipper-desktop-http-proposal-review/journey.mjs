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
  await goal('clipper-http-proposal-keeps-two-source-citations',guide+':119-123; '+proposalDoc+':355-369',
    'A proposal based on two clips reopens with the exact source URLs, author labels and item versions.',async row=>{
    const a=await clip('Harbor ferry timetable','First vessel departs at dawn.','https://ports.example.test/ferry',{source_author:'Équipe littorale'});
    const b=await clip('Regional relief depot','Supplies are shelved by aisle.','https://storage.example.test/depot',{source_author:'倉庫班'});
    assert.notEqual(a.id,b.id);
    const created=await draft([a,b],'Municipal reference collection');
    const saved=await getProposal(created.id);
    const citations=saved.revision.items.map(({id,version,source_url,source_author})=>({id,version,source_url,source_author}));
    row.actual={citations,state:saved.status};
    assert.deepEqual(citations.sort((x,y)=>x.id.localeCompare(y.id)),[a,b].map(x=>({id:x.id,version:x.version,source_url:x.original_snapshot.source_url,source_author:x.original_snapshot.source_author})).sort((x,y)=>x.id.localeCompare(y.id)));
    assert.equal(saved.status,'draft');
  });
  await goal('clipper-http-proposal-body-revision-changes-digest',guide+':129-133; '+proposalDoc+':378-406',
    'Editing proposal text produces a new revision and digest while retaining the same clip citation.',async row=>{
    const item=await clip('Island water ledger','Synthetic water balance March 12.','https://water.example.test/island');
    const title='Island water reference';
    const before=await draft([item],title,'March water bulletin.');
    const body='March water bulletin, with reviewed wording.';
    await ok(proposals+'/'+before.id,{...writer,method:'PATCH',body:{item_ids:[item.id],title,body,target:{name:title},expected_revision:before.current_revision}});
    const saved=await getProposal(before.id);
    row.actual={previous:before.current_revision,current:saved.current_revision,changed:before.revision.digest!==saved.revision.digest,body:saved.revision.body,items:saved.revision.items.map(x=>x.id)};
    assert.deepEqual(row.actual,{previous:before.current_revision,current:before.current_revision+1,changed:true,body,items:[item.id]});
  });
  await goal('clipper-http-proposal-draft-list-omits-rejected-history',proposalDoc+':43-45,268-280,502-528',
    'The draft-only list excludes rejected proposals, which remain readable as rejected records.',async row=>{
    const a=await collect('Municipal proposal archive', 'qa-proposal-history');
    const b=await clip('Library map correction','Synthetic stacks on floor three.','https://shelves.example.test/map');
    const retired=await draft([a],'Superseded note title');
    const keep=await draft([b],'Still open title');
    await ok(proposals+'/'+retired.id+'/reject',{...writer,method:'POST',body:{expected_revision:retired.current_revision}});
    const openIds=(await ok(proposals+'?status=draft',reader)).items.map(x=>x.id);
    const rejectedIds=(await ok(proposals+'?status=rejected',reader)).items.map(x=>x.id);
    row.actual={open:[openIds.includes(retired.id),openIds.includes(keep.id)],history:[rejectedIds.includes(retired.id),rejectedIds.includes(keep.id)],status:(await getProposal(retired.id)).status};
    assert.deepEqual(row.actual,{open:[false,true],history:[true,false],status:'rejected'});
  });
  await goal('desktop-http-proposal-rejects-empty-selection','apps/engine/src/api/operations/intake-representation.ts:181-188',
    'An empty selection cannot create a review proposal, while adding the intended note makes a corrected request succeed.',async row=>{
    const title='Empty selection correction';
    const item=await collect('Selected note for corrected request','qa-proposal-selection');
    const bad=await api(proposals,{...writer,method:'POST',body:{item_ids:[],title,body:'Synthetic review text.',target:{name:title}}});
    const count=(await ok(proposals+'?status=draft',reader)).items.filter(x=>x.revision.title===title).length;
    row.actual={status:bad.status,code:bad.result?.code,count};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',count:0});
    const saved=await draft([item],title);
    assert.deepEqual((await getProposal(saved.id)).revision.items.map(x=>x.id),[item.id]);
  });
  await goal('desktop-http-prepared-proposal-does-not-create-knowledge',guide+':121-133',
    'Preparing a desktop note for review does not create or publish an active knowledge source.',async row=>{
    const name='Synthetic Orchard Reference A498';
    const item=await collect('Orchard field note','qa-orchard');
    const sourceList=async()=>(await ok('/v1/knowledge-sources',reader)).items.filter(x=>x.name===name).length;
    const before=await sourceList();
    const saved=await draft([item],name,'Unique orchard specimen tally.');
    const status=await getProposal(saved.id);
    row.actual={before,after:await sourceList(),status:status.status,target:status.confirmed_target_id};
    assert.deepEqual(row.actual,{before:0,after:0,status:'draft',target:null});
  });
  await goal('desktop-http-proposal-retains-knowledge-destination-metadata','apps/engine/src/api/intake-schemas.ts:100-118; '+guide+':119-123',
    'Reopening a desktop proposal retains the selected knowledge destination name, category and tags separately from its review title.',async row=>{
    const item=await collect('Collection card for translation','qa-translation');
    const title='Review wording',target={name:'Katalog Zürich',category:'qa-handbooks',tags:['regional','reference']};
    const saved=await draft([item],title,'Synthetic data for a regional catalog.',target);
    const opened=await getProposal(saved.id);
    row.actual={title:opened.revision.title,target:opened.revision.target};
    assert.deepEqual(row.actual,{title,target});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
