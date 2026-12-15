import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';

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
  await allowWorkspaceEgress({base,prefix,cookie});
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
  await goal('mcp-file-resource-returns-localized-markdown-as-text',resources+':491-542',
    'Localized Markdown is returned in the text field with its media type and identical UTF-8 content.',async row=>{
    const original='# Über Zürich und 東京\n\n\x60x = 0\x60 · Décision\n';
    const saved=await upload('localized-resource.md',original), uri=fileUri(saved.id);
    const mcp=await read(uri),http=await download(saved.id);
    row.actual={mcp,http,expected:original};
    assert.equal(mcp.uri,uri);assert.equal(mcp.mimeType,'text/markdown');assert.ok(!Object.hasOwn(mcp,'blob'));
    assert.equal(mcp.text,http);assert.equal(http,original);
  });
  await goal('mcp-file-resource-title-reflects-rename-at-stable-uri',resources+':309-345; apps/engine/src/api/operations/files.ts:211-228',
    'An HTTP filename edit refreshes the MCP picker label and title while retaining the original URI.',async row=>{
    const initial='resource-old-title.md',filename='Résumé 東京 & Zürich.md';
    const saved=await upload(initial,'# Synthetic rename control');
    const before=(await listed()).find(x=>x.name===initial);
    assert.ok(before?.uri?.startsWith('file://'),'MCP picker must advertise the original file');
    const uri=before.uri;
    await ok(file+'/'+saved.id,{...author,method:'PATCH',body:{filename}});
    const http=await ok(file+'/'+saved.id,peer),after=await entry(uri);
    row.actual={before,after,http:{id:http.id,filename:http.filename}};
    assert.equal(before?.name,initial);assert.equal(http.filename,filename);
    assert.equal(after?.uri,uri);assert.equal(after?.title,filename);assert.equal(after?.name,filename);
  });
  await goal('mcp-file-resource-reopens-replaced-bytes-at-stable-uri',resources+':491-542; apps/engine/src/api/operations/files.ts:287-301',
    'Replacing the content preserves the file resource URI and makes the new content readable in an existing MCP session.',async row=>{
    const old='# Initial notes for Trondheim', next='# Revised notes for 京都\n\nExcerpt changed.';
    const saved=await upload('stable-content.md',old),uri=fileUri(saved.id);
    const before=await read(uri);
    const replaced=await ok(file+'/'+saved.id+'/replace',{...author,method:'POST',body:payload(saved.filename,next)});
    const after=await read(uri),http=await download(saved.id);
    row.actual={before,after,http,replacedId:replaced.id};
    assert.equal(before.text,old);assert.equal(replaced.id,saved.id);assert.equal(after.uri,uri);
    assert.equal(after.text,http);assert.equal(http,next);assert.notEqual(after.text,before.text);
  });
  await goal('mcp-file-resource-picker-drops-deleted-uri-keeps-sibling',resources+':309-345; apps/engine/src/api/operations/files.ts:126-150',
    'After an HTTP deletion the MCP resource picker excludes the deleted file and still includes the separate surviving file.',async row=>{
    const removed=await upload('remove-qa-resource.md','# Remove the completed review');
    const keep=await upload('retain-qa-resource.md','# Preserve the independent evidence');
    const baseline=await listed();
    const victim=baseline.find(x=>x.name===removed.filename)?.uri,sibling=baseline.find(x=>x.name===keep.filename)?.uri;
    assert.ok(victim?.startsWith('file://'));assert.ok(sibling?.startsWith('file://'));assert.notEqual(victim,sibling);
    const before=new Set(baseline.map(x=>x.uri));
    const deletion=await http(file+'/'+removed.id,{...author,method:'DELETE'});
    const after=new Set((await listed()).map(x=>x.uri));
    const reopened=await http(file+'/'+removed.id,peer);
    const retained=await ok(file+'/'+keep.id,peer);
    row.actual={before:[before.has(victim),before.has(sibling)],after:[after.has(victim),after.has(sibling)],
      deleted:deletion.status,httpMissing:[reopened.status,reopened.result?.code],retained:retained.id};
    assert.deepEqual(row.actual.before,[true,true]);assert.equal(row.actual.deleted,204);
    assert.deepEqual(row.actual.httpMissing,[404,'not_found']);assert.equal(retained.id,keep.id);
    assert.deepEqual(row.actual.after,[false,true]);
  });
  await goal('mcp-knowledge-resource-renders-persisted-markdown-chunk',resources+':545-563; apps/engine/src/mcp/capabilities/knowledge-resource.ts:12-35',
    'The Markdown resource renders the persisted localized chunk content also returned by independent HTTP.',async row=>{
    const snippet='# Heures à Zürich\n\nReview for 東京 and São Paulo.';
    const saved=await ok('/v1/knowledge-sources/inline',{...author,method:'POST',body:{
      slug:'mcp-localized-handbook',name:'Localized resource',content:snippet,
    }},201);
    const uri='knowledge://'+saved.id, mcp=await read(uri);
    const chunks=await ok('/v1/knowledge-sources/'+saved.id+'/chunks',peer);
    const matched=chunks.items.map(x=>x.content).filter(x=>typeof x==='string'&&x.includes('São Paulo'));
    row.actual={mcp,matched};
    assert.equal(mcp.mimeType,'text/markdown');assert.equal(mcp.uri,uri);
    assert.ok(matched.length>0);assert.ok(matched.some(x=>x.includes('東京')));
    assert.ok(matched.every(x=>mcp.text.includes(x)));
  });
  await goal('mcp-connector-resource-reopens-exact-saved-connection-metadata',resources+':745-789',
    'A synthetic connector opens as JSON and shows its exact saved address, display name and driver.',async row=>{
    const source={slug:'synthetic-resource-metadata',name:'Katalog Zürich 東京',driver:'http',auth_type:'none',environment:'dev',
      base_url:'https://supplier.example.test/de/catalog'};
    const saved=await ok('/v1/connectors',{...author,method:'POST',body:source},201);
    const uri='connector://'+saved.id,mcp=await read(uri), http=await ok('/v1/connectors/'+saved.id,peer);
    const metadata=JSON.parse(mcp.text);
    row.actual={mime:mcp.mimeType,metadata,http:{id:http.id,slug:http.slug,name:http.display_name??http.name,driver:http.driver,
      environment:http.environment,auth_type:http.auth_type,base_url:http.base_url}};
    assert.equal(mcp.mimeType,'application/json');assert.equal(mcp.uri,uri);assert.deepEqual(metadata,row.actual.http);
    assert.equal(metadata.name,source.name);assert.equal(metadata.base_url,source.base_url);
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
