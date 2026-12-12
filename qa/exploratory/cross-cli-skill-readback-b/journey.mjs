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
  const reservation=JSON.parse(readFileSync(env.QA_RESULTS+'/reservation.json','utf8'));
  const catalog=JSON.parse(readFileSync(new URL('../../journeys/catalog.json',import.meta.url),'utf8'));
  const cases=new Map(catalog.journeys.filter(item=>item.suite==='launcher-cross-cli-skill-readback-b').map(item=>[item.id,item]));
  const check=(tail,fn)=>{
    const id='cross-cli-skill-readback-'+tail;
    const item=cases.get(id);
    assert.ok(item,'Missing catalog case '+id);
    return goal(id,reservation.doc_proof?.[id] ?? item.source.path,reservation.goals?.[id] ?? item.expected,fn);
  };
  await check('get-preserves-localized-guidance',async row=>{
    const body='Eintrag prüfen · 東京',examples=['Erstes Beispiel','Deuxième exemple'];
    const created=await skill('Localized procedure',{body,examples});
    const [terminal,http]=await Promise.all([jsonCli(['get',created.id]),reopen(created.id)]);
    const view=({id,body,examples})=>({id,body,examples});
    row.actual={terminal:view(terminal),http:view(http)};
    assert.deepEqual(row.actual.terminal,{id:created.id,body,examples});
    assert.deepEqual(row.actual.terminal,row.actual.http);
  });
  await check('description-flag-overrides-file',async row=>{
    const created=await skill('Description edit control');
    const body='New synthetic content from patch file.',description='Résumé for Zürich';
    const terminal=await jsonCli(['patch',created.id,'--file',fixture('description-patch',{body,description:'File default'}),'--description',description]);
    const http=await reopen(created.id);
    row.actual={terminal:terminal.description,http:http.description,body:http.body};
    assert.deepEqual(row.actual,{terminal:description,http:description,body});
  });
  await check('category-flag-overrides-file',async row=>{
    const created=await skill('Category edit control',{category:'old-category'});
    const terminal=await jsonCli(['patch',created.id,'--file',fixture('category-patch',{category:'file-category',title:'File title'}),'--category','explicit-category']);
    const http=await reopen(created.id);
    row.actual={terminal:terminal.category,http:http.category,title:http.title};
    assert.deepEqual(row.actual,{terminal:'explicit-category',http:'explicit-category',title:'File title'});
  });
  await check('archive-retains-identity-and-body',async row=>{
    const created=await skill('Archival control',{body:'Synthetic archive guide.'});
    const before=await reopen(created.id);
    const terminal=await cli(['archive',created.id]);
    const after=await reopen(created.id);
    row.actual={exit:terminal.exit,before:before.status,after:after.status,id:after.id,body:after.body};
    assert.deepEqual(row.actual,{exit:0,before:'active',after:'archived',id:created.id,body:before.body});
  });
  await check('examples-replacement-keeps-order',async row=>{
    const created=await skill('Examples edit control',{examples:['Old example']});
    const examples=['Zürich first','東京 second'];
    const terminal=await jsonCli(['patch',created.id,'--file',fixture('examples-patch',{examples})]);
    const http=await reopen(created.id);
    row.actual={terminal:terminal.examples,http:http.examples,body:http.body};
    assert.deepEqual(row.actual,{terminal:examples,http:examples,body:created.body});
  });
  await check('restore-uses-audit-identity',async row=>{
    const created=await skill('Audit restore control',{body:'Version one contents.'});
    await update(created.id,{body:'Version two contents.'});
    await update(created.id,{body:'Version three contents.'});
    const history=await jsonCli(['history',created.id,'--json']);
    const pick=history.find(x=>x.version===2&&x.has_snapshot);
    assert.ok(pick);
    const terminal=await jsonCli(['restore',created.id,'--to',pick.audit_entry_id]);
    const http=await reopen(created.id);
    row.actual={audit:pick.audit_entry_id,terminal:terminal.body,http:http.body,id:http.id};
    assert.equal(row.actual.terminal,'Version two contents.');
    assert.equal(row.actual.http,row.actual.terminal);assert.equal(row.actual.id,created.id);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
