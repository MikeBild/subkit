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
  await goal('mcp-task-pause-reason-matches-independent-task-state',docs+':67-74; '+op+':185-204,459-491',
    'Pausing a task exposes the same nonempty reason in MCP inventory and HTTP detail without pausing its neighbor.',async row=>{
    const target=await create('Pause reason target',{category:'qa-pause-mcp'}), sibling=await create('Pause reason neighbor',{category:'qa-pause-mcp'});
    const before=await detail(target.id);
    await ok(tasks+'/'+target.id+'/pause',{...author,method:'POST'});
    const current=await detail(target.id);
    const view=(await catalog({category:'qa-pause-mcp'})).tasks;
    const selected=view.find(t=>t.id===target.id), control=view.find(t=>t.id===sibling.id);
    row.actual={before:before.paused_reason,mcp:selected.paused_reason,http:current.paused_reason,paused:selected.paused,control:control.paused};
    assert.equal(row.actual.before,null);assert.equal(row.actual.paused,true);assert.equal(row.actual.control,false);
    assert.ok(row.actual.http);assert.equal(row.actual.mcp,row.actual.http);
  });
  await goal('mcp-task-scheduled-next-start-matches-http',docs+':67-74; '+op+':185-204',
    'A future once-only task reports its actual next-start instant consistently across MCP inventory and independent HTTP.',async row=>{
    const when='2090-05-10T15:30:00.000Z';
    const target=await create('Future inspection marker',{category:'qa-next-start',schedule_run_at:when});
    const selected=(await catalog({category:'qa-next-start'})).tasks.find(t=>t.id===target.id);
    const current=await detail(target.id);
    row.actual={mcp:selected.next_start_at,http:current.next_start_at,scheduled:current.schedule_run_at};
    assert.deepEqual(row.actual,{mcp:when,http:when,scheduled:when});
  });
  await goal('mcp-task-never-run-has-no-standing-grant-or-result',op+':312-351',
    'A never-started synthetic task has neither a latest run nor live standing permission in MCP or HTTP detail.',async row=>{
    const target=await create('Unstarted inspection marker');
    const chosen=(await get(target.id)).task, current=await detail(target.id);
    const view=x=>({id:x.id,latest:x.latest_run,grant:x.grant_live});
    row.actual={mcp:view(chosen),http:view(current)};
    assert.deepEqual(row.actual.http,{id:target.id,latest:null,grant:false});assert.deepEqual(row.actual.mcp,row.actual.http);
  });
  await goal('mcp-task-inventory-reflects-production-environment',docs+':67-74; '+op+':185-204',
    'MCP inventory distinguishes development and production definitions without starting either task.',async row=>{
    const a=await create('Env development',{category:'qa-mcp-env',environment:'dev'});
    const b=await create('Env production',{category:'qa-mcp-env',environment:'prod'});
    const view=({id,environment,latest_run})=>({id,environment,latest_run});
    row.actual={mcp:(await catalog({category:'qa-mcp-env'})).tasks.map(view),http:(await Promise.all([detail(a.id),detail(b.id)])).map(view)};
    assert.deepEqual(row.actual.http,[{id:a.id,environment:'dev',latest_run:null},{id:b.id,environment:'prod',latest_run:null}]);
    assert.deepEqual(row.actual.mcp,row.actual.http);
  });
  await goal('mcp-task-list-offset-past-end-retains-total',docs+':14-28,67-74; '+op+':185-204,245-272',
    'Moving past the last task produces an empty page without changing the catalog total.',async row=>{
    const task=await create('Offset boundary fixture',{category:'qa-mcp-offset'});
    const page=await catalog({category:'qa-mcp-offset',limit:1,offset:1});
    const first=await catalog({category:'qa-mcp-offset',limit:1,offset:0});
    const http=await list({category:'qa-mcp-offset',limit:1,offset:1});
    row.actual={mcp:ids(page.tasks),total:page.total,http:ids(http.items),directTotal:http.total,first:ids(first.tasks)};
    assert.deepEqual(row.actual,{mcp:[],total:1,http:[],directTotal:1,first:[task.id]});
  });
  await goal('mcp-task-search-summary-includes-specific-cockpit-link',docs+':75-82; '+op+':185-204,276-305',
    'A task found by search links directly to that task rather than its similarly named neighbor.',async row=>{
    const a=await create('Synthetic East Wing review'),b=await create('Synthetic West Wing review');
    const result=await find('East Wing review');
    const control=await find('West Wing review');
    const http=await list({q:'East Wing review'});
    row.actual={matched:ids(result.tasks),other:ids(control.tasks),link:result.tasks[0]?.cockpit_path,readback:ids(http.items)};
    assert.deepEqual(row.actual,{matched:[a.id],other:[b.id],link:'/cockpit/tasks/'+a.id,readback:[a.id]});
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
