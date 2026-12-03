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
  }, body:{device_id:randomUUID(),device_label:'Synthetic resource lifecycle',owner:{name:'Fixture owner'}} });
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
  const resources='apps/engine/src/mcp/capabilities/resources.ts';
  const file='/v1/files';
  async function listed(){
    const items=[];let cursor;
    do{
      const page=await client.rpc('resources/list',cursor?{cursor}:{});
      items.push(...page.resources);cursor=page.nextCursor;
      if(items.length>1000)throw new Error('Resource fixture exceeds 1000 items');
    }while(cursor);
    return items;
  }
  const entry=async uri=>(await listed()).find(x=>x.uri===uri);
  const read=async uri=>(await client.rpc('resources/read',{uri})).contents[0];
  const payload=(filename,text)=>({filename,content_type:'text/markdown',content_base64:Buffer.from(text).toString('base64')});
  const upload=(name,text)=>ok(file+'/inline',{...author,method:'POST',body:payload(name,text)},201);
  const fileUri=id=>'file://'+id;
  async function download(id){
    const path=file+'/'+id+'/content', tag=trace();
    const reply=await fetch(base+path,{headers:{authorization:'Bearer '+peer.key,'x-trace-id':tag},signal:AbortSignal.timeout(20000)});
    const text=await reply.text();
    report.http.push({at:now(),path,method:'GET',status:reply.status,traceId:reply.headers.get('x-trace-id')??tag});
    assert.equal(reply.status,200);
    return text;
  }
  const knowledge='/v1/knowledge-sources';
  const seed=(slug,name)=>ok(knowledge+'/inline',{...author,method:'POST',body:{slug,name,content:'# Synthetic planning handbook\n\nNext review in Zürich.'}},201);
  const connector='/v1/connectors';
  const connect=slug=>ok(connector,{...author,method:'POST',body:{slug,name:'Synthetic '+slug,driver:'http',environment:'dev',auth_type:'none',base_url:'https://supplier.example.test/catalog'}},201);
  await goal('mcp-health-resource-matches-independent-operator-digest',resources+':348-363,468-489',
    'The advertised operator digest resource provides the same health summary as the independent HTTP API.',async row=>{
    const uri='subkit://operator/health-digest', item=await entry(uri);
    const wire=await read(uri), direct=await ok('/v1/operator/health-digest',peer);
    const shape=({window_hours,headline,all_clear,failure_groups,patch_candidates})=>({window_hours,headline,all_clear,failure_groups,patch_candidates});
    row.actual={label:item?.title,wire:shape(JSON.parse(wire.text)),direct:shape(direct),media:wire.mimeType};
    assert.equal(row.actual.label,'Operator health digest');assert.equal(row.actual.media,'application/json');
    assert.ok(row.actual.direct.window_hours>0);assert.deepEqual(row.actual.wire,row.actual.direct);
  });
  await goal('mcp-connector-picker-keeps-category-with-summary',resources+':42-50,209-228',
    'Connector picker entries label the category without replacing the integration’s saved summary.',async row=>{
    const saved=await connect('category-picker');
    const uri='connector://'+saved.id;
    const old=await entry(uri);
    const category='regional-tools',description='Replenishment reports for Zürich.';
    await ok(connector+'/'+saved.id,{...author,method:'PATCH',body:{category,description}});
    const now=await entry(uri),direct=await ok(connector+'/'+saved.id,peer);
    row.actual={before:old?.description,after:now?.description,category:direct.category,description:direct.description};
    assert.notEqual(row.actual.before,row.actual.after);
    assert.deepEqual([row.actual.after,row.actual.category,row.actual.description],['[regional-tools] '+description,category,description]);
  });
  await goal('mcp-workflow-picker-excludes-archived-definition',resources+':283-306; apps/engine/src/api/operations/workflows.ts:394-399',
    'Archiving a workflow removes it from the MCP resource picker without removing an active neighbor.',async row=>{
    const create=slug=>ok('/v1/workflows',{...author,method:'POST',body:{slug,name:slug,trigger:{kind:'request'},steps:[{kind:'transform',id:'receipt',language:'javascript',expression:'return 123;'}]}},201);
    const a=await create('picker-archive-workflow'),b=await create('picker-active-workflow');
    const pair=async()=>{const uris=new Set((await listed()).map(x=>x.uri));return [uris.has('workflow://'+a.id),uris.has('workflow://'+b.id)];};
    const before=await pair();
    await ok('/v1/workflows/'+a.id+'/metadata',{...author,method:'PATCH',body:{lifecycle:'archived'}});
    row.actual={before,after:await pair(),lifecycle:(await ok('/v1/workflows/'+a.id,peer)).lifecycle};
    assert.deepEqual(row.actual,{before:[true,true],after:[false,true],lifecycle:'archived'});
  });
  await goal('mcp-knowledge-template-opens-persisted-source',resources+':389-397,545-563',
    'The advertised knowledge URI template resolves a persisted source and returns its Markdown text.',async row=>{
    const source=await seed('template-knowledge','Regional supply handbook');
    const result=await client.rpc('resources/templates/list',{});
    const template=result.resourceTemplates.find(x=>x.name==='Knowledge source');
    assert.equal(template?.uriTemplate,'knowledge://{id}');
    const uri=template.uriTemplate.replace('{id}',source.id);
    const resource=await read(uri),direct=await ok(knowledge+'/'+source.id,peer);
    row.actual={uri:resource.uri,media:resource.mimeType,body:resource.text,name:direct.name};
    assert.equal(row.actual.uri,uri);assert.equal(row.actual.media,'text/markdown');
    assert.match(row.actual.body,/Regional supply handbook/);assert.match(row.actual.body,/Next review in Zürich/);
    assert.equal(row.actual.name,'Regional supply handbook');
  });
  await goal('mcp-file-picker-counts-multibyte-content-bytes',resources+':309-345',
    'The picker presents the actual byte count of a non-ASCII text file rather than a character count.',async row=>{
    const text='# Zürich 東京', name='byte-count-fixture.md';
    const saved=await upload(name,text);
    const item=(await listed()).find(x=>x.name===name);
    const bytes=Buffer.byteLength(await download(saved.id));
    row.actual={picker:item?.size,bytes,characters:text.length};
    assert.ok(bytes>text.length);assert.equal(item?.size,bytes);assert.equal(bytes,Buffer.byteLength(text));
  });
  await goal('mcp-connector-picker-forgets-deleted-destination',resources+':202-228; apps/engine/src/api/operations/connectors.ts:335-380',
    'A removed integration stops appearing in the resource picker while its sibling remains discoverable.',async row=>{
    const a=await connect('removed-picker-connector'),b=await connect('kept-picker-connector');
    const A='connector://'+a.id,B='connector://'+b.id;
    const before=[Boolean(await entry(A)),Boolean(await entry(B))];
    const removed=await http(connector+'/'+a.id,{...author,method:'DELETE'});
    const missing=await http(connector+'/'+a.id,peer);
    row.actual={before,after:[Boolean(await entry(A)),Boolean(await entry(B))],deleted:removed.status,http:[missing.status,missing.result?.code]};
    assert.deepEqual(row.actual,{before:[true,true],after:[false,true],deleted:204,http:[404,'not_found']});
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
