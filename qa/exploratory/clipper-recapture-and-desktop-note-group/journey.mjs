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
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  const filter=async params=>(await ok(route+'?'+new URLSearchParams(params),reader)).items.map(item=>item.id).sort();
  const patch=(id,fields)=>api(route+'/'+id,{method:'PATCH',key:first.key,body:fields});

  const docs='apps/engine/src/http/reference/collect-ideas-and-turn-them-into-knowledge-or-skills.en.md';
  await goal('clipper-http-recapture-discarded-page-creates-review-item',
    docs+':27-37,59-60',
    'Collecting a page again after discarding it creates a reviewable item while the original stays discarded.',async row=>{
      const category='qa-recapture';
      const source_url='https://capture.example.test/archived-brochure';
      const capture=(title,body)=>post({...baseBody(title,body),category,source_url});
      const first=await capture('Earlier brochure','A synthetic note about warehouse logistics.');
      if(first.status!==201) throw new Error('Initial fixture capture failed');
      const previous=await reopen(first.result.id);
      const discarded=await patch(previous.id,{expected_version:previous.version,state:'discarded'});
      assert.equal(discarded.status,200);
      assert.deepEqual(await filter({category,state:'collected'}),[]);
      const second=await capture('Updated brochure','A synthetic excerpt about summer opening times.');
      const kept=await reopen(previous.id);
      const visible=await filter({category,state:'collected'});
      const fresh=second.status===201?await reopen(second.result.id):null;
      row.actual={response:status(second),discarded:{id:kept.id,state:kept.state,body:kept.body},visible,
        fresh:fresh&&{id:fresh.id,state:fresh.state,body:fresh.body,source_url:fresh.original_snapshot.source_url}};
      assert.equal(second.status,201);
      assert.notEqual(fresh.id,previous.id);
      assert.deepEqual(visible,[fresh.id]);
      assert.equal(kept.state,'discarded');
      assert.equal(kept.body,previous.body);
      assert.equal(fresh.original_snapshot.source_url,source_url);
      assert.equal(fresh.body,'A synthetic excerpt about summer opening times.');
    });
  await goal('desktop-http-category-does-not-group-addressless-note',
    docs+':39-49,64-66; apps/engine/src/api/operations/intake-representation.ts:57-62',
    'An addressless quick note stays ungrouped in the same category as a browser capture with a website group.',async row=>{
      const category='qa-topic-readback';
      const note=await post({...baseBody('Frühstück · 東京','Entwurf: **Rückfrage** zum Termin'),category});
      const clip=await post({...baseBody('Synthetic browser page','Exterior maintenance overview'),
        category,source_url:'https://reference.example.test/building'});
      if(note.status!==201 || clip.status!==201) throw new Error('Grouping fixture failed to create both entries');
      const list=(await ok(route+'?'+new URLSearchParams({category}),reader)).items;
      const project=({id,category,group_key})=>({id,category,group_key});
      row.actual={list:list.map(project),note:project(await reopen(note.result.id)),clip:project(await reopen(clip.result.id))};
      assert.deepEqual(row.actual.note,{id:note.result.id,category,group_key:null});
      assert.deepEqual(row.actual.clip,{id:clip.result.id,category,group_key:'site:reference.example.test'});
      assert.deepEqual(row.actual.list.sort((a,b)=>a.id.localeCompare(b.id)),
        [row.actual.note,row.actual.clip].sort((a,b)=>a.id.localeCompare(b.id)));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
