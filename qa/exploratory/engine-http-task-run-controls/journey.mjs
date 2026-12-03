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
  await goal('http-task-goal-only-search-selects-intended-definition',apiDoc+':113-129,223-239,274-280',
    'A goal-only search finds the intended definition without including another task with a similar name.',async row=>{
    const phrase='Archivprüfung Zürich';
    const a=await create('Synthetic records A',{goal:phrase});
    const b=await create('Synthetic records B',{goal:'Rotterdam records'});
    const found=await listing({q:phrase});
    const actual=await get(a.id), control=await get(b.id);
    row.actual={matches:found.items.map(x=>x.id),goal:actual.goal,other:control.goal};
    assert.deepEqual(row.actual,{matches:[a.id],goal:phrase,other:'Rotterdam records'});
  });
  await goal('http-task-page-limit-boundary-retains-catalog',apiDoc+':113-132',
    'A page size greater than 200 is rejected and a corrected request returns the existing entry.',async row=>{
    const task=await create('Catalog boundary example');
    const q='Catalog boundary example';
    const bad=await http(tasks+'?'+new URLSearchParams({q,limit:201}),peer);
    const good=await listing({q,limit:200});
    row.actual={status:bad.status,code:bad.result?.code,ids:good.items.map(x=>x.id),total:good.total};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',ids:[task.id],total:1});
  });
  const replace=async (task, name, patch={})=>ok(tasks+'/'+task.id,{...author,method:'PUT',body:{
    ...definition(name),expected_revision:task.revision,...patch,
  }});
  await goal('http-task-timezone-only-edit-recalculates-schedule',apiDoc+':136-142,404-433; apps/engine/src/tasks/service/tasks.ts:211-212,244-252',
    'Changing only the timezone of a recurring task is reported as a schedule change and persists the same cron expression.',async row=>{
    const cron='0 12 * * *', name='Timezone maintenance';
    const task=await create(name,{schedule_cron:cron,schedule_timezone:'Europe/Berlin'});
    const write=await replace(task,name,{schedule_cron:cron,schedule_timezone:'Asia/Kathmandu'});
    const stored=await get(task.id);
    row.actual={before:task.schedule_timezone,changed:write.schedule_changed,after:stored.schedule_timezone,cron:stored.schedule_cron};
    assert.deepEqual(row.actual,{before:'Europe/Berlin',changed:true,after:'Asia/Kathmandu',cron});
  });
  await goal('http-task-name-only-edit-does-not-reset-schedule',apiDoc+':136-142,404-433; apps/engine/src/tasks/service/tasks.ts:211-212,244-252',
    'Renaming a recurring task leaves the schedule unchanged and preserves its cron and timezone on readback.',async row=>{
    const schedule={schedule_cron:'5 10 * * *',schedule_timezone:'Europe/Paris'};
    const task=await create('Original route',schedule);
    const renamed=await replace(task,'Renamed route',schedule);
    const stored=await get(task.id);
    row.actual={changed:renamed.schedule_changed,name:stored.name,cron:stored.schedule_cron,zone:stored.schedule_timezone};
    assert.deepEqual(row.actual,{changed:false,name:'Renamed route',cron:schedule.schedule_cron,zone:schedule.schedule_timezone});
  });
  await goal('http-task-turn-budget-maximum-validates-before-creation','apps/engine/src/tasks/types.ts:134-149',
    'An execution turn budget above 100 does not create a task, but the maximum valid turn budget is retained.',async row=>{
    const name='Turn budget boundary';
    const rejected=await send(name,{max_turns:101});
    row.actual={status:rejected.status,code:rejected.result?.code,before:(await listing({q:name})).total};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',before:0});
    const accepted=await create(name,{max_turns:100});
    row.actual.saved=(await get(accepted.id)).max_turns;
    assert.equal(row.actual.saved,100);
  });
  await goal('http-task-deadline-minimum-validates-before-creation','apps/engine/src/tasks/types.ts:134-149',
    'A runtime deadline below five minutes creates no task, while five minutes is accepted and retained.',async row=>{
    const name='Deadline boundary';
    const rejected=await send(name,{run_deadline_minutes:4});
    row.actual={status:rejected.status,code:rejected.result?.code,before:(await listing({q:name})).total};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',before:0});
    const accepted=await create(name,{run_deadline_minutes:5});
    row.actual.saved=(await get(accepted.id)).run_deadline_minutes;
    assert.equal(row.actual.saved,5);
  });
} catch (error) {
  report.setup_error = String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
