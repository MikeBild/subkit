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
const route = '/v1/notifications';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic notification configuration',owner:{name:'Fixture owner'}}});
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
    const command=['notifications',...args];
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
  const docs='apps/subkit/src/commands/notifications.ts';
  const channelApi='apps/engine/src/api/operations/notification-channels.ts';
  const ruleApi='apps/engine/src/api/operations/notification-rules.ts';
  const workspace='subkit-qa-synthetic';
  const channels=async()=> (await ok(route+'/channels',reader)).items;
  const rules=async()=> (await ok(route+'/rules',reader)).items;
  const channel=(label,args=[])=>jsonCli(['channels','create','--platform','slack','--workspace-id',workspace,'--channel-id',label,...args]);
  const rule=(event,destination,args=[])=>jsonCli(['rules','create','--event',event,'--workspace-id',workspace,'--channel-id',destination.channel_id,...args]);
  const find=(rows,written)=>rows.find(x=>x.id===written.id);
  const changed=(x)=>Object.fromEntries(Object.entries(x).filter(([k])=>k!=='updated_at'));
  await goal('cross-notification-cli-channel-omissions-use-engine-defaults',docs+':121-155',
    'A CLI channel created without severity or rate reopens with info and a rate of 60.',async row=>{
    const cli=await channel('defaults'), http=find(await channels(),cli);
    row.actual={cli,http};
    assert.deepEqual(http,cli);assert.equal(http.default_severity,'info');assert.equal(http.rate_limit_per_minute,60);
  });
  await goal('cross-notification-cli-channel-keeps-minimum-positive-rate',docs+':135-149',
    'The CLI accepts the minimum positive channel rate of one and HTTP persists it.',async row=>{
    const cli=await channel('minimum',['--rate-limit','1']), http=find(await channels(),cli);
    row.actual={cli,http};
    assert.deepEqual(http,cli);assert.equal(http.rate_limit_per_minute,1);
  });
  await goal('cross-notification-cli-channel-patch-preserves-siblings',channelApi+':41-47',
    'Changing only the channel severity retains all other channel properties and does not affect a second channel.',async row=>{
    const before=await channel('patch-target',['--rate-limit','9']),sibling=await channel('patch-sibling',['--severity','warn']);
    const cli=await jsonCli(['channels','update',before.id,'--config','{"default_severity":"critical"}']);
    const read=await channels(), http=find(read,before);
    row.actual={before,cli,http,siblingBefore:sibling,siblingAfter:find(read,sibling)};
    assert.deepEqual(http,cli);assert.deepEqual(changed(http),{...changed(before),default_severity:'critical'});assert.deepEqual(find(read,sibling),sibling);
  });
  await goal('cross-notification-cli-rule-default-name-keeps-event-list',docs+':247-273',
    'A comma-separated event pattern is stored unchanged and is also the default rule name.',async row=>{
    const dest=await channel('event-list'), pattern='execution.completed,execution.failed';
    const cli=await rule(pattern,dest), http=find(await rules(),cli);
    row.actual={cli,http};
    assert.deepEqual(http,cli);assert.equal(http.name,pattern);assert.equal(http.event_pattern,pattern);
  });
  await goal('cross-notification-cli-rule-name-edit-keeps-routing',ruleApi+':42-54',
    'An exact Unicode rule name survives a separate HTTP read without changing the routing fields.',async row=>{
    const dest=await channel('name-update'),before=await rule('execution.failed',dest,['--severity','error']);
    const name='Équipe 東京 – révision',cli=await jsonCli(['rules','update',before.id,'--body',JSON.stringify({name})]);
    const http=find(await rules(),before);
    row.actual={before,cli,http};
    assert.deepEqual(http,cli);assert.deepEqual(changed(http),{...changed(before),name});
  });
  await goal('cross-notification-cli-rule-deletion-keeps-sibling-for-same-destination',docs+':297-307',
    'Deleting one rule removes its ID but preserves another rule and the shared destination.',async row=>{
    const dest=await channel('shared-dest'), victim=await rule('execution.completed',dest), sibling=await rule('execution.failed',dest);
    const initial=await rules(), deleted=await cli(['rules','delete',victim.id]), remaining=await rules();
    row.actual={victimInitiallyPresent:!!find(initial,victim),targetRemoved:!find(remaining,victim),exit:deleted.exit,sibling:find(remaining,sibling),destination:find(await channels(),dest)};
    assert.deepEqual(find(initial,victim),victim);assert.equal(deleted.exit,0);assert.equal(row.actual.targetRemoved,true);
    assert.deepEqual(row.actual.sibling,sibling);assert.deepEqual(row.actual.destination,dest);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
