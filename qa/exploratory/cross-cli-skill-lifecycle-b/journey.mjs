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
const route = '/v1/skills';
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
    email:label+'@example.test',display_name:label,role:'admin',invite:{},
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
  },body:{device_id:randomUUID(),device_label:'Synthetic skill controls',owner:{name:'Fixture owner'}}});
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
    const command=['skills',...args];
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
  const docs='apps/subkit/src/commands/skills.ts';
  const schema='apps/engine/src/skills/types.ts';
  const operations='apps/engine/src/api/operations/skills.ts';
  const author={key:first.key};
  const skill=(title,extra={})=>ok(route,{...author,method:'POST',body:{title,scope:'global',body:'Keep synthetic test records.',...extra}},201);
  const reopen=id=>ok(route+'/'+id,reader);
  const update=(id,patch)=>ok(route+'/'+id,{...reader,method:'PATCH',body:patch});
  const fixture=(name,value)=>{
    const path=join(env.QA_RUNTIME,name+'.json');
    writeFileSync(path,JSON.stringify(value));
    return path;
  };
  await goal('cross-cli-skill-create-from-json-keeps-workflow-scope-and-guidance',docs+':141-157; '+schema+':335-361',
    'Creating from a JSON file retains workflow scope and the exact localized guidance persisted by the Engine.',async row=>{
    const workflow=await ok('/v1/workflows',{...author,method:'POST',body:{slug:'cross-skill-context-flow',name:'Scoped workflow',
      trigger:{kind:'request'},steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}]}},201);
    const input={title:'Contrôle 東京',scope:'workflow',workflow_id:workflow.id,body:'Examiner les notes à Zürich.',examples:['Premier cas','Deuxième cas']};
    const created=await jsonCli(['create','--file',fixture('create-skill',input)]), http=await reopen(created.id);
    const pick=({title,scope,workflow_id,body,examples})=>({title,scope,workflow_id,body,examples});
    row.actual={cli:pick(created),http:pick(http)};
    assert.deepEqual(row.actual.cli,input);assert.deepEqual(row.actual.http,input);
  });
  await goal('cross-cli-skill-patch-title-flag-overrides-file-title-only',docs+':160-181',
    'An explicit CLI title overrides the file title, while the separate body from the patch file is still saved.',async row=>{
    const baseline=await skill('Original title');
    const title='Titre explicite 東京',body='A revised fixture body from the patch file.';
    const patch=fixture('explicit-title-patch',{title:'Title from the file',body});
    const cli=await jsonCli(['patch',baseline.id,'--file',patch,'--title',title]), http=await reopen(baseline.id);
    row.actual={cli:{title:cli.title,body:cli.body},http:{title:http.title,body:http.body},id:http.id};
    assert.deepEqual(row.actual.cli,{title,body});assert.deepEqual(row.actual.http,row.actual.cli);assert.equal(http.id,baseline.id);
  });
  await goal('cross-cli-skill-concurrent-cli-and-http-edits-preserve-disjoint-fields',docs+':160-181; '+schema+':363-389',
    'Independent partial skill edits through CLI and HTTP both persist on the same record.',async row=>{
    const before=await skill('Concurrent skill',{tags:['original-tag']});
    const newTitle='Révision partagée';
    const [cli,http]=await Promise.all([jsonCli(['patch',before.id,'--title',newTitle]),update(before.id,{tags:['revised-tag']})]);
    const saved=await reopen(before.id);
    row.actual={cliTitle:cli.title,httpTags:http.tags,final:{title:saved.title,tags:saved.tags,body:saved.body},id:saved.id};
    assert.equal(cli.title,newTitle);assert.deepEqual(http.tags,['revised-tag']);
    assert.deepEqual(row.actual.final,{title:newTitle,tags:['revised-tag'],body:before.body});assert.equal(saved.id,before.id);
  });
  await goal('cross-cli-skill-activate-draft-preserves-content-identity',docs+':185-198; '+operations+':411-428',
    'Activating a draft changes its lifecycle in place without rewriting its saved guidance.',async row=>{
    const before=await skill('Draft activation control',{status:'draft',examples:['A localized example — 東京']});
    const output=await cli(['activate',before.id]), after=await reopen(before.id);
    row.actual={exit:output.exit,stdout:output.stdout.toString().trim(),before:{id:before.id,status:before.status,body:before.body,examples:before.examples},
      after:{id:after.id,status:after.status,body:after.body,examples:after.examples}};
    assert.equal(output.exit,0);assert.equal(row.actual.stdout,'activated');assert.equal(before.status,'draft');
    assert.deepEqual(row.actual.after,{...row.actual.before,status:'active'});
  });
  await goal('cross-cli-skill-history-json-keeps-newest-first-audit-identities',docs+':215-234; '+operations+':451-471',
    'After three edits the JSON history presents the same audit identities in newest-first order as independent HTTP.',async row=>{
    const baseSkill=await skill('Version-one fixture');
    const v2=await update(baseSkill.id,{title:'Second revision'}), v3=await update(baseSkill.id,{title:'Third revision'}), v4=await update(baseSkill.id,{title:'Fourth revision'});
    const cli=await jsonCli(['history',baseSkill.id,'--json']), http=(await ok(route+'/'+baseSkill.id+'/history',reader)).items;
    const pick=rows=>rows.map(({audit_entry_id,version,title})=>({audit_entry_id,version,title}));
    row.actual={cli:pick(cli),http:pick(http),versions:[v2.version,v3.version,v4.version]};
    assert.deepEqual(row.actual.cli,row.actual.http);assert.ok(v3.version>v2.version);
    assert.ok(http.length>=3);assert.deepEqual(http.slice(0,3).map(x=>x.version),[v4.version,v3.version,v2.version]);
    assert.equal(new Set(http.map(x=>x.audit_entry_id)).size,http.length);
  });
  await goal('cross-cli-skill-list-json-respects-bounded-http-inventory',docs+':104-122',
    'CLI JSON with limit two returns the same two records as independent bounded HTTP and excludes the remaining inventory.',async row=>{
    const cli=await jsonCli(['list','--limit','2','--json']), http=await ok(route+'?limit=2',reader), wider=await ok(route+'?limit=20',reader);
    const ids=rows=>rows.map(x=>x.id);
    row.actual={cli:ids(cli),http:ids(http.items),wider:wider.items.length};
    assert.equal(cli.length,2);assert.ok(wider.items.length>2);assert.deepEqual(row.actual.cli,row.actual.http);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
