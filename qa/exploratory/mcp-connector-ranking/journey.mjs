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
  const list=params=>ok(endpoint+'?'+new URLSearchParams(params),independent);
  const contract='apps/engine/src/conversations/tools/find-connector.ts';
  const rank='apps/engine/src/conversations/tools/catalog-rank.ts';
  const find=args=>readTool('find_connector',args);
  const ids=x=>x.map(row=>row.id);
  await goal('mcp-find-connector-ranks-identity-before-description',
    contract+':97-106; '+rank+':3-9',
    'A connector matching the search in its name ranks ahead of a connector matching only in its description.',async row=>{
    const category='qa-ranking-priority';
    const b=await seed('qa-priority-description',{category,description:'Contains kingfisher staging records'});
    const a=await seed('qa-priority-name',{category,name:'Kingfisher records'});
    const result=await find({category,query:'kingfisher'});
    const saved=(await list({category})).items;
    row.actual={ranked:ids(result.matches),independent:ids(saved).sort(),identities:[a.id,b.id]};
    assert.deepEqual(row.actual.independent,[a.id,b.id].sort());
    assert.deepEqual(row.actual.ranked,[a.id,b.id]);
  });
  await goal('mcp-find-connector-explains-description-only-match',
    contract+':83-100; '+rank+':170-182',
    'A description-only connector match reports its description field and search term as the reason, while excluding an unrelated peer.',async row=>{
    const category='qa-ranking-reasons';
    const a=await seed('qa-archive-description',{category,description:'Holds telescope observations'});
    const b=await seed('qa-archive-comparison',{category,description:'Records train departures'});
    const result=await find({category,query:'telescope'});
    const before=(await list({category})).items;
    row.actual={matches:result.matches.map(x=>({id:x.id,reasons:x.reasons})),independent:ids(before).sort()};
    assert.deepEqual(row.actual.independent,[a.id,b.id].sort());
    assert.deepEqual(row.actual.matches,[{id:a.id,reasons:['description:telescope']}]);
  });
  await goal('mcp-find-connector-wildcard-reports-truncated-total',
    contract+':10-16,101-106; '+rank+':157-170',
    'With a wildcard query and a limit of one, the tool reports the full filtered total and marks the response as truncated.',async row=>{
    const category='qa-ranking-wildcard';
    const a=await seed('qa-wildcard-one',{category}),b=await seed('qa-wildcard-two',{category});
    const short=await find({query:'*',category,limit:1}), full=await find({query:'*',category,limit:10});
    const independent=ids((await list({category})).items).sort();
    row.actual={short:{ids:ids(short.matches),total:short.total,truncated:short.truncated},full:ids(full.matches).sort(),independent};
    assert.deepEqual(independent,[a.id,b.id].sort());
    assert.equal(short.matches.length,1);
    assert.equal(short.total,2);
    assert.equal(short.truncated,true);
    assert.ok(independent.includes(short.matches[0].id));
    assert.deepEqual(row.actual.full,independent);
  });
  await goal('mcp-find-connector-folds-accented-display-name',
    contract+':83-100; '+rank+':12-39',
    'An ASCII case-insensitive search finds the connector whose saved display name includes a diacritic.',async row=>{
    const category='qa-ranking-unicode';
    const a=await seed('qa-localized-name',{category,name:'Bücher terminal'});
    await seed('qa-alternate-name',{category,name:'Fahrplan records'});
    const result=await find({query:'BUCHER',category});
    const stored=await ok(endpoint+'/'+a.id,independent);
    row.actual={ids:ids(result.matches),stored:stored.display_name,display:result.matches[0]?.display_name};
    assert.equal(stored.display_name,'Bücher terminal');
    assert.deepEqual(row.actual.ids,[a.id]);
    assert.equal(row.actual.display,stored.display_name);
  });
  await goal('mcp-find-connector-combines-environment-and-category',
    contract+':23-36,122-131',
    'Selecting the dev environment inside a category excludes prod and excludes a dev connector from another category.',async row=>{
    const category='qa-ranking-environment';
    const a=await seed('qa-environment-dev',{category}),b=await seed('qa-environment-prod',{category,environment:'prod'});
    const c=await seed('qa-environment-other',{category:'qa-ranking-alternative'});
    const filter={category,environment:'dev'};
    const result=await find(filter);
    const stored=(await list(filter)).items;
    const base=(await list({category})).items;
    row.actual={mcp:ids(result.matches),http:ids(stored),unfiltered:ids(base).sort(),excluded:c.id};
    assert.deepEqual(row.actual.unfiltered,[a.id,b.id].sort());
    assert.deepEqual(row.actual.mcp,[a.id]);
    assert.deepEqual(row.actual.http,[a.id]);
  });
  await goal('mcp-find-connector-exact-id-overrides-text',
    contract+':16-23,103-121',
    'An explicit connector ID selects its exact record even when the query names a different real connector.',async row=>{
    const a=await seed('qa-id-selected',{name:'Quartz control'});
    const b=await seed('qa-text-selected',{name:'Daffodil baseline'});
    const query='daffodil';
    const text=await find({query});
    const exact=await find({query,id:a.id});
    const stored=await ok(endpoint+'/'+a.id,independent);
    row.actual={text:ids(text.matches),exact:ids(exact.matches),total:exact.total,stored:stored.id};
    assert.deepEqual(row.actual.text,[b.id]);
    assert.deepEqual(row.actual.exact,[a.id]);
    assert.equal(stored.id,a.id);
    assert.equal(exact.total,1);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
