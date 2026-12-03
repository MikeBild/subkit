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
  const expression=value=>value?.steps?.[0]?.expression;

  await goal('mcp-workflow-reads-inactive-draft-separately',
    'apps/engine/src/api/operations/workflows.ts:84-89,291-333',
    'Default lookup returns only the active definition, and opt-in lookup exposes the separate saved draft without promoting it.',async row=>{
      const slug='qa-draft-read';
      const seeded=await save(slug);
      const path=route+'/'+seeded.id;
      const stored=await ok(path+'/draft',{...author,method:'PUT',body:{
        definition:definition(slug,2),expected_draft_version_id:null,
      }});
      const active=await ok(path,independent);
      const draft=await ok(path+'/draft',independent);
      const defaultReply=await call('get_workflow',{id:seeded.id});
      const fullReply=await call('get_workflow',{slug,include_draft:true});
      const plain=projection(defaultReply);
      const full=projection(fullReply);
      row.actual={defaultReply,fullReply,activeExpression:expression(active.definition),draft};
      assert.deepEqual([defaultReply.protocol_error,fullReply.protocol_error],[false,false]);
      assert.equal(plain.workflow.id,seeded.id);
      assert.equal(full.workflow.id,seeded.id);
      assert.equal(Object.hasOwn(plain,'draft'),false);
      assert.equal(expression(plain.workflow.definition),'return 1;');
      assert.equal(expression(full.workflow.definition),expression(active.definition));
      assert.equal(full.workflow.current_version_id,active.current_version_id);
      assert.equal(full.draft.version_id,stored.version_id);
      assert.equal(full.draft.version_id,draft.version_id);
      assert.equal(full.draft.digest,draft.digest);
      assert.equal(full.draft.is_active,false);
      assert.equal(expression(full.draft.definition),'return 2;');
      assert.deepEqual(full.draft.definition,draft.definition);
    });

  await goal('mcp-workflow-returns-consistent-page-continuation',
    'apps/engine/src/api/operations/workflows.ts:209-240',
    'Unpaged MCP lists all workflow IDs. Explicit pages preserve the total and stop advertising continuation when the last item has arrived.',async row=>{
      await save('qa-page-alpha');
      await save('qa-page-beta');
      const inventory=await ok(route+'?limit=200',independent);
      const expected=inventory.items.map(item=>item.id).sort();
      if(expected.length<3) throw new Error('The independent catalog does not contain three fixtures');
      const queries=[{},...Array.from({length:expected.length+1},(_,offset)=>({limit:1,offset}))];
      const receipts=[];
      for(const query of queries){
        const reply=await call('list_workflows',query);
        const value=projection(reply);
        receipts.push({query,error:reply.protocol_error,ids:value.items?.map(item=>item.id),
          total:value.total,returned:value.returned,offset:value.offset,more:value.has_more});
      }
      row.actual={expected,receipts};
      assert.ok(receipts.every(page=>page.error===false && page.total===expected.length));
      assert.deepEqual(receipts[0].ids.toSorted(),expected);
      assert.equal(receipts[0].more,false);
      const pages=receipts.slice(1);
      assert.deepEqual(pages.flatMap(page=>page.ids).sort(),expected);
      for(const [offset,page] of pages.entries()){
        assert.equal(page.offset,offset);
        assert.equal(page.returned,offset<expected.length?1:0);
        assert.equal(page.more,offset+1<expected.length);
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
