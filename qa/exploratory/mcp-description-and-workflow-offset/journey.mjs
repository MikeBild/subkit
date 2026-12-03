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
  await goal('mcp-connector-summary-preserves-full-detail',
    'apps/engine/src/api/operations/connectors.ts:207-215,229-244,338-392; apps/engine/src/api/catalog-metadata.ts:20-28',
    'The catalog limits a long connector description to 300 characters with an ellipsis while detail retains the original.',async row=>{
    const endpoint='/v1/connectors';
    const category='qa-summary-length';
    const lead='Résumé · 東京. ';
    const long=lead+'x'.repeat(305)+' Closing inventory note.';
    const short='Short connector description';
    const seed=(slug,description)=>ok(endpoint,{...author,method:'POST',body:{
      slug,name:slug,description,category,driver:'http',auth_type:'none',environment:'dev',
      base_url:'https://supplier.example.test',
    }},201);
    const target=await seed('long-summary',long);
    const control=await seed('short-summary',short);
    const listed=(await readTool('list_connectors',{category})).items;
    const detail=(await readTool('get_connector',{id:target.id})).connector;
    const http=await ok(endpoint+'/'+target.id,independent);
    row.actual={summary:listed.find(x=>x.id===target.id)?.description,control:listed.find(x=>x.id===control.id)?.description,
      detail:detail.description,http:http.description};
    assert.equal(row.actual.summary,long.slice(0,299)+'…');
    assert.equal(row.actual.control,short);
    assert.equal(row.actual.detail,long);
    assert.equal(row.actual.http,long);
  });
  await goal('mcp-workflow-offset-without-limit-returns-remainder',
    'apps/engine/src/api/operations/workflows.ts:60-69,209-240',
    'An offset-only MCP request drops the already-read prefix and reports the same full filtered total.',async row=>{
    const category='qa-offset-remainder';
    const seeded=[];
    for(const slug of ['offset-alpha','offset-bravo','offset-charlie']){
      const workflow=await save(slug);
      await patch(workflow.id,{category});
      seeded.push(workflow.id);
    }
    const outside=await save('offset-excluded');
    const view=({items,total,returned,offset,has_more})=>({ids:items.map(x=>x.id),total,returned,offset,has_more});
    const full=view(await readTool('list_workflows',{category}));
    const tail=view(await readTool('list_workflows',{category,offset:1}));
    const empty=view(await readTool('list_workflows',{category,offset:3}));
    const http=await ok(route+'?'+new URLSearchParams({category}),independent);
    row.actual={full,tail,empty,http:{ids:http.items.map(x=>x.id).sort(),total:http.total},outside:outside.id};
    assert.deepEqual(full.ids.toSorted(),seeded.toSorted());
    assert.deepEqual(row.actual.http,{ids:seeded.toSorted(),total:3});
    assert.deepEqual(full,{ids:full.ids,total:3,returned:3,offset:0,has_more:false});
    assert.deepEqual(tail,{ids:full.ids.slice(1),total:3,returned:2,offset:1,has_more:false});
    assert.deepEqual(empty,{ids:[],total:3,returned:0,offset:3,has_more:false});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
