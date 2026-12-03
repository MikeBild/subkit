import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const requestTrace=()=>randomBytes(16).toString('hex');
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], attempts: [] };
import { Client } from '../mcp-member-task/client.mjs';
const wire = [];
report.mcp = wire;
let cookie, prefix, csrf;
async function api(path, options = {}) {
  const { method = 'GET', body, key, session, headers, binary } = options;
  const id=requestTrace();
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { 'x-trace-id':id,...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id')??id, code: binary ? null : result?.code ?? null });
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
  const client=new Client(base,'integration operator',admin,wire,requestTrace);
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

  await goal('mcp-connector-category-move-refreshes-existing-session',
    'apps/engine/src/api/operations/connectors.ts:78-90,207-249,401-427',
    'A connector moved to a new category appears there and disappears from the old list in the existing MCP session.',async row=>{
    const target=await add('moved-supplier',{category:'qa-before'});
    const peer=await add('peer-supplier',{category:'qa-before'});
    const lists=async()=>Object.fromEntries(await Promise.all(['qa-before','qa-after'].map(async category=>{
      const reply=await call('list_connectors',{category});
      const http=await ok(route+'?'+new URLSearchParams({category}),independent);
      const mcp=projection(reply);
      return [category,{error:reply.protocol_error,mcp:ids(mcp),http:ids(http),total:mcp.total}];
    })));
    const before=await lists();
    const moved=await api(route+'/'+target.id,{...author,method:'PATCH',body:{category:'qa-after'}});
    const after=await lists();
    row.actual={before,after,patch:{status:moved.status,code:moved.result?.code}};
    assert.equal(moved.status,200);
    const expectList=values=>({error:false,mcp:values.toSorted(),http:values.toSorted(),total:values.length});
    assert.deepEqual(before,{'qa-before':expectList([target.id,peer.id]),'qa-after':expectList([])});
    assert.deepEqual(after,{'qa-before':expectList([peer.id]),'qa-after':expectList([target.id])});
  });
  await goal('integration-http-pages-filtered-connector-catalog',
    'apps/engine/src/api/operations/connectors.ts:60-75,193-205',
    'Sorted category pages return each matching connector once, keep the same filtered total and reject a zero limit.',async row=>{
    const category='qa-page';
    const fixtures=[];
    for(const part of ['alpha','bravo','charlie']) fixtures.push(await add('catalog-'+part,{category,display_name:part}));
    const excluded=await add('catalog-excluded',{category:'qa-excluded'});
    const list=await call('list_connectors',{category});
    const control=projection(list);
    const query=route+'?'+new URLSearchParams({category,sort:'name',order:'asc'});
    const readSlice=async(offset,limit=2)=>ok(query+'&offset='+offset+'&limit='+limit,independent);
    const before=await readSlice(0,10);
    const denied=await api(query+'&limit=0',independent);
    const first=await readSlice(0);
    const second=await readSlice(2);
    const empty=await readSlice(4);
    const pages=[first,second,empty].map(x=>({ids:x.items.map(i=>i.id),total:x.total}));
    const expected=fixtures.map(i=>i.id);
    row.actual={pages,expected,excluded:excluded.id,mcp:ids(control),denied:{status:denied.status,code:denied.result?.code}};
    assert.equal(list.protocol_error,false);
    assert.deepEqual(ids(control),expected.toSorted());
    assert.deepEqual(ids(before),expected.toSorted());
    assert.deepEqual(row.actual.denied,{status:400,code:'bad_request'});
    assert.deepEqual(pages,[{ids:expected.slice(0,2),total:3},{ids:expected.slice(2),total:3},{ids:[],total:3}]);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
