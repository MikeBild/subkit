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
  }, body:{device_id:randomUUID(),device_label:'Synthetic execution readback',owner:{name:'Fixture owner'}} });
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
  const client = new Client(base,'Synthetic run observer',peer.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const doc='apps/engine/src/api/operations/executions.ts';
  const e='/v1/executions';
  const reportText='# Inventaire Zürich · 東京\n\nQuatre lampes.';
  const create=(slug,script,extra={})=>ok('/v1/workflows',{...author,method:'POST',body:{
    name:slug,slug,steps:[{kind:'transform',id:'tally',language:'javascript',expression:script}],...extra,
  }},201);
  const inputSchema={type:'object',properties:{fail:{type:'boolean'}},required:['fail']};
  const observed=await create('observed-dispatch-tally',
    'if(input.input.fail) throw new Error("Synthetic fixture failure"); return '+JSON.stringify({total:4,result_markdown:reportText})+';',
    {input_schema:inputSchema,output_schema:{type:'object',properties:{total:{type:'integer'}},required:['total']}});
  const neighbor=await create('neighbor-dispatch-tally','throw new Error("Synthetic neighbor failure");');
  const idle=await create('never-run-dispatch-tally','return 42;');
  const saved=id=>ok(e+'/'+id,peer);
  const run=async (w,input={})=>{
    const done=await ok(e,{...author,method:'POST',body:{source:'saved',workflow_id:w.id,input}});
    return saved(done.execution_id);
  };
  const success=await run(observed,{fail:false});
  const failed=await run(observed,{fail:true});
  const sibling=await run(neighbor);
  assert.deepEqual([success.status,failed.status,sibling.status],['succeeded','failed','failed']);
  const list=x=>tool('list_executions',x);
  const get=id=>tool('get_execution',{id});
  const inventory=x=>ok(e+'?'+new URLSearchParams(x),peer);
  const ids=x=>x.items.map(y=>y.id);
  const offset=(iso,minutes,suffix)=>new Date(Date.parse(iso)+minutes*60000).toISOString().replace('Z',suffix);
  await goal('mcp-execution-window-respects-offset-and-exclusive-end',doc+':112-126,214-219','A time window with explicit offsets includes a run exactly at the start and excludes the run at the end',async row=>{
    assert.ok(Date.parse(success.started_at)<Date.parse(failed.started_at));
    const query={workflow_id:observed.id,started_from:offset(success.started_at,330,'+05:30'),started_to:offset(failed.started_at,-240,'-04:00')};
    const result=await list(query);
    const control=await list({workflow_id:observed.id});
    const http=await inventory({...query,started_from:success.started_at,started_to:failed.started_at});
    row.actual={query,mcp:ids(result),http:ids(http),control:ids(control)};
    assert.ok(row.actual.control.includes(failed.id));
    assert.deepEqual(row.actual.mcp,[success.id]);
    assert.deepEqual(row.actual.mcp,row.actual.http);
  });
  await goal('mcp-execution-list-intersects-workflow-and-outcome',doc+':105-108,214-241','Combining workflow and failure status omits successful runs and failed runs of a different workflow',async row=>{
    const result=await list({workflow_id:observed.id,status:'failed'});
    const http=await inventory({workflow_id:observed.id,status:'failed'});
    const other=await list({status:'failed'});
    row.actual={mcp:ids(result),http:ids(http),other:ids(other),total:result.total};
    assert.ok(row.actual.other.includes(sibling.id));
    assert.deepEqual(row.actual.mcp,[failed.id]);
    assert.deepEqual(row.actual.mcp,row.actual.http);
    assert.equal(result.total,1);
  });
  await goal('mcp-execution-list-empty-workflow-reports-zero-total',doc+':214-241','A saved workflow with no runs returns zero items, zero total and no continuation',async row=>{
    const [result,http,control]=await Promise.all([list({workflow_id:idle.id}),inventory({workflow_id:idle.id}),list({workflow_id:observed.id})]);
    const reopened=await ok('/v1/workflows/'+idle.id,peer);
    row.actual={total:result.total,returned:result.returned,next:result.next_cursor,more:result.has_more,http:http.total,control:control.total,workflow:reopened.id};
    assert.deepEqual(row.actual,{total:0,returned:0,next:null,more:false,http:0,control:2,workflow:idle.id});
    assert.deepEqual(result.items,[]);
  });
  await goal('mcp-execution-detail-reopens-persisted-localized-report',doc+':296-326; apps/engine/src/http/reference/reference-files-results-signals.en.md:62-85','MCP and an independent HTTP reader reopen the same exact localized report',async row=>{
    const reopened=await get(success.id);
    const http=await saved(success.id);
    row.actual={mcp:reopened.execution.result_markdown,http:http.result_markdown,truncated:reopened.execution.result_markdown_truncated,negative:(await get(failed.id)).execution.result_markdown};
    row.execution_id=success.id;
    assert.deepEqual(row.actual,{mcp:reportText,http:reportText,truncated:false,negative:null});
  });
  await goal('mcp-execution-detail-keeps-output-contract-verdict',doc+':296-327','The structured output-contract verdict and step counts agree across a fresh MCP read and HTTP',async row=>{
    const [mcp,http]=await Promise.all([get(success.id),saved(success.id)]);
    row.actual={mcp:mcp.outcome.output_contract,http:http.outcome.output_contract,steps:mcp.outcome.steps,httpSteps:http.outcome.steps};
    row.execution_id=success.id;
    assert.equal(row.actual.mcp,'passed');
    assert.equal(row.actual.mcp,row.actual.http);
    assert.deepEqual(row.actual.steps,row.actual.httpSteps);
    assert.equal(row.actual.steps.succeeded,1);
  });
  await goal('mcp-execution-detail-retains-original-run-trace',doc+':275-293,296-326','MCP retains the same origin trace as HTTP, independently of the later request trace',async row=>{
    const reopen=await http(e+'/'+success.id,peer);
    const mcp=await get(success.id);
    row.actual={run:mcp.execution.id,mcpTrace:mcp.execution.trace_id,httpTrace:reopen.result?.trace_id,readerTrace:reopen.response.headers.get('x-trace-id')};
    row.execution_id=success.id;
    assert.equal(reopen.status,200);
    assert.equal(row.actual.run,success.id);
    assert.ok(row.actual.mcpTrace);
    assert.equal(row.actual.mcpTrace,row.actual.httpTrace);
    assert.notEqual(row.actual.mcpTrace,row.actual.readerTrace);
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
