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

  await goal('mcp-workflow-renamed-slug-resolves-in-existing-session',
    'apps/engine/src/api/operations/workflows.ts:291-313,347-351',
    'A connected MCP session resolves a renamed workflow by the new slug, preserves its ID and active version, and no longer resolves the old slug.',async row=>{
      const initial='qa-listing-old';
      const renamed='qa-listing-new';
      const seeded=await save(initial);
      const original=await call('get_workflow',{slug:initial});
      await patch(seeded.id,{slug:renamed});
      const old=await call('get_workflow',{slug:initial});
      const current=await call('get_workflow',{slug:renamed});
      const byId=await call('get_workflow',{id:seeded.id});
      const saved=await item(seeded.id);
      row.actual={original,old,current,byId,saved};
      const before=projection(original).workflow;
      const newWorkflow=projection(current).workflow;
      assert.equal(original.protocol_error,false);
      assert.equal(before.slug,initial);
      assert.equal(current.protocol_error,false);
      assert.equal(byId.protocol_error,false);
      assert.equal(newWorkflow.id,seeded.id);
      assert.equal(newWorkflow.slug,renamed);
      assert.equal(newWorkflow.current_version_id,before.current_version_id);
      assert.equal(saved.current_version_id,before.current_version_id);
      assert.equal(saved.slug,renamed);
      assert.equal(projection(byId).workflow.slug,renamed);
      assert.equal(projection(old).error??old.error_code,'workflow_not_found');
      assert.equal(projection(old).workflow,undefined);
    });

  await goal('mcp-workflow-category-reassignment-refreshes-both-lists',
    'apps/engine/src/api/operations/workflows.ts:209-240,347-351',
    'After a category change, the same MCP client lists the moved workflow only under its new category and reports exact totals.',async row=>{
      const moved=await save('qa-moved');
      const retained=await save('qa-retained');
      const neighbor=await save('qa-neighbor');
      const north='qa-north',south='qa-south';
      await patch(moved.id,{category:north});
      await patch(retained.id,{category:north});
      await patch(neighbor.id,{category:south});
      const readLists=async()=>{
        const receipts=[];
        for(const category of [north,south]){
          const reply=await call('list_workflows',{category});
          const mcp=projection(reply);
          const http=await ok(route+'?category='+category,independent);
          receipts.push({error:reply.protocol_error,mcp:mcp.items?.map(item=>item.id).sort(),
            mcpTotal:mcp.total,http:http.items.map(item=>item.id).sort(),httpTotal:http.total});
        }
        return receipts;
      };
      const before=await readLists();
      await patch(moved.id,{category:south});
      const after=await readLists();
      row.actual={before,after,moved:moved.id,retained:retained.id,neighbor:neighbor.id};
      for(const [lists,expected] of [[before,[[moved.id,retained.id].sort(),[neighbor.id]]],
        [after,[[retained.id],[moved.id,neighbor.id].sort()]]]){
        assert.ok(lists.every(list=>list.error===false));
        assert.deepEqual(lists.map(list=>list.mcp),expected);
        assert.deepEqual(lists.map(list=>list.http),expected);
        assert.deepEqual(lists.map(list=>list.mcpTotal),expected.map(list=>list.length));
        assert.deepEqual(lists.map(list=>list.httpTotal),expected.map(list=>list.length));
      }
    });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
