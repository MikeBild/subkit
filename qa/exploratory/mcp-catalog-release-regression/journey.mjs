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
  const ids=result=>result.matches.map(match=>match.id).sort();

  await goal('mcp-find-workflow-exact-id-takes-precedence-over-query',
    'apps/engine/src/conversations/tools/find-workflow.ts:100-109,115-132',
    'Free text identifies the intended fixture, but supplying a different exact workflow ID returns only the ID target.',async row=>{
      const target=await save('qa-exact-record');
      const other=await save('qa-semantic-shipment');
      const query='shipment';
      const byText=await call('find_workflow',{query});
      const byId=await call('find_workflow',{id:target.id,query});
      const independentTarget=await ok(route+'/'+target.id,independent);
      const independentOther=await ok(route+'/'+other.id,independent);
      row.actual={byText,byId,independentTarget:independentTarget.slug,independentOther:independentOther.slug};
      assert.deepEqual([byText.protocol_error,byId.protocol_error],[false,false]);
      assert.deepEqual(ids(projection(byText)),[other.id]);
      assert.deepEqual(ids(projection(byId)),[target.id]);
      assert.equal(projection(byId).total,1);
      assert.equal(projection(byId).matches[0].slug,independentTarget.slug);
      assert.equal(projection(byText).matches[0].slug,independentOther.slug);
    });

  await goal('mcp-find-connector-explains-matches-and-filters-environment',
    'apps/engine/src/conversations/tools/find-connector.ts:22-25,97-106',
    'A shared search term finds both same-purpose connectors, and each explicit environment filters out its peer while retaining the reason for the match.',async row=>{
      const add=(slug,environment)=>ok('/v1/connectors',{...author,method:'POST',body:{
        slug,name:'Synthetic dispatch '+environment,driver:'http',auth_type:'none',environment,
        base_url:'https://'+slug+'.example.test',
      }},201);
      const dev=await add('qa-dispatch-dev','dev');
      const prod=await add('qa-dispatch-prod','prod');
      const receipts=[];
      for(const environment of [undefined,'dev','prod']){
        const reply=await call('find_connector',{query:'dispatch',...(environment?{environment}:{})});
        const other=await ok('/v1/connectors'+(environment?'?environment='+environment:''),independent);
        receipts.push({environment,reply,http:other.items.map(connector=>connector.id).sort()});
      }
      row.actual={receipts,dev:dev.id,prod:prod.id};
      const expected=[[dev.id,prod.id].sort(),[dev.id],[prod.id]];
      assert.deepEqual(receipts.map(value=>value.reply.protocol_error),[false,false,false]);
      assert.deepEqual(receipts.map(value=>ids(projection(value.reply))),expected);
      assert.deepEqual(receipts.map(value=>value.http),expected);
      assert.deepEqual(receipts.map(value=>projection(value.reply).total),[2,1,1]);
      assert.ok(receipts.flatMap(value=>projection(value.reply).matches)
        .every(match=>match.reasons.some(reason=>reason.endsWith(':dispatch'))));
    });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
