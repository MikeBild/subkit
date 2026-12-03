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
  const route='/v1/workflows';
  const definition=(slug,revision)=>({slug,name:slug,steps:[
    {kind:'transform',id:'out',language:'javascript',expression:'return '+revision+';'},
  ]});
  const save=slug=>ok(route,{...author,method:'POST',body:definition(slug,1)},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;
  const patch=(id,body)=>ok(route+'/'+id+'/metadata',{...author,method:'PATCH',body});
  const item=id=>ok(route+'/'+id,independent);

  const get=async args=>{
    const reply=await call('get_workflow',args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  };
  await goal('mcp-workflow-distinguishes-explicit-request-trigger',
    'apps/engine/src/api/operations/workflows.ts:291-299; apps/engine/src/scheduler/trigger-bindings.ts:151-175',
    'An explicit request trigger is reported as definition-sourced, while an omitted trigger is reported as the request default.',async row=>{
    const control=await save('request-default');
    const explicit=await ok(route,{...author,method:'POST',body:{
      ...definition('request-explicit',1),trigger:{kind:'request'},
    }},201);
    const views=[];
    for(const id of [control.id,explicit.id]){
      const mcp=(await get({id})).workflow;
      const http=await item(id);
      views.push({mcp:mcp.effective_trigger,http:http.effective_trigger,schedule:mcp.schedule});
    }
    row.actual={views};
    const expected=source=>({kind:'request',source,state:'active'});
    assert.deepEqual(views,[{mcp:expected('default'),http:expected('default'),schedule:null},
      {mcp:expected('definition'),http:expected('definition'),schedule:null}]);
  });
  await goal('mcp-connector-clear-description-visible',
    'apps/engine/src/connectors/types.ts:169-188; apps/engine/src/api/operations/connectors.ts:338-392,401-427',
    'Clearing a connector description is visible immediately in MCP and HTTP, with the connector identity intact.',async row=>{
    const endpoint='/v1/connectors';
    const text='Synthetische Lieferung · 東京';
    const saved=await ok(endpoint,{...author,method:'POST',body:{slug:'description-supplier',name:'Synthetic supplier',
      description:text,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test'}},201);
    const read=async()=>{
      const reply=await call('get_connector',{id:saved.id});
      assert.equal(reply.protocol_error,false);
      return projection(reply).connector;
    };
    const before=await read();
    const cleared=await api(endpoint+'/'+saved.id,{...author,method:'PATCH',body:{description:null}});
    const after=await read();
    const http=await ok(endpoint+'/'+saved.id,independent);
    const view=x=>({id:x.id,slug:x.slug,description:x.description});
    row.actual={before:view(before),after:view(after),http:view(http),status:cleared.status};
    assert.equal(before.description,text);
    assert.equal(cleared.status,200);
    assert.deepEqual(view(after),{id:saved.id,slug:saved.slug,description:null});
    assert.deepEqual(view(http),view(after));
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
