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
  const route='/v1/connectors';
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  const projection=reply=>reply.data??reply;

  const add=(slug,extra)=>ok(route,{...author,method:'POST',body:{
    slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:'https://'+slug+'.example.test',...extra,
  }},201);
  const ids=response=>response.items.map(item=>item.id).sort();

  await goal('mcp-list-connectors-intersects-category-and-driver',
    'apps/engine/src/api/operations/connectors.ts:78-90,208-248',
    'A single category and driver filter returns only the connector satisfying both criteria.',async row=>{
      const target=await add('qa-north-http',{category:'qa-north'});
      const peer=await add('qa-south-http',{category:'qa-south'});
      const otherDriver=await add('qa-north-mcp',{driver:'mcp',category:'qa-north',
        base_url:'https://mcp-fixture.example.test/mcp'});
      const queries=[{category:'qa-north'},{driver:'http'},{category:'qa-north',driver:'http'}];
      const receipts=[];
      for(const query of queries){
        const reply=await call('list_connectors',query);
        const http=await ok(route+'?'+new URLSearchParams(query),independent);
        const listing=projection(reply);
        receipts.push({query,error:reply.protocol_error,mcp:listing.items?ids(listing):null,
          http:ids(http),mcpTotal:listing.total,httpTotal:http.total});
      }
      row.actual={receipts};
      const expected=[[target.id,otherDriver.id].sort(),[target.id,peer.id].sort(),[target.id]];
      assert.deepEqual(receipts.map(receipt=>receipt.error),[false,false,false]);
      assert.deepEqual(receipts.map(receipt=>receipt.mcp),expected);
      assert.deepEqual(receipts.map(receipt=>receipt.http),expected);
      assert.deepEqual(receipts.map(receipt=>receipt.mcpTotal),[2,2,1]);
      assert.deepEqual(receipts.map(receipt=>receipt.httpTotal),[2,2,1]);
    });

  await goal('mcp-connector-list-exposes-description-without-config',
    'apps/engine/src/api/operations/connectors.ts:209-248,366-392',
    'The list retains a Unicode description while configuration is available through the detailed connector lookup.',async row=>{
      const description='Übergabe für Zürich · 東京';
      const probe={method:'GET',path:'/status',expected_status:[200,200]};
      const stored=await add('qa-metadata-projection',{category:'qa-projection',description,config:{probe_endpoint:probe}});
      const listing=await call('list_connectors',{category:'qa-projection'});
      const retrieved=await call('get_connector',{id:stored.id});
      const readback=await ok(route+'/'+stored.id,independent);
      const entry=projection(listing).items?.find(item=>item.id===stored.id);
      const detail=projection(retrieved).connector;
      row.actual={listing,detail:{id:detail?.id,description:detail?.description,config:detail?.config},
        http:{id:readback.id,description:readback.description,config:readback.config}};
      assert.deepEqual([listing.protocol_error,retrieved.protocol_error],[false,false]);
      assert.ok(entry);
      assert.equal(entry.description,description);
      assert.equal(Object.hasOwn(entry,'config'),false);
      assert.equal(detail.description,readback.description);
      assert.equal(detail.description,description);
      assert.deepEqual(detail.config.probe_endpoint,readback.config.probe_endpoint);
      assert.deepEqual(detail.config.probe_endpoint,probe);
    });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
