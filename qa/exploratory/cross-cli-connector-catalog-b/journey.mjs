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
const route = '/v1/connectors';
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
  },body:{device_id:randomUUID(),device_label:'Synthetic cross-surface files',owner:{name:'Fixture owner'}}});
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
    const command=['connectors',...args];
    const options={cwd:env.QA_RUNTIME,encoding:'buffer',timeout:22000,env:{
      PATH:env.PATH,HOME:join(env.QA_RUNTIME,'home'),SUBKIT_ENGINE_URL:cliUrl,SUBKIT_API_KEY:first.key,NO_COLOR:'1',NO_UPDATE_CHECK:'1',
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
  const doc='apps/subkit/src/commands/connectors.ts';
  const author={key:first.key};
  const seed=(slug,name,category,driver='http',extra={})=>ok(route,{...author,method:'POST',body:{slug,name,category,driver,
    auth_type:'none',environment:'dev',base_url:'http://127.0.0.1:1/'+slug,...extra}},201);
  const list=q=>ok(route+'?'+new URLSearchParams(q),reader);
  const detail=id=>ok(route+'/'+id,reader);
  const plain=async args=>{const result=await cli(args);assert.equal(result.exit,0,result.stderr.toString());return result.stdout.toString();};
  const json=async args=>JSON.parse(await plain(args));
  const a=await seed('dispatch-stock-a','Aster Dispatch','dispatch-team','http',{description:'Dépôt Zürich · 倉庫'});
  const b=await seed('dispatch-stock-b','Birch Dispatch','dispatch-team','graphql');
  const c=await seed('dispatch-stock-c','Cedar Dispatch','field-team');
  await goal('cross-cli-connector-list-category-and-driver-intersection',doc+':60-107','The CLI selects the connector matching both category and driver and excludes each single-filter control',async row=>{
    const cli=await jsonCli(['list','--category','dispatch-team','--driver','http']);
    const [http,byCategory,byDriver]=await Promise.all([list({category:'dispatch-team',driver:'http'}),list({category:'dispatch-team'}),list({driver:'http'})]);
    row.actual={cli:cli.map(x=>x.id),http:http.items.map(x=>x.id),category:byCategory.items.map(x=>x.id),driver:byDriver.items.map(x=>x.id)};
    assert.ok(row.actual.category.includes(b.id)&&row.actual.driver.includes(c.id));
    assert.deepEqual(row.actual.cli,[a.id]);
    assert.deepEqual(row.actual.http,row.actual.cli);
  });
  await goal('cross-cli-connector-list-flat-keeps-membership',doc+':60-104; packages/cli-core/src/format.ts:51-76','Flat and grouped terminal lists contain the same connectors, but only the grouped view renders category headings',async row=>{
    const grouped=await plain(['list']);
    const flat=await plain(['list','--flat']);
    const current=(await list({})).items;
    const hasHeading=str=>/^dispatch-team\s+\(2\)$/m.test(str);
    row.actual={groupedHeading:hasHeading(grouped),flatHeading:hasHeading(flat),groupedIds:current.filter(x=>grouped.includes(x.id)).map(x=>x.id),flatIds:current.filter(x=>flat.includes(x.id)).map(x=>x.id),expected:current.map(x=>x.id)};
    assert.equal(row.actual.groupedHeading,true);
    assert.equal(row.actual.flatHeading,false);
    assert.deepEqual(row.actual.groupedIds,row.actual.expected);
    assert.deepEqual(row.actual.flatIds,row.actual.expected);
  });
  await goal('cross-cli-connector-list-limit-discloses-exact-http-total',doc+':77-105','A limited terminal list discloses the independently measured number of connectors and how to see all',async row=>{
    const observed=await plain(['list','--limit','1','--flat']);
    const http=await list({limit:'1'});
    row.actual={observed,httpTotal:http.total,returned:http.items.length,displayed:http.items[0]?.id};
    assert.equal(http.total,3);
    assert.equal(http.items.length,1);
    assert.ok(observed.includes(http.items[0].id));
    assert.match(observed,/showing 1 of 3 connectors.*raise --limit/s);
  });
  await goal('cross-cli-connector-inspect-alias-reopens-id-and-description',doc+':110-126,481-499','Get and its inspect alias reopen the same stable connector ID and localized description',async row=>{
    const canonical=await detail(a.id);
    const get=await json(['get',a.id]);
    const inspect=await json(['inspect',a.id]);
    row.actual={http:canonical.description,get:get.description,inspect:inspect.description,ids:[canonical.id,get.id,inspect.id]};
    assert.deepEqual(row.actual.ids,[a.id,a.id,a.id]);
    assert.deepEqual([row.actual.http,row.actual.get,row.actual.inspect],Array(3).fill('Dépôt Zürich · 倉庫'));
  });
  await goal('cross-cli-connector-disable-enable-keeps-configuration',doc+':502-539','Disabling and re-enabling from the CLI changes the switch but does not replace the saved connector configuration',async row=>{
    const before=await detail(a.id);
    const switched=await json(['disable',a.id]);
    const off=await detail(a.id);
    const resumed=await json(['enable',a.id]);
    const on=await detail(a.id);
    const pick=x=>({id:x.id,slug:x.slug,driver:x.driver,description:x.description,category:x.category,baseUrl:x.base_url});
    row.actual={states:[switched.enabled,off.enabled,resumed.enabled,on.enabled],stored:pick(on),before:pick(before),disabled:pick(off)};
    assert.deepEqual(row.actual.states,[false,false,true,true]);
    assert.deepEqual(row.actual.disabled,row.actual.before);
    assert.deepEqual(row.actual.stored,row.actual.before);
  });
  await goal('cross-cli-connector-delete-preserves-similarly-named-sibling',doc+':619-641','Explicit CLI deletion removes only the identified connector and its sibling reopens unchanged',async row=>{
    const left=await seed('dispatch-delete-ramps','Ramp Dispatch North','depot-layout');
    const right=await seed('dispatch-delete-ramp','Ramp Dispatch South','depot-layout');
    const before=await detail(right.id);
    const command=await plain(['delete',left.id,'--yes']);
    const gone=await api(route+'/'+left.id,reader);
    const saved=await detail(right.id);
    row.actual={command,status:gone.status,code:gone.result?.code,sibling:saved.id,unchanged:saved.description===before.description&&saved.slug===before.slug};
    assert.match(command,/deleted/);
    assert.equal(gone.status,404);
    assert.equal(gone.result?.code,'not_found');
    assert.equal(row.actual.sibling,right.id);
    assert.equal(row.actual.unchanged,true);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
