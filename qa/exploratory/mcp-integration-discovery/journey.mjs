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
  },body:{device_id:randomUUID(),device_label:'Synthetic MCP recipe discovery',owner:{name:'Fixture owner'}}});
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
  const listIds = value => value.items.map(item=>item.id).sort();

  await goal('mcp-operator-resolves-confluence-page-from-pasted-url',
    'apps/engine/src/conversations/tools/match-connector-template-by-url.ts:22-32',
    'A Confluence page URL returns its exact page ID and the same template candidates as HTTP. A Stripe URL matches Stripe without returning a page ID.',async row=>{
      const source='https://qa-fixture.atlassian.net/wiki/spaces/QA/pages/83907824/Synthetic+record';
      const service='https://api.atlassian.com/ex/confluence/synthetic/wiki/api/v2/pages';
      const unrelated='https://api.stripe.com/v1/invoices';
      const matchHttp = url => ok('/v1/connector-templates/match-url?url='+encodeURIComponent(url)+'&limit=3',independent);
      const inventoryBefore=listIds(await ok('/v1/connectors',independent));
      const receipts=[];
      for (const url of [source,service,unrelated]) {
        const reply=await client.call('match_connector_template_by_url',{url,limit:3},{includeProtocolStatus:true});
        const http=await matchHttp(url);
        const payload=reply.data??reply;
        receipts.push({url,protocolError:reply.protocol_error,matched:payload.matched,
          resource:payload.resolved_resource??null,candidates:payload.matches?.map(item=>item.slug),
          httpMatched:http.matched,httpCandidates:http.matches.map(item=>item.slug)});
      }
      const inventoryAfter=listIds(await ok('/v1/connectors',independent));
      row.actual={receipts,inventoryBefore,inventoryAfter};
      assert.deepEqual(receipts.map(item=>item.protocolError),[false,false,false]);
      assert.deepEqual(receipts.map(item=>item.matched),[false,true,true]);
      assert.deepEqual(receipts.map(item=>item.httpMatched),[false,true,true]);
      assert.deepEqual(receipts.map(item=>item.candidates),receipts.map(item=>item.httpCandidates));
      assert.deepEqual(receipts[0].candidates,[]);
      assert.ok(receipts[1].candidates.includes('confluence'));
      assert.ok(receipts[2].candidates.includes('stripe'));
      assert.deepEqual(receipts[0].resource,{kind:'confluence_page',page_id:83907824});
      assert.equal(receipts[1].resource,null);
      assert.equal(receipts[2].resource,null);
      assert.deepEqual(inventoryAfter,inventoryBefore);
    });

  await goal('mcp-operator-finds-workflow-dependencies-by-connector-id-and-slug',
    'apps/engine/src/api/operations/workflows.ts:57-77,210-213',
    'ID and slug filters return exactly the workflows that use the connector through a direct binding or base URL reference.',async row=>{
      const createConnector = slug => ok('/v1/connectors',{...author,method:'POST',body:{
        slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:'https://'+slug+'.example.test',
      }},201);
      const selected=await createConnector('supplier');
      const unrelated=await createConnector('other-supplier');
      const createWorkflow = (slug, target) => ok('/v1/workflows',{...author,method:'POST',body:{
        slug,name:slug,steps:[{kind:'request',id:'lookup',method:'GET',...target,
          boundary:{variables:{},max_body_bytes:0,max_calls:1}}],
      }},201);
      const direct=await createWorkflow('bound-inventory',{connector_id:selected.id,path:'/inventory'});
      const baseUrl=await createWorkflow('named-inventory',{url:'${connector.supplier.base_url}/inventory'});
      const excluded=await createWorkflow('unrelated-inventory',{connector_id:unrelated.id,path:'/inventory'});
      const inventory=listIds(await ok('/v1/workflows?limit=200',independent));
      if (![direct.id,baseUrl.id,excluded.id].every(id=>inventory.includes(id))) {
        throw new Error('Independent HTTP inventory did not expose the three seeded workflows.');
      }
      const receipts=[];
      for (const connector of [selected.id,selected.slug,unrelated.slug]) {
        const reply=await client.call('list_workflows',{connector},{includeProtocolStatus:true});
        const payload=reply.data??reply;
        const http=await ok('/v1/workflows?connector='+encodeURIComponent(connector),independent);
        receipts.push({connector,protocolError:reply.protocol_error,ids:payload.items?.map(item=>item.id).sort(),
          total:payload.total,httpIds:listIds(http),httpTotal:http.total});
      }
      const expected=[direct.id,baseUrl.id].sort();
      row.actual={receipts,expected,excluded:excluded.id};
      assert.deepEqual(receipts.map(item=>item.protocolError),[false,false,false]);
      assert.deepEqual(receipts.map(item=>item.ids),[expected,expected,[excluded.id]]);
      assert.deepEqual(receipts.map(item=>item.total),[2,2,1]);
      assert.deepEqual(receipts.map(item=>item.ids),receipts.map(item=>item.httpIds));
      assert.deepEqual(receipts.map(item=>item.total),receipts.map(item=>item.httpTotal));
    });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
