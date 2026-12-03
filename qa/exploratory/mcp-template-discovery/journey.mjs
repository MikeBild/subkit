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
  const route='/v1/connectors';
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;

  const inventory=async()=>(await ok(route,independent)).items.map(item=>item.id).sort();
  await goal('mcp-template-vendor-suggestion-read-only',
    'apps/engine/src/conversations/tools/suggest-connector-templates.ts:11-32,61-67',
    'A Stripe vendor query returns the released Stripe template under limit one and leaves connector inventory unchanged.', async row=>{
    const before=await inventory();
    const reply=await call('suggest_connector_templates',{query:'Stripe',limit:1});
    const data=projection(reply);
    const list=await ok('/v1/connector-templates',independent);
    const after=await inventory();
    row.actual={error:reply.protocol_error,suggested:data.suggested,slugs:data.templates?.map(x=>x.slug),
      independentlyListed:list.items.some(x=>x.slug==='stripe'),before,after};
    assert.equal(row.actual.error,false);
    assert.equal(row.actual.suggested,true);
    assert.deepEqual(row.actual.slugs,['stripe']);
    assert.equal(row.actual.independentlyListed,true);
    assert.deepEqual(after,before);
  });
  await goal('mcp-template-url-nonmatch-parity',
    'apps/engine/src/conversations/tools/match-connector-template-by-url.ts:18-26; apps/engine/src/api/operations/connector-templates.ts:183-224',
    'Both surfaces return an empty match roster for an unsupported URL and identify Stripe for its documented API host.',async row=>{
    const before=await inventory();
    const receipts=[];
    for(const url of ['https://no-integration.example.test/records','https://api.stripe.com/v1/invoices']){
      const reply=await call('match_connector_template_by_url',{url,limit:1});
      const data=projection(reply);
      const http=await ok('/v1/connector-templates/match-url?'+new URLSearchParams({url,limit:'1'}),independent);
      receipts.push({error:reply.protocol_error,mcp:data.matches?.map(x=>x.slug),http:http.matches.map(x=>x.slug),flags:[data.matched,http.matched]});
    }
    const after=await inventory();
    row.actual={receipts,before,after};
    assert.deepEqual(receipts,[{error:false,mcp:[],http:[],flags:[false,false]},{error:false,mcp:['stripe'],http:['stripe'],flags:[true,true]}]);
    assert.deepEqual(after,before);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
