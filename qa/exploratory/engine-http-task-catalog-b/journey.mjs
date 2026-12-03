import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Engine HTTP with independent second editor', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');
let cookie, prefix, csrf;

async function http(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? ''));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

function definition(name) {
  const goal = 'Review a synthetic inventory tally.';
  return {
    name, goal, done_when: 'Report the tally', environment: 'dev',
    plan: { title: 'Review', goal, cancelled: false, completion_step_id: null, steps: [{
      id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null,
      criterion: { kind: 'assessment', description: 'Tally reviewed', result: null },
    }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
  };
}
try {
  const local = await http('/v1/identity/local-session', { method:'POST', headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  }, body:{device_id:randomUUID(),device_label:'Synthetic task catalog',owner:{name:'Fixture owner'}} });
  assert.equal(local.status,200);
  cookie = local.response.headers.getSetCookie()[0].split(';')[0];
  prefix = '/cockpit/i/' + local.result.installation_id + '/api';
  const session = {session:true};
  csrf = (await ok(prefix+'/v1/cockpit/bootstrap',session)).csrf_token;
  const owner = await ok(prefix+'/v1/identity/whoami',session);
  async function keyFor(id, name) {
    return (await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
      owner_kind:'user',owner_id:id,name,scopes:['*','mcp:authoring','mcp:admin'],
    }},201)).plaintext_key;
  }
  const author = {key:await keyFor(owner.id,'Fixture curator')};
  const reader = await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
    email:'knowledge-observer@example.test',display_name:'Independent knowledge reader',role:'admin',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
  assert.notEqual(owner.id,reader.id);
  const peer = {key:await keyFor(reader.id,'Independent knowledge reader')};
  const tasks='/v1/tasks';
  const apiDoc='apps/engine/src/api/operations/tasks.ts';
  const send=(name,extra={})=>http(tasks,{...author,method:'POST',body:{...definition(name),...extra}});
  const create=(name,extra={})=>ok(tasks,{...author,method:'POST',body:{...definition(name),...extra}},201);
  const listing=(query={},who=peer)=>ok(tasks+'?'+new URLSearchParams(query),who);
  const get=(id,who=peer)=>ok(tasks+'/'+id,who);
  const snapshot=({id,name,description,revision})=>({id,name,description,revision});
  const update=(t,name,opts={})=>http(tasks+'/'+t.id,{...(opts.who??author),method:'PUT',
    body:{...definition(name),description:opts.description??null,expected_revision:t.revision}});
  await goal('http-task-catalog-pages-sorted-category-without-leaking-other-category',apiDoc+':113-132,223-239',
    'The HTTP list paginates a name-sorted category and its total excludes a task in another category.',async row=>{
    const c=await create('C Task',{category:'reading-set'}),a=await create('A Task',{category:'reading-set'}),b=await create('B Task',{category:'reading-set'});
    const other=await create('B Neighbor',{category:'unselected'});
    const filter={category:'reading-set',sort:'name',order:'asc'};
    const pages=[];
    for(const offset of [0,1,2,3]) pages.push(await listing({...filter,offset,limit:1}));
    const control=await listing({category:'unselected'});
    row.actual={pages:pages.map(p=>({names:p.items.map(i=>i.name),total:p.total})),control:control.items.map(i=>i.name)};
    assert.deepEqual(pages.flatMap(p=>p.items.map(i=>i.id)),[a.id,b.id,c.id]);
    assert.deepEqual(pages.map(p=>p.total),[3,3,3,3]);
    assert.ok(control.items.some(i=>i.id===other.id));
  });
  await goal('http-task-description-search-reopens-localized-definition',apiDoc+':113-132,223-239,274-280',
    'An exact localized phrase that only exists in a description finds its task, not an unrelated control.',async row=>{
    const phrase='Révision 東京';
    const found=await create('Summary label',{description:'Monthly '+phrase+' – synthetic'});
    const control=await create('Neighbor label',{description:'Monthly Rotterdam'});
    const match=await listing({q:phrase}), independent=await get(found.id);
    row.actual={matched:match.items.map(i=>i.id),task:snapshot(independent),control:(await get(control.id)).description};
    assert.deepEqual(row.actual.matched,[found.id]);
    assert.equal(independent.description,'Monthly '+phrase+' – synthetic');assert.ok(!independent.name.includes(phrase));
    assert.equal(row.actual.control,'Monthly Rotterdam');
  });
  await goal('http-task-stale-definition-replacement-keeps-winning-edit',apiDoc+':404-433; apps/engine/src/tasks/service/tasks.ts:201-213',
    'A revision conflict rejects the stale replacement and independent readback confirms the first accepted edit.',async row=>{
    const initial=await create('Original task');
    const secondEditor=await get(initial.id);
    const first=await update(initial,'Won — Zürich',{description:'Original accepted edit'});
    const stale=await update(secondEditor,'Lost edit',{who:peer,description:'Must not persist'});
    const final=await get(initial.id);
    row.actual={accepted:first.status,stale:stale.status,reason:stale.result?.code,first:snapshot(first.result),final:snapshot(final)};
    assert.equal(first.status,200);assert.equal(stale.status,409);assert.equal(stale.result?.code,'task_revision_conflict');
    assert.deepEqual(row.actual.first,row.actual.final);assert.equal(final.name,'Won — Zürich');
    assert.equal(final.revision,initial.revision+1);
  });
  await goal('http-task-schedule-rejects-unknown-zone-and-recovers',
    'apps/engine/src/tasks/core/schedule.ts:157-174; apps/engine/src/tasks/service/tasks.ts:76-82',
    'An unsupported timezone is rejected with timezone_invalid and cannot create a task. Correcting it to Asia/Kathmandu preserves the chosen cron and zone.',async row=>{
    const name='Fractional-zone control',cron='20 4 * * *';
    const denied=await send(name,{schedule_cron:cron,schedule_timezone:'Mars/Olympus'});
    const unseen=await listing({q:name});
    row.actual={status:denied.status,reason:denied.result?.code,total:unseen.total};
    assert.equal(denied.status,400);assert.equal(denied.result?.code,'timezone_invalid');assert.equal(unseen.total,0);
    const accepted=await create(name,{schedule_cron:cron,schedule_timezone:'Asia/Kathmandu'});
    const read=await get(accepted.id);
    row.actual.recovered={cron:read.schedule_cron,zone:read.schedule_timezone,once:read.schedule_run_at};
    assert.deepEqual(row.actual.recovered,{cron,zone:'Asia/Kathmandu',once:null});
  });
  await goal('http-task-schedule-rejects-simultaneous-once-and-recurring',
    'apps/engine/src/tasks/types.ts:94-115,130-149',
    'A task with both a cron and a one-time start is rejected. The corrected one-time task has no recurring schedule.',async row=>{
    const name='One startup only',time='2090-03-19T11:12:00.000Z';
    const denied=await send(name,{schedule_cron:'0 9 * * *',schedule_run_at:time});
    const unseen=await listing({q:name});
    row.actual={status:denied.status,reason:denied.result?.code,total:unseen.total};
    assert.equal(denied.status,400);assert.equal(denied.result?.code,'bad_request');assert.equal(unseen.total,0);
    const accepted=await create(name,{schedule_run_at:time});
    const read=await get(accepted.id);
    row.actual.recovered={cron:read.schedule_cron,once:read.schedule_run_at};
    assert.deepEqual(row.actual.recovered,{cron:null,once:time});
  });
  await goal('http-task-catalog-pause-filter-reconciles-resumed-sibling',apiDoc+':459-525; apps/engine/src/tasks/types.ts:175-185',
    'A paused task remains visible as active, with an explicit pause marker. Resuming clears its marker independently of a sibling.',async row=>{
    const target=await create('Pause catalog target'),sibling=await create('Pause catalog neighbor');
    const url=tasks+'/'+target.id;
    await ok(url+'/pause',{...author,method:'POST'});
    const after=await listing({lifecycle:'active',q:'Pause catalog'});
    const affected=after.items.find(x=>x.id===target.id),unaffected=after.items.find(x=>x.id===sibling.id);
    const separatelyPaused=await get(target.id);
    await ok(url+'/resume',{...author,method:'POST'});
    const read=await get(target.id);
    row.actual={paused:affected?.paused_at,detail:separatelyPaused.paused_at,sibling:unaffected?.paused_at,resumed:read.paused_at,lifecycle:read.lifecycle};
    assert.ok(affected?.paused_at);assert.equal(row.actual.detail,row.actual.paused);assert.equal(row.actual.sibling,null);
    assert.equal(row.actual.resumed,null);assert.equal(row.actual.lifecycle,'active');
  });
} catch (error) {
  report.setup_error = String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
