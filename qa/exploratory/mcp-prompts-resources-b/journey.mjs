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
  }, body:{device_id:randomUUID(),device_label:'Synthetic prompt and resource catalog',owner:{name:'Fixture owner'}} });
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
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const prompts='apps/engine/src/mcp/capabilities/prompts.ts';
  const resourcesDoc='apps/engine/src/mcp/capabilities/resources.ts';
  const create=(title,extra={})=>ok('/v1/skills',{...author,method:'POST',body:{title,scope:'global',
    body:'Présenter les résultats pour Zürich et 東京.',examples:['Premier exemple : zéro','Deuxième exemple : deux'],...extra}},201);
  const active=await create('QA Inventory Prompt',{status:'active'});
  const retired=await create('QA Archived Prompt',{status:'archived'});
  const read=id=>ok('/v1/skills/'+id,peer);
  const promptName=id=>'skill_'+id;
  async function catalog(command,key){
    const items=[];
    let cursor;
    do {
      const out=await client.rpc(command,cursor?{cursor}:{});
      items.push(...out[key]);cursor=out.nextCursor;
      if(items.length>1000)throw new Error('Fixture catalog traversal exceeded 1000 items');
    } while(cursor);
    return items;
  }
  const prompt=id=>client.rpc('prompts/get',{name:promptName(id)});
  const listed=()=>catalog('resources/list','resources');
  const content=async uri=>(await client.rpc('resources/read',{uri})).contents[0];
  await goal('mcp-prompts-list-excludes-archived-skill-and-keeps-active-sibling',prompts+':110-127',
    'The MCP picker lists an active skill prompt and does not offer its archived sibling.',async row=>{
    const rows=await catalog('prompts/list','prompts'),shown=rows.find(p=>p.name===promptName(active.id));
    row.actual={shown,archivedShown:rows.some(p=>p.name===promptName(retired.id)),
      lifecycle:[(await read(active.id)).status,(await read(retired.id)).status]};
    assert.equal(shown?.title,active.title);assert.equal(row.actual.archivedShown,false);
    assert.deepEqual(row.actual.lifecycle,['active','archived']);
  });
  await goal('mcp-prompt-expands-localized-skill-body-and-ordered-example-turns',prompts+':148-178',
    'The listed prompt expands the saved localized body as a user turn followed by each stored example as an assistant turn.',async row=>{
    const chosen=await prompt(active.id), separate=await read(active.id);
    row.actual={title:chosen.description,messages:chosen.messages.map(x=>({role:x.role,type:x.content.type,text:x.content.text}))};
    assert.equal(row.actual.title,separate.title);
    assert.deepEqual(row.actual.messages,[{role:'user',type:'text',text:separate.body},
      ...separate.examples.map(text=>({role:'assistant',type:'text',text}))]);
    assert.match(row.actual.messages[0].text,/Zürich et 東京/);
  });
  await goal('mcp-prompt-stable-name-reopens-after-http-skill-title-edit',prompts+':110-135,166-178',
    'An HTTP title edit refreshes the prompt picker and the same stable name returns the new title without changing the messages.',async row=>{
    const before=await prompt(active.id);
    await ok('/v1/skills/'+active.id,{...author,method:'PATCH',body:{title:'QA Inventaire révisé'}});
    const after=await prompt(active.id), peerRead=await read(active.id);
    const listed=(await catalog('prompts/list','prompts')).find(p=>p.name===promptName(active.id));
    row.actual={before:before.description,reopened:after.description,name:listed?.name,listed:listed?.title,independent:peerRead.title,
      messagesPreserved:JSON.stringify(after.messages)===JSON.stringify(before.messages)};
    assert.notEqual(row.actual.before,row.actual.reopened);
    assert.equal(row.actual.reopened,'QA Inventaire révisé');assert.equal(row.actual.listed,row.actual.independent);
    assert.equal(row.actual.name,promptName(active.id));assert.equal(row.actual.messagesPreserved,true);
  });
  await goal('mcp-resource-read-binary-file-matches-independent-http-stream',resourcesDoc+':309-343,488-542',
    'The discovered binary resource returns base64 data with the exact HTTP download bytes and media type.',async row=>{
    const name='resource-byte-receipt.bin', bytes=Buffer.from([0,255,23,13,10,232,42]);
    const file=await ok('/v1/files/inline',{...author,method:'POST',body:{filename:name,content_type:'application/octet-stream',content_base64:bytes.toString('base64')}},201);
    const found=(await listed()).find(x=>x.name===name);
    assert.ok(found?.uri?.startsWith('file://'));
    const actual=await content(found.uri);
    const response=await fetch(base+'/v1/files/'+file.id+'/content',{headers:{authorization:'Bearer '+peer.key}});
    const independent=Buffer.from(await response.arrayBuffer());
    report.http.push({at:now(),path:'/v1/files/'+file.id+'/content',method:'GET',status:response.status,traceId:response.headers.get('x-trace-id')});
    row.actual={uri:actual.uri,mime:actual.mimeType,hasText:typeof actual.text==='string',size:found.size,
      same:Buffer.from(actual.blob??'','base64').equals(independent),independentExact:independent.equals(bytes)};
    assert.equal(response.status,200);assert.equal(row.actual.mime,'application/octet-stream');
    assert.equal(row.actual.size,bytes.length);assert.equal(row.actual.uri,found.uri);assert.equal(row.actual.hasText,false);
    assert.equal(row.actual.same,true);assert.equal(row.actual.independentExact,true);
  });
  await goal('mcp-workflow-resource-reopens-committed-steps-and-version',resourcesDoc+':283-306,594-647',
    'The published workflow resource reopens the committed definition and current version, matching a second HTTP reader.',async row=>{
    const workflow=await ok('/v1/workflows',{...author,method:'POST',body:{slug:'resource-fixture',name:'Catalog workflow receipt',
      trigger:{kind:'request'},steps:[{kind:'transform',id:'synthetic-output',language:'javascript',expression:'return 123;'}]}},201);
    const found=(await listed()).find(x=>x.uri==='workflow://'+workflow.id);
    assert.ok(found);
    const ctrl=await ok('/v1/workflows/'+workflow.id,peer);
    const actual=await content(found.uri);
    const parsed=JSON.parse(actual.text);
    row.actual={name:found.name,mime:actual.mimeType,version:parsed.current_version,definition:parsed.definition};
    assert.equal(actual.mimeType,'application/json');assert.equal(parsed.id,ctrl.id);assert.equal(parsed.current_version,ctrl.current_version);
    assert.deepEqual(parsed.definition,ctrl.definition);assert.equal(parsed.definition.steps[0].id,'synthetic-output');
  });
  await goal('mcp-knowledge-resource-index-displays-updated-category-and-description',resourcesDoc+':42-50,229-251',
    'Following an HTTP metadata edit, a previously connected MCP reader retains the knowledge URI and shows the updated description with its category.',async row=>{
    const ks=await ok('/v1/knowledge-sources/inline',{...author,method:'POST',body:{slug:'catalog-resource-synthetic',
      name:'Resource metadata control',description:'Initial synthetic description',category:'first-block',content:'# Synthetic resource\n\nOnly fixture text.'}},201);
    const uri='knowledge://'+ks.id;
    const previous=(await listed()).find(x=>x.uri===uri);
    await ok('/v1/knowledge-sources/'+ks.id,{...author,method:'PATCH',body:{description:'Résumé du catalogue',category:'second-block'}});
    const independent=await ok('/v1/knowledge-sources/'+ks.id,peer);
    const reopened=(await listed()).find(x=>x.uri===uri);
    row.actual={previous:previous?.description,reopened:reopened?.description,uri:reopened?.uri,http:independent.description,category:independent.category};
    assert.equal(row.actual.previous,'[first-block] Initial synthetic description');
    assert.equal(row.actual.reopened,'['+independent.category+'] '+independent.description);
    assert.equal(row.actual.uri,previous.uri);assert.equal(row.actual.category,'second-block');
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
