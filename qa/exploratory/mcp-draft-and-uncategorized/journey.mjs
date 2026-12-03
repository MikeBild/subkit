import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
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
  const client=new Client(base,'integration operator',admin,wire,()=>randomBytes(16).toString("hex"));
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

  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  }
  await goal('mcp-workflow-draft-list-excludes-active-peer',
    'apps/engine/src/api/operations/workflows.ts:31-38,60-69,209-240',
    'The draft status filter returns only draft workflows in a category containing both draft and active entries.',async row=>{
    const category='qa-draft-filter';
    const draft=await ok(route+'/drafts',{...author,method:'POST',body:{definition:definition('draft-filter-target',1)}},201);
    const active=await save('draft-filter-peer');
    await patch(draft.workflow_id,{category});
    await patch(active.id,{category,lifecycle:'active'});
    const read=async status=>{
      const args={category,status};
      const mcp=await readTool('list_workflows',args);
      const http=await ok(route+'?'+new URLSearchParams(args),independent);
      return {mcp:mcp.items.map(x=>x.id),mcpTotal:mcp.total,http:http.items.map(x=>x.id),httpTotal:http.total};
    };
    const draftView=await read('draft');
    const activeView=await read('active');
    row.actual={draft:draftView,active:activeView};
    const expected=id=>({mcp:[id],mcpTotal:1,http:[id],httpTotal:1});
    assert.deepEqual(draftView,expected(draft.workflow_id));
    assert.deepEqual(activeView,expected(active.id));
  });
  await goal('mcp-connector-uncategorized-block-discovery',
    'apps/engine/src/api/catalog-metadata.ts:4-14; apps/engine/src/api/operations/connectors.ts:78-90,207-245',
    'A connector saved without a category appears in the other block, and filtering by the returned block excludes a categorized peer.',async row=>{
    const endpoint='/v1/connectors';
    const seed=(slug,extra)=>ok(endpoint,{...author,method:'POST',body:{
      slug,name:slug,driver:'http',auth_type:'none',environment:'dev',
      base_url:'https://supplier.example.test',...extra,
    }},201);
    const target=await seed('uncategorized-fixture',{});
    const peer=await seed('categorized-fixture',{category:'qa-vendors'});
    const catalog=(await readTool('list_connectors',{})).items;
    const category=catalog.find(item=>item.id===target.id)?.category;
    const grouped=(await readTool('list_connectors',{category})).items.map(item=>item.id);
    const detail=await ok(endpoint+'/'+target.id,independent);
    const filtered=await ok(endpoint+'?'+new URLSearchParams({category}),independent);
    row.actual={category,grouped,httpCategory:detail.category,httpIds:filtered.items.map(item=>item.id),
      catalogPeer:catalog.find(item=>item.id===peer.id)?.category};
    assert.equal(category,'other');
    assert.equal(detail.category,category);
    assert.equal(row.actual.catalogPeer,'qa-vendors');
    assert.ok(grouped.includes(target.id));
    assert.ok(!grouped.includes(peer.id));
    assert.deepEqual(grouped.toSorted(),row.actual.httpIds.toSorted());
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
