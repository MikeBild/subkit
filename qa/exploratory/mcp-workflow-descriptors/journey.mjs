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
  const item=id=>ok(route+'/'+id,independent);

  const get=async args=>{
    const reply=await call('get_workflow',args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  };
  const op='apps/engine/src/api/operations/workflows.ts';
  const listed=async args=>{
    const response=await call('list_workflows',args);
    assert.equal(response.protocol_error,false);
    return projection(response);
  };
  await goal('mcp-workflow-category-edit-preserves-active-version',op+':95-104,291-333,394-405',
    'Changing where a workflow is organized does not change its active version or definition.',async row=>{
    const a=await save('workflow-category-edit');
    const before=(await get({id:a.id})).workflow;
    await patch(a.id,{category:'regional-records'});
    const after=(await get({id:a.id})).workflow, saved=await item(a.id);
    row.actual={category:after.category,persisted:saved.category,unchanged:before.current_version_id===after.current_version_id,definition:JSON.stringify(before.definition)===JSON.stringify(after.definition)};
    assert.notEqual(before.category,after.category);
    assert.deepEqual(row.actual,{category:'regional-records',persisted:'regional-records',unchanged:true,definition:true});
  });
  await goal('mcp-workflow-display-name-edit-keeps-stable-slug',op+':95-104,291-333,394-405',
    'Editing a display name does not invalidate the existing workflow slug reference.',async row=>{
    const slug='workflow-stable-display-slug', a=await save(slug);
    const name='Inventar Zürich · 秋';
    await patch(a.id,{name});
    const after=(await get({slug})).workflow, saved=await item(a.id);
    row.actual={id:after.id,slug:after.slug,name:after.name,stored:saved.name};
    assert.notEqual(a.name,name);
    assert.deepEqual(row.actual,{id:a.id,slug,name,stored:name});
  });
  await goal('mcp-workflow-description-clears-to-null',op+':95-104,291-333,394-405',
    'Clearing a saved description removes it from MCP detail without removing the workflow.',async row=>{
    const a=await save('workflow-clear-descriptor');
    await patch(a.id,{description:'Synthetic baseline descriptor'});
    const before=(await get({id:a.id})).workflow;
    await patch(a.id,{description:null});
    const after=(await get({id:a.id})).workflow, saved=await item(a.id);
    row.actual={before:before.description,after:after.description,stored:saved.description,id:after.id};
    assert.deepEqual(row.actual,{before:'Synthetic baseline descriptor',after:null,stored:null,id:a.id});
  });
  await goal('mcp-workflow-list-empty-category-has-no-continuation',op+':209-243',
    'An empty category returns zero total and no continuation even when an explicit page is requested.',async row=>{
    const a=await save('workflow-empty-category-control');
    await patch(a.id,{category:'qa-existing-block'});
    const selected=await listed({category:'qa-empty-block',limit:1});
    const control=await listed({category:'qa-existing-block',limit:1});
    const direct=await ok(route+'?category=qa-empty-block',independent);
    row.actual={ids:selected.items.map(x=>x.id),total:selected.total,more:selected.has_more,http:direct.total,control:control.items.map(x=>x.id)};
    assert.deepEqual(row.actual,{ids:[],total:0,more:false,http:0,control:[a.id]});
  });
  await goal('mcp-workflow-list-archived-category-excludes-active-control',op+':57-78,209-243',
    'Combining the archived and category filters excludes both active workflows in the same category and archived workflows in other categories.',async row=>{
    const a=await save('archived-filter-target'),b=await save('active-filter-neighbor'),c=await save('archived-filter-neighbor');
    await patch(a.id,{category:'qa-archive-block',lifecycle:'archived'});
    await patch(b.id,{category:'qa-archive-block'});
    await patch(c.id,{category:'qa-other-block',lifecycle:'archived'});
    const filtered=await listed({status:'archived',category:'qa-archive-block'});
    const direct=await ok(route+'?status=archived&category=qa-archive-block',independent);
    row.actual={mcp:filtered.items.map(x=>x.id),http:direct.items.map(x=>x.id),active:(await item(b.id)).lifecycle,other:(await item(c.id)).category};
    assert.deepEqual(row.actual,{mcp:[a.id],http:[a.id],active:'active',other:'qa-other-block'});
  });
  await goal('mcp-workflow-detail-request-step-free-of-mail-receipt-field',op+':260-276,291-333',
    'An ordinary workflow without transactional mail does not advertise a transactional mail receipt array.',async row=>{
    const a=await save('workflow-no-mail-receipts');
    const found=(await get({id:a.id})).workflow, saved=await item(a.id);
    row.actual={mcp:Object.hasOwn(found,'transactional_mail_receipts'),http:Object.hasOwn(saved,'transactional_mail_receipts'),step:found.definition.steps[0].kind,id:found.id};
    assert.deepEqual(row.actual,{mcp:false,http:false,step:'transform',id:a.id});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
