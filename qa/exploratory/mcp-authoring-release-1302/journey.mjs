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

  await goal('mcp-connector-reports-placeholders-without-credential',
    'apps/engine/src/api/operations/connectors.ts:366-374',
    'A connector without credentials exposes its base URL placeholder and no credential placeholders.',async row=>{
      const slug='qa-dispatch-placeholders';
      const baseUrl='https://dispatch.example.test/v1';
      const created=await ok(route,{...author,method:'POST',body:{
        slug,name:'Synthetic dispatch',driver:'http',auth_type:'none',environment:'dev',base_url:baseUrl,
      }},201);
      const reply=await call('get_connector',{id:created.id});
      const selected=projection(reply);
      const stored=await ok(route+'/'+created.id,independent);
      row.actual={reply,independent:{id:stored.id,slug:stored.slug,environment:stored.environment,base_url:stored.base_url}};
      assert.equal(reply.protocol_error,false);
      assert.equal(selected.connector.id,stored.id);
      assert.equal(selected.connector.slug,slug);
      assert.equal(stored.base_url,baseUrl);
      assert.equal(selected.connector.base_url,stored.base_url);
      assert.equal(selected.placeholders.url,'$'+'{connector.'+slug+'.base_url}');
      assert.deepEqual(selected.placeholders.credentials,[]);
    });

  await goal('mcp-template-matches-confluence-rest-api-prefix',
    'apps/engine/src/conversations/tools/match-connector-template-by-url.ts:22-29; apps/engine/src/connectors/templates.json:5361-5366,5412',
    'The documented Confluence REST API address selects Confluence in MCP and HTTP. A Stripe API address selects Stripe instead.',async row=>{
      const fixtures=[
        ['https://api.atlassian.com/ex/confluence/qa-fixture/wiki/api/v2/pages/83907824','confluence'],
        ['https://api.stripe.com/v1/customers','stripe'],
      ];
      const receipts=[];
      for(const [url,expected] of fixtures){
        const reply=await call('match_connector_template_by_url',{url,limit:1});
        const http=await ok('/v1/connector-templates/match-url?url='+encodeURIComponent(url)+'&limit=1',independent);
        const mcp=projection(reply);
        receipts.push({expected,protocolError:reply.protocol_error,mcpMatched:mcp.matched,httpMatched:http.matched,
          mcp:mcp.matches?.map(match=>match.slug),http:http.matches.map(match=>match.slug)});
      }
      row.actual={receipts};
      for(const receipt of receipts){
        assert.equal(receipt.protocolError,false);
        assert.equal(receipt.mcpMatched,true);
        assert.equal(receipt.httpMatched,true);
        assert.deepEqual(receipt.mcp,[receipt.expected]);
        assert.deepEqual(receipt.http,[receipt.expected]);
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
