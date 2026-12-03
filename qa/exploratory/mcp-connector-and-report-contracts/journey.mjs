import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], attempts: [] };
import { Client } from '../mcp-member-task/client.mjs';
const wire = [];
report.mcp = wire;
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
async function goal(id, contract, expected, check) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status='passed'; }
  catch(error) { row.error=String(error.message).slice(0,800); row.status=error.name==='AssertionError'?'failed':'inconclusive'; }
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic MCP workflow reader',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const owner=await ok(prefix+'/v1/identity/whoami',session);
  const admin=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',
    body:{owner_kind:'user',owner_id:owner.id,name:'Integration fixture author',scopes:['*','mcp:authoring','mcp:admin']},
  },201)).plaintext_key;
  const reader=await identity('independent-reader');
  assert.notEqual(owner.id,reader.id);
  const client=new Client(base,'integration operator',admin,wire);
  await client.initialize();
  await client.refresh();
  const independent={key:reader.key};
  const author={key:admin};
  const endpoint='/v1/connectors';
  const seed=(slug,extra={})=>ok(endpoint,{...author,method:'POST',body:{
    slug,name:slug,driver:'http',auth_type:'none',environment:'dev',
    base_url:'https://supplier.example.test/'+slug,...extra,
  }},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return reply.data??reply;
  }
  const list=params=>ok(endpoint+'?'+new URLSearchParams(params),independent);
  await goal('integration-connector-disjoint-concurrent-edits-survive',
    'packages/cli-core/src/engine-api/openapi.json:31559-31640,71035-71106',
    'Concurrent partial edits to name and description both persist across HTTP and MCP.',async row=>{
    const target=await seed('qa-parallel',{description:'Original'});
    const path=endpoint+'/'+target.id;
    const patch=body=>api(path,{...author,method:'PATCH',body});
    const name='Revised synthetic connector';
    const description='Revised synthetic description';
    const replies=await Promise.all([patch({name}),patch({description})]);
    const project=({display_name,description})=>({display_name,description});
    row.actual={statuses:replies.map(reply=>reply.status),http:project(await ok(path,independent)),
      mcp:project((await readTool('get_connector',{id:target.id})).connector)};
    assert.deepEqual(row.actual,{statuses:[200,200],http:{display_name:name,description},mcp:{display_name:name,description}});
  });
  await goal('integration-disabled-connectors-excluded-from-unhealthy-inventory',
    'packages/cli-core/src/engine-api/openapi.json:70789-70828',
    'The combined disabled and operational-health filters return an empty list while preserving the connector in inventory.',async row=>{
    const target=await seed('qa-disabled-health',{category:'qa-health-exclusion'});
    await ok(endpoint+'/'+target.id+'/disable',{...author,method:'POST'});
    const category='qa-health-exclusion';
    const disabled=await list({enabled:'false',category});
    const combined=await list({enabled:'false',health:'not_ok',category});
    const mcp=await readTool('list_connectors',{category});
    row.actual={disabled:disabled.items.map(item=>item.id),total:combined.total,combined:combined.items,
      mcp:mcp.items.map(item=>item.id)};
    assert.deepEqual(row.actual,{disabled:[target.id],total:0,combined:[],mcp:[target.id]});
  });
  await goal('mcp-connector-empty-config-has-no-config-placeholders',
    'packages/cli-core/src/engine-api/openapi.json:31215-31234 and apps/engine/src/api/operations/connectors.ts:369-377',
    'An unconfigured connector has no config tokens, while a configured control lists its timeout token.',async row=>{
    const blank=await seed('qa-empty-config');
    const configured=await seed('qa-timeout-config',{config:{timeout_ms:4000}});
    const blankMcp=await readTool('get_connector',{id:blank.id});
    const configuredMcp=await readTool('get_connector',{id:configured.id});
    row.actual={blank:blankMcp.placeholders.config,configured:configuredMcp.placeholders.config,
      blankHttp:(await ok(endpoint+'/'+blank.id,independent)).config,
      configuredHttp:(await ok(endpoint+'/'+configured.id,independent)).config};
    assert.deepEqual(row.actual.blank,[]);
    assert.deepEqual(row.actual.blankHttp,{});
    assert.equal(row.actual.configuredHttp.timeout_ms,4000);
    assert.ok(row.actual.configured.some(token=>String(token).includes('timeout_ms')));
  });
  await goal('mcp-operating-figures-default-window-is-one-day',
    'packages/cli-core/src/engine-api/openapi.json:53377-53390 and apps/engine/src/mcp/tools/operating-figures.ts:16-22',
    'The MCP default report covers 24 hours ending at the request and HTTP confirms that explicit interval.',async row=>{
    const before=Date.now();
    const report=await readTool('get_operating_figures',{});
    const after=Date.now();
    const {from,to}=report.window;
    const http=await ok(prefix+'/v1/stats/operating-figures?'+new URLSearchParams({from,to}),session);
    row.actual={window:report.window,http:http.window};
    assert.equal(Date.parse(to)-Date.parse(from),86400000);
    assert.ok(Date.parse(to)>=before-2000 && Date.parse(to)<=after+2000);
    assert.deepEqual(row.actual.http,row.actual.window);
  });
  await goal('integration-connector-invalid-environment-filter-recovers',
    'packages/cli-core/src/engine-api/openapi.json:70760-70773',
    'A misspelled environment is refused, and the corrected filter reads the same integration.',async row=>{
    const category='qa-environment-recovery';
    const target=await seed('qa-environment-recovery',{category});
    const before=await list({category,environment:'dev'});
    const rejected=await api(endpoint+'?'+new URLSearchParams({category,environment:'stage'}),author);
    const after=await list({category,environment:'dev'});
    const detail=(await readTool('get_connector',{id:target.id})).connector;
    row.actual={status:rejected.status,code:rejected.result?.code,before:before.items.map(item=>item.id),
      after:after.items.map(item=>item.id),detail:detail.environment};
    assert.deepEqual(row.actual,{status:400,code:'bad_request',before:[target.id],after:[target.id],detail:'dev'});
  });
  await goal('mcp-connector-unknown-category-returns-empty-inventory',
    'packages/cli-core/src/engine-api/openapi.json:70773-70779 and apps/engine/src/api/operations/connectors.ts:207-225',
    'An empty category returns no connectors and a populated control category still returns its connector.',async row=>{
    const category='qa-known-catalog';
    const target=await seed('qa-known-integration',{category});
    const missing='qa-empty-catalog';
    const mcp=await readTool('list_connectors',{category:missing});
    const http=await list({category:missing});
    const control=await readTool('list_connectors',{category});
    row.actual={mcp:{items:mcp.items,total:mcp.total},http:{items:http.items,total:http.total},
      control:control.items.map(item=>item.id)};
    assert.deepEqual(row.actual,{mcp:{items:[],total:0},http:{items:[],total:0},control:[target.id]});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
