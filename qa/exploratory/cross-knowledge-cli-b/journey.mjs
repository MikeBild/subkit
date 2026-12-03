import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'signed CLI and independent Engine HTTP', http: [], cli: [], attempts: [] };
const route = '/v1/knowledge-sources';
let proxy;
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
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic knowledge bundles',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const run=promisify(execFile);
  proxy=createServer((incoming,outgoing)=>{
    const target=new URL(incoming.url,base);
    if(target.origin!==base||(!target.pathname.startsWith(route)&&target.pathname!=='/health')) {
      outgoing.writeHead(404).end();return;
    }
    const traceId=randomBytes(16).toString('hex');
    const origin=new URL(base);
    const sent=request({protocol:origin.protocol,hostname:origin.hostname,port:origin.port,path:target.pathname+target.search,method:incoming.method,headers:{...incoming.headers,host:origin.host,'x-trace-id':traceId}},reply=>{
      report.http.push({at:now(),path:target.pathname,method:incoming.method,status:reply.statusCode,traceId:reply.headers['x-trace-id']??traceId,surface:'CLI'});
      outgoing.writeHead(reply.statusCode,reply.headers);reply.pipe(outgoing);
    });
    sent.on('error',()=>outgoing.writeHead(502).end());
    incoming.pipe(sent);
  });
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  const cliUrl='http://127.0.0.1:'+proxy.address().port;
  async function cli(args){
    const command=['knowledge-sources',...args];
    const options={cwd:env.QA_RUNTIME,encoding:'buffer',timeout:22000,env:{
      PATH:env.PATH,HOME:join(env.QA_RUNTIME,'home'),SUBKIT_ENGINE_URL:cliUrl,SUBKIT_API_KEY:first.key,NO_COLOR:'1',NO_UPDATE_CHECK:'1',TZ:'Pacific/Honolulu',
    }};
    let outcome;
    try {outcome={...await run(env.QA_CLI,command,options),exit:0};}
    catch(e){outcome={stdout:e.stdout??Buffer.alloc(0),stderr:e.stderr??Buffer.alloc(0),exit:Number.isInteger(e.code)?e.code:null};}
    report.cli.push({at:now(),args:command,exit:outcome.exit,stdoutBytes:outcome.stdout.length,stdoutDigest:sha(outcome.stdout),stderr:outcome.stderr.toString().slice(0,320)});
    return outcome;
  }
  async function jsonCli(args){
    const output=await cli(args);
    assert.equal(output.exit,0,output.stderr.toString());
    return JSON.parse(output.stdout.toString());
  }
  const docs='apps/subkit/src/commands/knowledge-sources.ts';
  const owner={key:first.key};
  const create=(slug,extra={})=>ok(route+'/inline',{...owner,method:'POST',body:{slug,name:slug,content:'# Fixture '+slug,...extra}},201);
  const lookup=id=>ok(route+'/'+id,reader);
  const chunks=id=>ok(route+'/'+id+'/chunks',reader);
  function bundle(name,entries){
    const path=join(env.QA_RUNTIME,name);
    mkdirSync(path);
    for(const [filename,bytes] of Object.entries(entries))writeFileSync(join(path,filename),bytes);
    return path;
  }
  async function importJson(path,slug,args=[]){
    return (await jsonCli(['import',path,'--slug',slug,'--json',...args])).knowledge_source;
  }
  await goal('cross-cli-knowledge-import-uses-localized-root-heading',docs+':237-270; apps/subkit/src/lib/bundle-import.ts:50-68',
    'With no name override, the root Markdown heading becomes the exact localized source name.',async row=>{
    const name='Référentiel Zürich 東京';
    const folder=bundle('heading-directory-name',{'index.md':'---\ntags: [fixture]\n---\n\x60\x60\x60text\n# Not the title\n\x60\x60\x60\n# '+name+'\n\nSynthetic shipping notes.'});
    const made=await importJson(folder,'localized-root-title');
    const saved=await lookup(made.id);
    row.actual={cli:made.name,http:saved.name,slug:saved.slug};
    assert.equal(made.name,name);assert.equal(saved.name,name);assert.equal(saved.slug,'localized-root-title');
  });
  await goal('cross-cli-knowledge-import-merges-frontmatter-and-command-tags',docs+':237-270',
    'The command tags and the source frontmatter tags are both present in the persisted source, with a shared tag represented once.',async row=>{
    const folder=bundle('merged-tags',{'inventory.md':'---\ntags: [frontmatter, common]\n---\n# Tag fixture\n\nSource markers.'});
    const made=await importJson(folder,'merged-knowledge-tags',['--tags','extra, common']);
    const saved=await lookup(made.id);
    row.actual={cli:[...made.tags].sort(),http:[...saved.tags].sort()};
    assert.deepEqual(row.actual.cli,['common','extra','frontmatter']);assert.deepEqual(row.actual.http,row.actual.cli);
  });
  await goal('cross-cli-knowledge-import-skips-sidecar-files',docs+':237-242,275-283; apps/subkit/src/lib/bundle-import.ts:29-43',
    'A colocated non-Markdown sidecar is not ingested and the CLI reports its omission.',async row=>{
    const folder=bundle('sidecar-bundle',{'inventory.md':'# Inventory\n\nInclude this Markdown fixture.','sidecar.txt':'Exclude this sidecar marker.'});
    const printed=await cli(['import',folder,'--slug','ignore-sidecar']);
    const found=(await ok(route,reader)).items.find(x=>x.slug==='ignore-sidecar');
    const data=found?await chunks(found.id):null;
    row.actual={exit:printed.exit,stdout:printed.stdout.toString(),paths:data?.items.map(x=>x.path),content:data?.items.map(x=>x.content)};
    assert.equal(printed.exit,0);assert.match(row.actual.stdout,/1 non-markdown files left out/);
    assert.deepEqual(row.actual.paths,['/inventory.md']);assert.ok(row.actual.content[0].includes('Include this Markdown'));
    assert.ok(!row.actual.content.some(x=>x.includes('Exclude this sidecar')));
  });
  await goal('cross-cli-knowledge-import-keeps-workflow-binding',docs+':244-270',
    'Importing under a selected workflow saves the correct workflow ID rather than exposing the bundle as global.',async row=>{
    const flow=await ok('/v1/workflows',{...owner,method:'POST',body:{slug:'bundle-linked-workflow',name:'Linked workflow',
      trigger:{kind:'request'},steps:[{kind:'transform',id:'result',language:'javascript',expression:'return 1;'}]}},201);
    const folder=bundle('linked-bundle',{'index.md':'# Workflow notes\n\nSynthetic binding control.'});
    const made=await importJson(folder,'linked-knowledge-bundle',['--scope','workflow','--workflow-id',flow.id]);
    const saved=await lookup(made.id);
    row.actual={cliScope:made.scope,cliWorkflow:made.workflow_id,httpScope:saved.scope,httpWorkflow:saved.workflow_id};
    assert.deepEqual(row.actual,{cliScope:'workflow',cliWorkflow:flow.id,httpScope:'workflow',httpWorkflow:flow.id});
  });
  await goal('cross-cli-knowledge-review-deadline-roundtrips-offset-and-clears',docs+':291-328; apps/subkit/src/lib/review-due.ts:5-13',
    'The selected offset deadline is saved as its UTC instant, then none clears only the deadline on the same source.',async row=>{
    const seed=await create('review-deadline-control',{description:'Keep this description.'});
    const deadline='2027-02-18T08:45:01+05:45', expected='2027-02-18T03:00:01.000Z';
    const changed=await jsonCli(['patch',seed.id,'--review-due',deadline]), reopened=await lookup(seed.id);
    const cleared=await jsonCli(['patch',seed.id,'--review-due','none']), after=await lookup(seed.id);
    row.actual={changed:changed.review_due_at,persisted:reopened.review_due_at,cleared:cleared.review_due_at,after:after.review_due_at,
      id:after.id,description:after.description};
    assert.deepEqual(row.actual,{changed:expected,persisted:expected,cleared:null,after:null,id:seed.id,description:'Keep this description.'});
  });
  await goal('cross-cli-knowledge-list-limit-matches-http-inventory',docs+':51-65',
    'A CLI list with limit two emits only the same two sources returned by a separate bounded HTTP call.',async row=>{
    const cli=await jsonCli(['list','--limit','2','--json']), http=await ok(route+'?limit=2',reader);
    const all=await ok(route+'?limit=20',reader);
    const ids=x=>x.map(s=>s.id);
    row.actual={cli:ids(cli),http:ids(http.items),independentTotal:all.items.length};
    assert.equal(cli.length,2);assert.ok(all.items.length>cli.length);assert.deepEqual(row.actual.cli,row.actual.http);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
