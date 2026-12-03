import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'signed CLI and independent Engine HTTP', http: [], cli: [], attempts: [] };
const route = '/v1/schedules';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic cross-surface schedules',owner:{name:'Fixture owner'}}});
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
    const command=['schedules',...args];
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
    const output=await cli([...args,'--json']);
    assert.equal(output.exit,0,output.stderr.toString());
    return JSON.parse(output.stdout.toString());
  }
  const docs='apps/subkit/src/commands/schedules.ts';
  const future='0 9 1 1 *';
  const workflow=slug=>ok('/v1/workflows',{method:'POST',key:first.key,body:{
    slug,name:slug,trigger:{kind:'request'},steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}],
  }},201);
  const list=id=>ok(route+'?'+new URLSearchParams({workflow_id:id}),reader);
  const read=async id=>(await list(id)).schedules[0];
  const proj=({id,workflow_id,cron,timezone,execution_mode,input,paused})=>({id,workflow_id,cron,timezone,execution_mode,input,paused});
  const created=(id,extra=[])=>jsonCli(['create','--workflow',id,'--cron',future,...extra]);
  const a=await workflow('scheduled-localized-fixture'),b=await workflow('scheduled-default-zone'),c=await workflow('scheduled-clear-input');
  await goal('cross-cli-schedule-create-paused-retains-unicode-input',docs+':66-111',
    'Creating a paused workflow through the CLI preserves the input, pause marker, timezone and identity in independent HTTP state.',async row=>{
    const input={label:'München 東京',quantities:[0,3]};
    const written=await created(a.id,['--paused','--timezone','Asia/Kathmandu','--input',JSON.stringify(input)]);
    const received=await read(a.id);
    row.actual={cli:proj(written),http:proj(received)};
    assert.deepEqual(row.actual.cli,row.actual.http);
    assert.equal(received.workflow_id,a.id);assert.equal(received.paused,true);assert.equal(received.timezone,'Asia/Kathmandu');
    assert.deepEqual(received.input,input);
  });
  await goal('cross-cli-schedule-default-zone-is-utc-despite-client-timezone',docs+':72-85,99-109',
    'Without a timezone argument the CLI schedule uses UTC, even when its process has a different local zone.',async row=>{
    const written=await created(b.id,['--paused']), persisted=await read(b.id);
    const explicit=await read(a.id);
    row.actual={cli:written.timezone,persisted:persisted.timezone,explicit:explicit.timezone,clientZone:'Pacific/Honolulu'};
    assert.equal(row.actual.cli,'UTC');assert.equal(row.actual.persisted,'UTC');assert.equal(row.actual.explicit,'Asia/Kathmandu');
  });
  await goal('cross-cli-schedule-explicit-environment-update-keeps-input-and-cadence',docs+':117-151',
    'An environment-only CLI update changes dev to prod and leaves the existing cron, timezone, input and pause state unchanged.',async row=>{
    const before=proj(await read(a.id));
    const changed=await jsonCli(['update',before.id,'--execution-mode','prod']);
    const persisted=proj(await read(a.id));
    row.actual={before,cli:proj(changed),http:persisted};
    assert.equal(before.execution_mode,'dev');
    assert.deepEqual(persisted,{...before,execution_mode:'prod'});assert.deepEqual(row.actual.cli,persisted);
  });
  await goal('cross-cli-schedule-empty-json-input-clears-stored-payload',docs+':117-151',
    'An explicit empty JSON object clears a previously populated schedule input rather than leaving the old payload in place.',async row=>{
    const saved=await created(c.id,['--paused','--input','{"label":"old","amount":5}']);
    const previous=proj(await read(c.id));
    const changed=await jsonCli(['update',saved.id,'--input','{}']);
    const after=proj(await read(c.id));
    row.actual={before:previous,after,cli:proj(changed)};
    assert.deepEqual(previous.input,{label:'old',amount:5});
    assert.deepEqual(after,{...previous,input:{}});assert.deepEqual(row.actual.cli,after);
  });
  await goal('cross-cli-schedule-text-filter-reports-singular-and-excludes-sibling',docs+':31-61',
    'The CLI workflow filter reports one schedule and excludes other scheduled workflows in the same workspace.',async row=>{
    const result=await cli(['list','--workflow',a.id]);
    const text=result.stdout.toString().replace(/\r/g,'');
    const selected=await list(a.id),all=await ok(route,reader);
    row.actual={exit:result.exit,one:text.includes('1 schedule total'),selected:text.includes(a.slug),
      excludesSibling:!text.includes(b.slug),httpSelected:selected.total,httpAll:all.total};
    assert.equal(result.exit,0);assert.equal(row.actual.one,true);
    assert.equal(row.actual.selected,true);assert.equal(row.actual.excludesSibling,true);
    assert.equal(selected.total,1);assert.ok(all.total>selected.total);
  });
  await goal('cross-cli-schedule-resume-clears-pause-without-replacing-identity',docs+':152-175',
    'The CLI resumes the existing paused schedule without replacing its identifier or changing its future schedule definition.',async row=>{
    const before=proj(await read(b.id)), sibling=proj(await read(c.id));
    const resumed=await jsonCli(['resume',before.id]);
    const after=proj(await read(b.id)), unchanged=proj(await read(c.id));
    row.actual={before,after,cli:proj(resumed),siblingUnchanged:JSON.stringify(unchanged)===JSON.stringify(sibling)};
    assert.equal(before.paused,true);assert.deepEqual(after,{...before,paused:false});
    assert.deepEqual(row.actual.cli,after);assert.deepEqual(unchanged,sibling);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
