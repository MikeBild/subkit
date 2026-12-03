import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], mcp: [], attempts: [] };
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

const route = '/v1/knowledge-sources';
const apiDoc = 'apps/engine/src/api/operations/knowledge-sources.ts';
const schema = 'apps/engine/src/knowledge/types.ts';
const ids = rows => rows.map(row => row.id).sort();

try {
  const local = await http('/v1/identity/local-session', { method:'POST', headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  }, body:{device_id:randomUUID(),device_label:'Cross-surface knowledge',owner:{name:'Fixture owner'}} });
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
  const client = new Client(base,'Cross-surface curator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const mcpList = async (args={}) => (await tool('list_knowledge_sources',args)).sources;
  const mcpDetail = async id => (await tool('get_knowledge_source',{id})).source;
  const create = (slug, extra={}) => ok(route+'/inline',{...author,method:'POST',body:{
    slug,name:slug,content:'# Synthetic source\n\nThe independent fixture text belongs to '+slug+'.',...extra,
  }},201);
  const detail = id => ok(route+'/'+id,peer);
  const list = async query => (await ok(route+'?'+new URLSearchParams(query),peer)).items;
  const patch = (id,body) => ok(route+'/'+id,{...author,method:'PATCH',body});
  const select = ({id,name,description,description_source,tags,scope,workflow_id,status,category}) =>
    ({id,name,description,description_source,tags,scope,workflow_id,status,category});

  await goal('cross-knowledge-operator-replaces-source-tags-in-connected-mcp',
    schema+':55-75,102-119; '+apiDoc+':144-155,229-252',
    'A tag replacement updates the exact tags in an already-connected MCP catalog, matches a second HTTP reader and does not change the sibling source.',async row=>{
    const a=await create('qa-tags-replace',{category:'qa-cross-tags',tags:['old-tag']});
    const sibling=await create('qa-tags-sibling',{category:'qa-cross-tags',tags:['peer-tag']});
    const before=(await mcpList({category:a.category})).find(x=>x.id===a.id);
    const tags=['billing','priority-triage'];
    await patch(a.id,{tags});
    const after=await mcpList({category:a.category});
    row.actual={before:before?.tags,mcp:after.find(x=>x.id===a.id)?.tags,http:(await detail(a.id)).tags,
      sibling:after.find(x=>x.id===sibling.id)?.tags};
    assert.deepEqual(row.actual,{before:['old-tag'],mcp:tags,http:tags,sibling:['peer-tag']});
  });

  await goal('cross-knowledge-curator-publishes-manual-description-to-tool-catalog',
    schema+':102-119; '+apiDoc+':144-155,229-256',
    'A manually saved description appears with its exact wording in MCP list and detail. The separate HTTP detail identifies the manual origin and preserves the source ID.',async row=>{
    const a=await create('qa-description-manual',{category:'qa-cross-description',description:'Initial description'});
    const before=await detail(a.id);
    const description='Factures à vérifier · 東京, édition 2';
    await patch(a.id,{description});
    const filter=(await mcpList({category:a.category})).find(x=>x.id===a.id);
    const mcp=await mcpDetail(a.id);
    const http=await detail(a.id);
    row.actual={before:before.description,list:filter?.description,mcp:select(mcp),http:select(http)};
    assert.equal(row.actual.before,'Initial description');
    assert.equal(row.actual.list,description);
    assert.equal(mcp.description,description);
    assert.equal(http.description_source,'human');
    assert.equal(http.id,a.id);
    assert.deepEqual(row.actual.mcp,row.actual.http);
  });

  await goal('cross-knowledge-source-category-move-refreshes-old-and-new-blocks',
    schema+':102-119; '+apiDoc+':50-64,135-155',
    'An existing MCP session and independent HTTP reader agree that the moved source left the original block, joined the destination, and kept its ID.',async row=>{
    const old='qa-category-from', next='qa-category-to';
    const a=await create('qa-category-move',{category:old});
    const control=await create('qa-category-control',{category:old});
    const before=ids(await mcpList({category:old}));
    await patch(a.id,{category:next});
    row.actual={before,mcpOld:ids(await mcpList({category:old})),mcpNew:ids(await mcpList({category:next})),
      httpOld:ids(await list({category:old})),httpNew:ids(await list({category:next})),moved:(await detail(a.id)).id};
    assert.deepEqual(row.actual,{before:[a.id,control.id].sort(),mcpOld:[control.id],mcpNew:[a.id],
      httpOld:[control.id],httpNew:[a.id],moved:a.id});
  });

  await goal('cross-knowledge-source-scope-move-retains-source-identity',
    schema+':102-119; '+apiDoc+':50-64,247-256',
    'Retargeting a global source to a named workflow preserves its ID, updates MCP detail, and removes it from the independent global-scope report.',async row=>{
    const a=await create('qa-source-retarget',{category:'qa-cross-scope',scope:'global'});
    const control=await create('qa-source-global-control',{category:'qa-cross-scope',scope:'global'});
    const workflow=await ok('/v1/workflows',{...author,method:'POST',body:{
      slug:'qa-knowledge-target',name:'Knowledge target',
      steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}],
    }},201);
    const before=await mcpDetail(a.id);
    await patch(a.id,{scope:'workflow',workflow_id:workflow.id});
    const after=await mcpDetail(a.id);
    const target=await list({category:a.category,scope:'workflow',workflow_id:workflow.id});
    const global=await list({category:a.category,scope:'global'});
    row.actual={before:before.scope,after:select(after),target:ids(target),global:ids(global),http:select(await detail(a.id))};
    assert.equal(row.actual.before,'global');
    assert.equal(after.id,a.id);
    assert.equal(after.scope,'workflow');
    assert.equal(after.workflow_id,workflow.id);
    assert.deepEqual(row.actual.target,[a.id]);
    assert.deepEqual(row.actual.global,[control.id]);
    assert.deepEqual(row.actual.after,row.actual.http);
  });

  await goal('cross-knowledge-inactive-source-visible-to-catalog-maintainer',
    schema+':113-121; '+apiDoc+':50-64,144-155,247-256',
    'Archiving a source leaves its inactive descriptor visible in the maintenance inventory, while independent HTTP filters keep it outside the active list.',async row=>{
    const category='qa-cross-inactive';
    const a=await create('qa-source-inactive',{category});
    const control=await create('qa-source-active-control',{category});
    let active=[];
    for (let i=0;i<25;i++) {
      active=ids(await list({category,status:'active'}));
      if (active.includes(a.id)&&active.includes(control.id)) break;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    if (!active.includes(a.id)||!active.includes(control.id)) throw new Error('The two source fixtures did not become active');
    await patch(a.id,{status:'inactive'});
    const mcp=await mcpList({category});
    row.actual={activeBefore:active,activeAfter:ids(await list({category,status:'active'})),
      inactive:ids(await list({category,status:'inactive'})),mcp:mcp.find(x=>x.id===a.id)?.status,
      detail:(await mcpDetail(a.id)).status};
    assert.deepEqual(row.actual,{activeBefore:[a.id,control.id].sort(),activeAfter:[control.id],
      inactive:[a.id],mcp:'inactive',detail:'inactive'});
  });

  await goal('cross-knowledge-tag-overflow-rejects-companion-edit-and-recovers',
    schema+':113-119; '+apiDoc+':229-245',
    'The 20-tag limit rejects a 21-tag update with HTTP 400 bad_request and applies no companion edit. A valid 20-tag save is independently reopened through HTTP and MCP.',async row=>{
    const a=await create('qa-source-tag-boundary',{description:'Original description',tags:['original-tag']});
    const tags=Array.from({length:21},(_,i)=>'tag-'+String(i).padStart(2,'0'));
    const before=select(await detail(a.id));
    const refused=await http(route+'/'+a.id,{...author,method:'PATCH',body:{description:'Companion description',tags}});
    const unchanged=select(await detail(a.id));
    await patch(a.id,{description:'Companion description',tags:tags.slice(0,20)});
    const corrected=select(await detail(a.id));
    row.actual={status:refused.status,code:refused.result?.code,before,unchanged,corrected,mcp:select(await mcpDetail(a.id))};
    assert.equal(row.actual.status,400);
    assert.equal(row.actual.code,'bad_request');
    assert.deepEqual(row.actual.unchanged,row.actual.before);
    assert.equal(corrected.description,'Companion description');
    assert.deepEqual(corrected.tags,tags.slice(0,20));
    assert.deepEqual(row.actual.mcp,corrected);
  });
} catch (error) {
  report.setup_error = String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
