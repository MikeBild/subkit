import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'MCP with independent Engine HTTP readback', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');
let cookie, prefix, csrf;

async function http(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? ''));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

function definition(name) {
  const goal = 'Review a synthetic inventory tally.';
  return {
    name, goal, done_when: 'Report the tally', environment: 'dev',
    plan: { title: 'Review', goal, cancelled: false, completion_step_id: null, steps: [{
      id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null,
      criterion: { kind: 'assessment', description: 'Tally reviewed', result: null },
    }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
  };
}
try {
  const local = await http('/v1/identity/local-session', { method:'POST', headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  }, body:{device_id:randomUUID(),device_label:'Synthetic knowledge reader',owner:{name:'Fixture owner'}} });
  assert.equal(local.status,200);
  cookie = local.response.headers.getSetCookie()[0].split(';')[0];
  prefix = '/cockpit/i/' + local.result.installation_id + '/api';
  const session = {session:true};
  csrf = (await ok(prefix+'/v1/cockpit/bootstrap',session)).csrf_token;
  const owner = await ok(prefix+'/v1/identity/whoami',session);
  async function keyFor(id, name) {
    return (await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
      owner_kind:'user',owner_id:id,name,scopes:['*','mcp:authoring','mcp:admin'],
    }},201)).plaintext_key;
  }
  const author = {key:await keyFor(owner.id,'Fixture curator')};
  const reader = await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
    email:'knowledge-observer@example.test',display_name:'Independent knowledge reader',role:'admin',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
  assert.notEqual(owner.id,reader.id);
  const peer = {key:await keyFor(reader.id,'Independent knowledge reader')};
  const client = new Client(base,'Synthetic task operator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  const route='/v1/knowledge-sources';
  const tools='apps/engine/src/conversations/tools/engine-api/knowledge-sources.ts';
  const ops='apps/engine/src/api/operations/knowledge-sources.ts';
  const create=(slug,extra={})=>ok(route+'/inline',{...author,method:'POST',body:{slug,name:slug,
    content:'# Test source\n\nSynthetic reference content for '+slug,...extra}},201);
  const bundle=async(slug,files)=>(await ok(route+'/bundle',{...author,method:'POST',body:{slug,name:slug,files}})).knowledge_source;
  const apiRead=(id,args={})=>ok(route+'/'+id+'/chunks?'+new URLSearchParams({limit:200,...args}),peer);
  const mcpCall=(name,args)=>client.call(name,args,{includeProtocolStatus:true});
  async function tool(name,args){
    const result=await mcpCall(name,args);
    assert.equal(result.protocol_error,false);
    return result.data??result;
  }
  const read=(id,args={})=>tool('read_knowledge',{knowledge_source_id:id,...args});
  const project=({ordinal,title,path,content})=>({ordinal,title,path,content});
  const lightweight=({ordinal,path})=>({ordinal,path});
  const reference=await bundle('mcp-path-recovery-control',[
    {path:'/historique.md',content:'# Historique\n\nMesures relevées à Zürich.'},
    {path:'/registre.md',content:'# Registre\n\nContrôle indépendant pour 東京.'},
  ]);
  await goal('mcp-knowledge-read-missing-path-recovers-to-original-document',tools+':52-93; apps/engine/src/mcp/adapter.ts:109-123; apps/engine/src/conversations/tools/result-payload.ts:49-81',
    'An unknown path returns path_not_found with recovery guidance, and a valid path returns the same saved document as independent HTTP.',async row=>{
    const missing='/absent-fixture.md', existing='/historique.md';
    const refused=await mcpCall('read_knowledge',{knowledge_source_id:reference.id,path:missing});
    const failure=refused.data??refused;
    const httpMissing=await apiRead(reference.id,{path:missing});
    const wire=await apiRead(reference.id,{path:existing});
    const recovered=await read(reference.id,{path:existing});
    row.actual={error:failure.error_code,hint:failure.message,protocolError:refused.protocol_error,returned:recovered.chunks.map(lightweight),missingCount:httpMissing.items.length};
    assert.equal(refused.protocol_error,true);assert.equal(failure.error_code,'path_not_found');assert.match(failure.message,/without path/);assert.deepEqual(httpMissing.items,[]);
    assert.ok(wire.items.length>0);assert.deepEqual(recovered.chunks.map(project),wire.items.map(project));
  });
  await goal('mcp-knowledge-read-drains-whole-source-across-row-ceiling',tools+':63-83,110-124',
    'A whole-source read continues after the first 50 rows and reconstructs the same ordered inventory without overlapping results.',async row=>{
    const fixture=await bundle('over-one-mcp-page',Array.from({length:54},(_,i)=>({
      path:'/document-'+String(i).padStart(2,'0')+'.md',content:'# Synthetic section '+i+'\n\nDistinct warehouse record '+i+'.',
    })));
    const wire=await apiRead(fixture.id);
    assert.equal(wire.items.length,54);
    const firstPage=await read(fixture.id), nextPage=await read(fixture.id,{offset:firstPage.next_offset??0});
    const items=[...firstPage.chunks,...nextPage.chunks];
    row.actual={first:firstPage.chunks.length,next:firstPage.next_offset,remainder:nextPage.chunks.length,last:nextPage.next_offset??null,
      total:firstPage.source.chunk_count,ending:items.slice(-3).map(lightweight)};
    assert.equal(firstPage.next_offset,50);assert.equal(firstPage.chunks.length,50);
    assert.equal(nextPage.next_offset,undefined);assert.equal(firstPage.source.chunk_count,54);
    assert.deepEqual(items.map(project),wire.items.map(project));
  });
  await goal('mcp-knowledge-read-character-ceiling-resumes-at-next-unread-chunk',tools+':63-83,96-125',
    'A character-limited page advances by its actual length, not by the maximum row count, and the next page starts with the first omitted text.',async row=>{
    const fixture=await bundle('mcp-character-window',Array.from({length:16},(_,i)=>({
      path:'/extract-'+String(i).padStart(2,'0')+'.md',content:'# Segment '+i+'\n\n'+('synthetic reading material number '+i+' ').repeat(140),
    })));
    const complete=await apiRead(fixture.id);
    assert.ok(complete.items.length<50);
    assert.ok(complete.items.reduce((t,x)=>t+x.content.length,0)>64000);
    const page1=await read(fixture.id), page2=await read(fixture.id,{offset:page1.next_offset??0});
    const characterCount=page1.chunks.reduce((t,x)=>t+x.content.length,0);
    row.actual={first:page1.chunks.length,offset:page1.next_offset,characterCount,then:page2.chunks[0]?.path,
      final:page2.next_offset??null,independent:complete.items.length};
    assert.ok(characterCount<=64000);assert.equal(page1.next_offset,page1.chunks.length);
    assert.ok(page1.chunks.length<complete.items.length);assert.equal(page2.next_offset,undefined);
    assert.deepEqual([...page1.chunks,...page2.chunks].map(project),complete.items.map(project));
  });
  await goal('mcp-knowledge-list-missing-category-discloses-neighboring-options',ops+':145-155; apps/engine/src/api/operations/knowledge-source-tools.ts:89-108',
    'A category with no records gives an empty selected list and points to sources in other actual catalog blocks.',async row=>{
    const left=await create('category-recovery-north',{category:'north-block'});
    const right=await create('category-recovery-south',{category:'south-block'});
    const absent='missing-control-block';
    const mcp=await tool('list_knowledge_sources',{category:absent});
    const control=await ok(route+'?'+new URLSearchParams({category:absent}),peer);
    const ids=(mcp.sources_in_other_categories??[]).map(x=>x.id);
    row.actual={selected:mcp.sources,categories:mcp.categories,suggestions:ids,hint:mcp.hint,http:control.items};
    assert.deepEqual(mcp.sources,[]);assert.deepEqual(control.items,[]);
    assert.ok(mcp.categories.includes('north-block')&&mcp.categories.includes('south-block'));
    assert.ok(ids.includes(left.id)&&ids.includes(right.id));assert.match(mcp.hint,/missing-control-block/);
  });
  await goal('mcp-knowledge-detail-reconciles-persisted-workflow-binding',ops+':159-190',
    'The MCP detail identifies the saved workflow-specific knowledge binding and does not confuse it with a global sibling.',async row=>{
    const flow=await ok('/v1/workflows',{...author,method:'POST',body:{slug:'knowledge-bound-flow',name:'Reader control flow',
      trigger:{kind:'request'},steps:[{kind:'transform',id:'result',language:'javascript',expression:'return 1;'}]}},201);
    const title='Procédure 北海道';
    const bound=await create('workflow-detail-control',{name:title,scope:'workflow',workflow_id:flow.id});
    const unbound=await create('workflow-detail-sibling',{name:title});
    const mcp=(await tool('get_knowledge_source',{id:bound.id})).source;
    const sibling=(await tool('get_knowledge_source',{id:unbound.id})).source;
    const http=await ok(route+'/'+bound.id,peer);
    const view=({id,name,scope,workflow_id})=>({id,name,scope,workflow_id});
    row.actual={mcp:view(mcp),http:view(http),sibling:view(sibling)};
    assert.deepEqual(row.actual.mcp,row.actual.http);assert.equal(mcp.workflow_id,flow.id);
    assert.equal(mcp.scope,'workflow');assert.equal(sibling.scope,'global');assert.equal(sibling.workflow_id,null);
    assert.notEqual(mcp.id,sibling.id);
  });
  await goal('mcp-knowledge-search-empty-tag-filter-suggests-persisted-topic',tools+':29-48; apps/engine/src/knowledge/core/search-hint.ts:10-48',
    'An empty search caused by an unknown tag names that tag and suggests a topic tag from the independently saved catalog.',async row=>{
    const saved=await create('search-topic-control',{tags:['synthetic-route-topic'],content:'# Northwind depot\n\nNorthwind dispatch handoff.'});
    const http=await ok(route+'/'+saved.id,peer);
    const missing='unknown-topic-control';
    const find=await tool('search_knowledge',{query:'Northwind dispatch',tags:[missing],limit:5});
    row.actual={hits:find.hits,offered:find.available_tags,hint:find.hint,stored:http.tags};
    assert.deepEqual(find.hits,[]);assert.ok(http.tags.includes('synthetic-route-topic'));
    assert.ok(find.available_tags.includes('synthetic-route-topic'));
    assert.match(find.hint,/unknown-topic-control/);assert.match(find.hint,/synthetic-route-topic/);
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
