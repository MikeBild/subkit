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
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;

  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return projection(reply);
  }
  await goal('mcp-workflow-draft-replacement-refreshes-existing-session',
    'apps/engine/src/api/operations/workflows.ts:80-89,291-333',
    'Opt-in detail follows the latest saved inactive draft while keeping the active version intact.',async row=>{
    const slug='draft-replacement-readback';
    const workflow=await ok(route,{...author,method:'POST',body:definition(slug,1)},201);
    const path=route+'/'+workflow.id+'/draft';
    const saveDraft=(revision,expected_draft_version_id)=>ok(path,{...author,method:'PUT',
      body:{definition:definition(slug,revision),expected_draft_version_id}});
    const read=()=>readTool('get_workflow',{id:workflow.id,include_draft:true});
    const first=await saveDraft(2,null);
    const before=await read();
    const replacement=await saveDraft(3,first.version_id);
    const after=await read();
    const http=await ok(path,independent);
    const active=await ok(route+'/'+workflow.id,independent);
    const detail=x=>({id:x.version_id,digest:x.digest,expression:x.definition.steps[0].expression});
    row.actual={first:detail(before.draft),after:detail(after.draft),http:detail(http),
      active:[before.workflow.current_version_id,after.workflow.current_version_id,active.current_version_id]};
    assert.equal(row.actual.first.id,first.version_id);
    assert.equal(row.actual.first.expression,'return 2;');
    assert.equal(row.actual.after.id,replacement.version_id);
    assert.equal(row.actual.after.expression,'return 3;');
    assert.notEqual(row.actual.after.digest,row.actual.first.digest);
    assert.deepEqual(row.actual.after,row.actual.http);
    assert.deepEqual(row.actual.active,Array(3).fill(workflow.current_version_id));
    assert.equal(after.workflow.definition.steps[0].expression,'return 1;');
  });
  await goal('mcp-connector-address-edit-retains-placeholder-name',
    'apps/engine/src/api/operations/connectors.ts:368-377,401-427; apps/engine/src/llm/substitution/resolver.ts:205-227',
    'Editing a base URL exposes the new address in an existing MCP session and retains the same connector placeholder.',async row=>{
    const endpoint='/v1/connectors';
    const slug='address-edit-fixture';
    const initial='https://supplier.example.test/catalog';
    const updated='https://partner.example.test/archive';
    const connector=await ok(endpoint,{...author,method:'POST',body:{
      slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:initial,
    }},201);
    const read=async()=>{
      const {connector:detail,placeholders}=await readTool('get_connector',{id:connector.id});
      return {id:detail.id,url:detail.base_url,token:placeholders.url};
    };
    const before=await read();
    await ok(endpoint+'/'+connector.id,{...author,method:'PATCH',body:{base_url:updated}});
    const after=await read();
    const http=await ok(endpoint+'/'+connector.id,independent);
    row.actual={before,after,http:{id:http.id,url:http.base_url}};
    assert.deepEqual(before,{id:connector.id,url:initial,token:'$'+'{connector.'+slug+'.base_url}'});
    assert.deepEqual(after,{...before,url:updated});
    assert.deepEqual(row.actual.http,{id:connector.id,url:updated});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
