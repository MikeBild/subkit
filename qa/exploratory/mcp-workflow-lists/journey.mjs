import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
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
  const client=new Client(base,'integration operator',admin,wire,()=>randomBytes(16).toString('hex'));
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

  const list=async args=>{
    const reply=await call('list_workflows',args);
    const result=projection(reply);
    return {error:reply.protocol_error,ids:result.items?.map(x=>x.id).sort(),total:result.total,more:result.has_more};
  };
  const httpList=async args=>(await ok(route+'?'+new URLSearchParams(args),independent)).items.map(x=>x.id).sort();
  await goal('mcp-workflow-category-pages-without-overlap',
    'apps/engine/src/api/operations/workflows.ts:57-77,209-240',
    'Explicit pages cover the category exactly once, preserve total, and clear has_more on the final and empty pages.',async row=>{
    const category='qa-workflow-pages';
    const expected=[];
    for(const label of ['alpha','bravo','charlie']){
      const workflow=await save('page-'+label);
      await patch(workflow.id,{category});
      expected.push(workflow.id);
    }
    const outside=await save('catalog-control');
    const full=await httpList({category});
    const pages=[];
    for(const offset of [0,2,4]) pages.push(await list({category,limit:2,offset}));
    row.actual={pages,full,expected:expected.toSorted(),excluded:outside.id};
    assert.deepEqual(full,expected.toSorted());
    assert.deepEqual(pages.map(x=>x.ids.length),[2,1,0]);
    assert.deepEqual(pages.flatMap(x=>x.ids).sort(),expected.toSorted());
    assert.deepEqual(pages.map(x=>[x.error,x.total,x.more]),[[false,3,true],[false,3,false],[false,3,false]]);
  });
  await goal('mcp-workflow-archived-status-refresh',
    'apps/engine/src/api/operations/workflows.ts:57-67,95-104,209-240',
    'Archiving a workflow moves it from the active list to the archived list in the existing MCP session.',async row=>{
    const category='qa-lifecycle';
    const target=await save('lifecycle-target');
    const peer=await save('lifecycle-peer');
    for(const id of [target.id,peer.id]) await patch(id,{category,lifecycle:'active'});
    const both=async()=>Object.fromEntries(await Promise.all(['active','archived'].map(async status=>{
      const args={category,status};
      return [status,{mcp:await list(args),http:await httpList(args)}];
    })));
    const before=await both();
    await patch(target.id,{lifecycle:'archived'});
    const after=await both();
    row.actual={before,after,target:target.id,peer:peer.id};
    const expected=ids=>({mcp:{error:false,ids:ids.toSorted(),total:ids.length,more:false},http:ids.toSorted()});
    assert.deepEqual(before,{active:expected([target.id,peer.id]),archived:expected([])});
    assert.deepEqual(after,{active:expected([peer.id]),archived:expected([target.id])});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
