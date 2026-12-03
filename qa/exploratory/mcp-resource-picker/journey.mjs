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
  await goal('mcp-knowledge-picker-hides-archived-source',resources+':230-253; apps/engine/src/api/operations/knowledge-sources.ts:230-252',
    'Archiving a knowledge source removes it from the MCP picker while leaving a distinct active source available.',async row=>{
    const a=await seed('archive-picker','Archive me'),b=await seed('keep-picker','Keep me');
    const before=[Boolean(await entry('knowledge://'+a.id)),Boolean(await entry('knowledge://'+b.id))];
    await ok(knowledge+'/'+a.id,{...author,method:'PATCH',body:{status:'inactive'}});
    row.actual={before,after:[Boolean(await entry('knowledge://'+a.id)),Boolean(await entry('knowledge://'+b.id))],status:(await ok(knowledge+'/'+a.id,peer)).status};
    assert.deepEqual(row.actual,{before:[true,true],after:[false,true],status:'inactive'});
  });
  await goal('mcp-connector-picker-reflects-display-name-change',resources+':209-228; apps/engine/src/api/operations/connectors.ts:405-433',
    'Changing an integration display name updates its MCP picker title at the same URI.',async row=>{
    const original=await connect('rename-picker'),uri='connector://'+original.id;
    const before=await entry(uri),name='Service Zürich 東京';
    await ok(connector+'/'+original.id,{...author,method:'PATCH',body:{name}});
    const after=await entry(uri);
    const saved=await ok(connector+'/'+original.id,peer);
    row.actual={before:before?.title,after:after?.title,uri:after?.uri,stored:saved.display_name??saved.name};
    assert.deepEqual(row.actual,{before:'Synthetic rename-picker',after:name,uri,stored:name});
  });
  await goal('mcp-connector-template-resolves-inventory-uri',resources+':378-396,745-789',
    'The advertised Connector template resolves a saved integration and exposes its existing identifier.',async row=>{
    const saved=await connect('template-picker');
    const list=await client.rpc('resources/templates/list',{});
    const template=list.resourceTemplates.find(t=>t.name==='Connector');
    assert.equal(template?.uriTemplate,'connector://{id}');
    const uri=template.uriTemplate.replace('{id}',saved.id);
    const output=await read(uri), independent=await ok(connector+'/'+saved.id,peer);
    row.actual={template:template.uriTemplate,uri:output.uri,media:output.mimeType,id:JSON.parse(output.text).id,stored:independent.id};
    assert.deepEqual(row.actual,{template:'connector://{id}',uri,media:'application/json',id:saved.id,stored:saved.id});
  });
  await goal('mcp-knowledge-resource-header-tracks-source-name',resources+':545-563; apps/engine/src/mcp/capabilities/knowledge-resource.ts:12-16',
    'The Markdown resource preamble reflects the new source title without replacing its document text.',async row=>{
    const saved=await seed('header-title','Old handbook'),uri='knowledge://'+saved.id;
    const before=await read(uri);
    await ok(knowledge+'/'+saved.id,{...author,method:'PATCH',body:{name:'Handbook Zürich'}});
    const after=await read(uri), independent=await ok(knowledge+'/'+saved.id,peer);
    row.actual={before:before.text.split('\n')[0],after:after.text.split('\n')[0],sameBody:before.text.split('\n').slice(1).join('\n')===after.text.split('\n').slice(1).join('\n'),stored:independent.name};
    assert.match(row.actual.before,/^<!-- knowledge source: Old handbook /);
    assert.match(row.actual.after,/^<!-- knowledge source: Handbook Zürich /);
    assert.equal(row.actual.stored,'Handbook Zürich'); assert.equal(row.actual.sameBody,true);
  });
  await goal('mcp-file-picker-presents-upload-media-type',resources+':309-345',
    'The picker advertises the stored CSV media type and title rather than the generic file-template media type.',async row=>{
    const filename='synthetic-catalog.csv',content_type='text/csv';
    const saved=await ok(file+'/inline',{...author,method:'POST',body:{filename,content_type,content_base64:Buffer.from('city,items\nZürich,2\n').toString('base64')}},201);
    const found=(await listed()).find(x=>x.name===filename),independent=await ok(file+'/'+saved.id,peer);
    row.actual={name:found?.name,media:found?.mimeType,stored:independent.content_type};
    assert.deepEqual(row.actual,{name:filename,media:content_type,stored:content_type});
  });
  await goal('mcp-file-resource-read-records-client-source',resources+':491-535; apps/engine/src/audit/types.ts:271',
    'An MCP file read is audited as a download attributed to MCP, and browsing the picker alone does not create a download record.',async row=>{
    const saved=await upload('mcp-audit-receipt.md','# Synthetic inventory');
    const found=(await listed()).find(x=>x.name===saved.filename);
    assert.ok(found?.uri?.startsWith('file://'));
    const uri=found.uri;
    const recordId=uri.slice('file://'.length);
    const audit=async()=>(await ok('/v1/audit-log?resource_type=file&resource_id='+encodeURIComponent(recordId),peer)).items.filter(x=>x.resource_id===recordId&&x.action==='file.downloaded');
    const before=await audit();
    const output=await read(uri);
    const after=await audit();
    row.actual={before:before.length,after:after.map(e=>({source:e.metadata?.request_source,actor:e.actor_id})),text:output.text};
    assert.deepEqual(row.actual,{before:0,after:[{source:'mcp',actor:owner.id}],text:'# Synthetic inventory'});
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
