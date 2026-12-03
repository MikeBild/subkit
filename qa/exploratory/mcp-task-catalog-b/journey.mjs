import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'MCP with independent Engine HTTP readback', http: [], mcp: [], attempts: [] };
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
  const client = new Client(base,'Synthetic task operator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const tasks='/v1/tasks';
  const docs='apps/engine/src/api/operations/task-tool-contract.ts';
  const op='apps/engine/src/api/operations/tasks.ts';
  const create=(name,extra={})=>ok(tasks,{...author,method:'POST',body:{...definition(name),...extra}},201);
  const detail=id=>ok(tasks+'/'+id,peer);
  const list=query=>ok(tasks+'?'+new URLSearchParams(query),peer);
  const find=(query,limit)=>tool('find_task',{query,...(limit?{limit}:{})});
  const catalog=options=>tool('list_tasks',options);
  const get=id=>tool('get_task',{id});
  const ids=xs=>xs.map(x=>x.id);
  const a=await create('QA Alpine A',{category:'task-catalog'});
  const b=await create('QA Alpine B',{category:'task-catalog'});
  const control=await create('QA Harbor',{
    category:'task-catalog',description:'Révision du matin — 東京',
    goal:'Verify the fictional inventory count.',
  });
  await goal('mcp-task-search-limit-preserves-total-and-returned-count',docs+':29-41,75-82; '+op+':276-305',
    'A one-row MCP task search reports the total of all matching tasks and does not include nonmatching titles.',async row=>{
    const capped=await find('QA Alpine',1), all=await find('QA Alpine',20);
    const comparison=await list({q:'QA Alpine',sort:'name',order:'asc'});
    row.actual={capped:{total:capped.total,returned:capped.returned,ids:ids(capped.tasks)},unlimited:ids(all.tasks),http:ids(comparison.items)};
    assert.deepEqual(row.actual.capped,{total:2,returned:1,ids:[a.id]});
    assert.deepEqual(row.actual.unlimited,[a.id,b.id]);assert.deepEqual(row.actual.http,row.actual.unlimited);
  });
  await goal('mcp-task-search-no-match-returns-empty-task-collection',docs+':75-82; '+op+':274-305',
    'A phrase that matches no task returns an empty result with a zero count, and the same session can then find a real task.',async row=>{
    const query='QA missing needle 86341',miss=await find(query), independent=await list({q:query});
    const hit=await find('Révision du matin — 東京');
    row.actual={total:miss.total,returned:miss.returned,items:ids(miss.tasks),http:independent.total,recovered:ids(hit.tasks)};
    assert.deepEqual(row.actual,{total:0,returned:0,items:[],http:0,recovered:[control.id]});
  });
  await goal('mcp-task-archived-inventory-is-explicit-and-omits-the-active-sibling',docs+':14-28,67-74; '+op+':436-461',
    'An archived task only appears in the explicitly archived listing and remains independently readable as history.',async row=>{
    const archived=await create('Archived suite target',{category:'qa-archive'}), sibling=await create('Active suite control',{category:'qa-archive'});
    await ok(tasks+'/'+archived.id,{...author,method:'DELETE'});
    const hidden=await catalog({category:'qa-archive'}), retired=await catalog({category:'qa-archive',lifecycle:'archived'});
    const independent=await detail(archived.id);
    row.actual={active:ids(hidden.tasks),archived:ids(retired.tasks),httpLifecycle:independent.lifecycle};
    assert.deepEqual(row.actual,{active:[sibling.id],archived:[archived.id],httpLifecycle:'archived'});
  });
  await goal('mcp-task-detail-keeps-full-localized-plan-and-cockpit-link',docs+':9-11,83-90; '+op+':337-349',
    'The MCP task detail preserves the localized plan, completion criterion and usable Cockpit path for the same saved ID.',async row=>{
    const plan=definition('irrelevant').plan;
    plan.title='Vérifier 東京';plan.steps[0].label='Compter les pièces à Zürich';
    const saved=await create('Inventaire Zürich',{plan,done_when:'Vérification terminée — 12 pièces'});
    const found=await get(saved.id), independent=await detail(saved.id);
    row.actual={path:found.cockpit_path,plan:found.task.plan,done:found.task.done_when,bindings:found.task.bindings};
    assert.equal(found.task.id,saved.id);assert.deepEqual(found.task.plan,independent.plan);
    assert.equal(found.task.plan.title,plan.title);assert.equal(found.task.done_when,'Vérification terminée — 12 pièces');
    assert.deepEqual(found.task.bindings,independent.bindings);assert.equal(found.cockpit_path,'/cockpit/tasks/'+saved.id);
  });
  await goal('mcp-task-detail-refreshes-revision-in-existing-tool-session',docs+':83-90; '+op+':404-433',
    'A task detail opened again in the same tool session supplies the new revision and content after another administrator saves a definition.',async row=>{
    const original=await create('Before synthetic handover'),old=await get(original.id);
    const next=await ok(tasks+'/'+original.id,{...peer,method:'PUT',body:{...definition('Après handover'),expected_revision:original.revision}});
    const visible=await get(original.id), saved=await detail(original.id);
    row.actual={before:[old.task.name,old.task.revision],after:[visible.task.name,visible.task.revision],
      independent:[saved.name,saved.revision],written:[next.name,next.revision]};
    assert.deepEqual(row.actual.before,['Before synthetic handover',original.revision]);
    assert.deepEqual(row.actual.after,['Après handover',original.revision+1]);
    assert.deepEqual(row.actual.after,row.actual.written);assert.deepEqual(row.actual.after,row.actual.independent);
  });
  await goal('mcp-task-inventory-displays-absolute-once-time-and-recurring-zone',docs+':67-74; '+op+':185-203',
    'MCP shows distinct one-time and recurring schedule forms with the stored absolute time and specified time zone.',async row=>{
    const when='2090-06-10T08:10:00.000Z',zone='Asia/Kathmandu',cron='29 8 * * *';
    const once=await create('QA Scheduled Once',{category:'qa-timetable',schedule_run_at:when});
    const recurring=await create('QA Scheduled Recurring',{category:'qa-timetable',schedule_cron:cron,schedule_timezone:zone});
    const result=await catalog({category:'qa-timetable'});
    const project=t=>({once:t.schedule_run_at,cron:t.schedule_cron,zone:t.schedule_timezone});
    row.actual={mcp:result.tasks.map(project),http:(await Promise.all([detail(once.id),detail(recurring.id)])).map(project)};
    assert.deepEqual(ids(result.tasks),[once.id,recurring.id]);
    assert.deepEqual(row.actual.mcp,[{once:when,cron:null,zone:null},{once:null,cron,zone}]);
    assert.deepEqual(row.actual.mcp,row.actual.http);
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
