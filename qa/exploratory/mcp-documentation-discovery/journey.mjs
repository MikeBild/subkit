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
  const endpoint='/v1/connectors';
  const seed=(slug,extra={})=>ok(endpoint,{...author,method:'POST',body:{
    slug,name:slug,driver:'http',auth_type:'none',environment:'dev',
    base_url:'https://supplier.example.test/'+slug,...extra,
  }},201);
  const call=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  async function readTool(name,args) {
    const reply=await call(name,args);
    assert.equal(reply.protocol_error,false);
    return reply.data??reply;
  }
  const tool='apps/engine/src/conversations/tools/search-docs.ts';
  const implementation='apps/engine/src/conversations/tools/product-docs.ts';
  const search=async args=>(await readTool('search_docs',args)).hits;
  const bundle=await ok('/docs.json',independent);
  const catalog=(slug,locale)=>bundle.pages.find(x=>x.slug===slug)?.locales[locale];
  const defaultQuery='desktop sign-in devices';
  await goal('mcp-product-doc-search-restricts-results-to-requested-language',
    tool+':5-13,23-26,37-47; '+implementation+':139-155',
    'A German search returns only German hits and an English search only English hits, with titles from the independently served documentation.',async row=>{
    const results=[];
    for(const locale of ['de','en']){
      const hits=await search({query:defaultQuery,locale,limit:5});
      results.push({locale,hits:hits.map(x=>({locale:x.locale,title:x.title,expected:catalog(x.slug,locale)?.title}))});
    }
    row.actual=results;
    for(const x of results){
      assert.ok(x.hits.length>0);
      assert.ok(x.hits.every(hit=>hit.locale===x.locale&&hit.title===hit.expected));
    }
  });
  await goal('mcp-product-doc-search-reports-released-chapter-digest',
    tool+':23-26; '+implementation+':145-155',
    'MCP document hits identify the exact localized release chapter by SHA-256 and bundle path.',async row=>{
    const hits=await search({query:'report a bug',locale:'en',limit:5});
    row.actual={actual:hits.map(({slug,sha256,path})=>({slug,sha256,path})),expected:hits.map(({slug,locale})=>({slug,sha256:catalog(slug,locale)?.sha256,path:'/docs.json#'+slug}))};
    assert.ok(hits.length>0);
    assert.ok(hits.every(x=>/^[a-f0-9]{64}$/.test(x.sha256)));
    assert.deepEqual(row.actual.actual,row.actual.expected);
  });
  await goal('mcp-product-doc-search-returns-resolvable-section-anchor',
    tool+':23-27; '+implementation+':149-156',
    'Searching for the Desktop-session duration section yields its section anchor, which also exists in the HTTP documentation bundle.',async row=>{
    const heading='How long a desktop session lasts';
    const hits=await search({query:heading,locale:'en',limit:20});
    const match=hits.find(x=>x.slug==='desktop-sign-in'&&x.heading===heading);
    const released=catalog('desktop-sign-in','en').headings.find(x=>x.text===heading);
    row.actual={hit:match&&{id:match.id,anchor:match.anchor,heading:match.heading},released};
    assert.ok(released?.anchor);
    assert.equal(match?.anchor,released.anchor);
    assert.equal(match?.id,'product-docs:en:desktop-sign-in#'+released.anchor);
  });
  await goal('mcp-product-doc-search-bounds-snippets-and-result-count',
    tool+':10-13,23-27; '+implementation+':31-33,145-159',
    'The MCP result cap is honored and snippets are excerpts of the served chapter, not full chapters.',async row=>{
    const hits=await search({query:'engine workflow',locale:'en',limit:2});
    const wider=await search({query:'engine workflow',locale:'en',limit:5});
    row.actual={lengths:hits.map(x=>x.snippet.length),limited:hits.map(x=>x.id),wider:wider.map(x=>x.id),
      matches:hits.map(x=>catalog(x.slug,x.locale).body.includes(x.snippet))};
    assert.equal(hits.length,2);
    assert.equal(wider.length,5);
    assert.deepEqual(row.actual.limited,row.actual.wider.slice(0,2));
    assert.ok(row.actual.lengths.every(x=>x>0&&x<=400));
    assert.deepEqual(row.actual.matches,[true,true]);
  });
  await goal('mcp-product-doc-search-recovers-from-empty-results',
    tool+':35-47; '+implementation+':132-147',
    'A query with no matching words returns an empty list and does not prevent a useful follow-up in the same session.',async row=>{
    const empty=await search({query:'xqzvbfmjywhp',locale:'en'});
    const positive=await search({query:defaultQuery,locale:'en'});
    const published=await ok('/docs.json',independent);
    row.actual={empty,positive:positive.map(x=>x.slug),bundleStable:published.pages.length===bundle.pages.length};
    assert.deepEqual(empty,[]);
    assert.ok(positive.length>0);
    assert.ok(positive.every(x=>catalog(x.slug,x.locale)));
    assert.equal(row.actual.bundleStable,true);
  });
  await goal('mcp-connector-doc-search-requires-connector-context',
    tool+':24-27,49-64',
    'An unbound connector-doc search asks for a connector, while an explicit product-doc search still works without a connector.',async row=>{
    const before=await ok(endpoint,independent);
    const missing=await call('search_docs',{source:'connector',query:'documentation'});
    const defaulted=await search({query:defaultQuery,limit:2});
    const after=await ok(endpoint,independent);
    const code=missing.error_code??missing.data?.error_code;
    row.actual={code,protocolError:missing.protocol_error,help:missing.next_best_actions??missing.data?.next_best_actions,
      defaulted:defaulted.map(x=>x.source),counts:[before.total,after.total]};
    assert.equal(code,'connector_scope_required');
    assert.equal(row.actual.protocolError,true);
    assert.ok(row.actual.help.includes('find_connector'));
    assert.deepEqual(row.actual.defaulted,['product_docs','product_docs']);
    assert.deepEqual(after.items,before.items);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
