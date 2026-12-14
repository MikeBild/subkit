import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'signed CLI and independent Engine HTTP', http: [], cli: [], attempts: [] };
const route = '/v1/files';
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
  await allowWorkspaceEgress({base,prefix,cookie});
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
    const command=['files',...args];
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
  const write=(name,bytes)=>{writeFileSync(join(env.QA_RUNTIME,name),bytes);return name;};
  const raw=Buffer.from([0x00,0x1b,0xff,0x0d,0x0a,0x80,0x07]);
  const apiUpload=(filename,bytes,content_type='text/plain')=>ok(route+'/inline',{method:'POST',key:first.key,body:{
    filename,content_type,content_base64:Buffer.from(bytes).toString('base64'),
  }},201);
  const download=id=>api(route+'/'+id+'/content',{...reader,binary:true});
  const detail=id=>ok(route+'/'+id,reader);
  const contract='apps/subkit/src/commands/files.ts';
  const author={key:first.key};
  const list=p=>ok(route+'?'+new URLSearchParams(p),reader);
  const replace=(id,filename,text)=>ok(route+'/'+id+'/replace',{...author,method:'POST',body:{filename,content_type:'text/plain',content_base64:Buffer.from(text).toString('base64')}});
  const versions=id=>ok(route+'/'+id+'/versions',reader);
  await goal('cross-cli-file-cursor-reopens-http-page',contract+':150-193','A continuation returned by HTTP opens an identical next file page in the CLI',async row=>{
    for(const x of ['one','two','three'])await apiUpload(x+'.txt',x);
    const firstPage=await list({limit:'1'});
    assert.ok(firstPage.next_cursor);
    const second=await list({limit:'1',cursor:firstPage.next_cursor});
    const seen=await jsonCli(['list','--limit','1','--cursor',firstPage.next_cursor]);
    const ids=x=>x.items.map(y=>y.id);
    row.actual={first:ids(firstPage),http:ids(second),cli:ids(seen)};
    assert.equal(row.actual.http.length,1);
    assert.notDeepEqual(row.actual.first,row.actual.http);
    assert.deepEqual(row.actual.cli,row.actual.http);
  });
  await goal('cross-cli-file-patch-saves-metadata-without-replacing-content',contract+':582-601','A CLI patch saves category and description together without changing file bytes',async row=>{
    const bytes='Original contents from the Zentrale.';
    const f=await apiUpload('equipment-original.txt',bytes);
    const description='Inventaire Zürich · 倉庫';
    const category='dispatch-notes';
    await jsonCli(['patch',f.id,'--category',category,'--description',description]);
    const meta=await detail(f.id);
    const content=await download(f.id);
    row.actual={category:meta.category,description:meta.description,status:content.status,matchingBytes:content.result.equals(Buffer.from(bytes))};
    assert.deepEqual(row.actual,{category,description,status:200,matchingBytes:true});
  });
  await goal('cross-cli-file-versions-text-reports-current-http-version',contract+':398-424','CLI version history clearly marks the current revision written over HTTP',async row=>{
    const f=await apiUpload('old-warehouse.txt','Previous warehouse entry');
    await replace(f.id,'new-warehouse.txt','Current warehouse entry');
    const h=(await versions(f.id)).items;
    const out=await cli(['versions',f.id]);
    const lines=out.stdout.toString().trim().split('\n');
    const current=h.find(x=>x.current);
    row.actual={exit:out.exit,lines,current:current?.version,old:h.find(x=>!x.current)?.version};
    assert.equal(out.exit,0);
    assert.ok(lines.find(x=>x.startsWith('v'+current.version+' '))?.includes('current'));
    assert.ok(lines.find(x=>x.startsWith('v'+current.version+' '))?.includes(current.filename));
    assert.doesNotMatch(lines.find(x=>x.startsWith('v1 '))??'',/\bcurrent\b/);
    assert.equal(lines.length,2);
  });
  await goal('cross-cli-file-restore-publishes-historical-bytes-with-provenance',contract+':427-453','Restoring revision one with the CLI makes a fresh current version with the original bytes and restore provenance',async row=>{
    const bytes='Historical dispatch tally.';
    const f=await apiUpload('historical-tally.txt',bytes);
    await replace(f.id,'revised-tally.txt','Later dispatch tally.');
    const restored=await jsonCli(['restore',f.id,'1']);
    const history=(await versions(f.id)).items;
    const content=await download(f.id);
    const current=history.find(x=>x.current);
    row.actual={id:restored.id,version:current?.version,restoredFrom:current?.restored_from,versions:history.map(x=>x.version),matchingBytes:content.result.equals(Buffer.from(bytes))};
    assert.equal(restored.id,f.id);
    assert.equal(current.version,3);
    assert.equal(current.restored_from,1);
    assert.deepEqual(row.actual.versions,[3,2,1]);
    assert.equal(row.actual.matchingBytes,true);
  });
  await goal('cross-cli-file-upload-streams-above-inline-threshold',contract+':235-275','The CLI streams a file one byte above the inline threshold and HTTP returns the complete payload',async row=>{
    const bytes=Buffer.alloc(5*1024*1024+1,0x4d);
    bytes[bytes.length-1]=0x41;
    const start=report.http.length;
    const f=await jsonCli(['upload',write('warehouse-stream.bin',bytes)]);
    const observed=report.http.slice(start).filter(x=>x.surface==='CLI').map(x=>({method:x.method,path:x.path,status:x.status}));
    const saved=await download(f.id);
    row.actual={length:saved.result.length,expectedHash:sha(bytes),actualHash:sha(saved.result),observed};
    assert.equal(saved.status,200);
    assert.ok(saved.result.equals(bytes));
    assert.ok(observed.some(x=>x.method==='POST'&&x.path!==route+'/inline'&&x.status>=200&&x.status<300));
    assert.ok(!observed.some(x=>x.path===route+'/inline'));
  });
  await goal('cross-cli-file-linked-list-excludes-unrelated-files',contract+':150-185; apps/engine/src/api/operations/files.ts:178-200','The CLI linked-to filter includes the file for the selected source and excludes an unrelated file',async row=>{
    const source=await ok('/v1/knowledge-sources/inline',{...author,method:'POST',body:{name:'Handover reference',slug:'handover-reference',content:'# Dispatch control'}},201);
    const linked=await apiUpload('related.txt','Linked file body.');
    const omitted=await apiUpload('unrelated.txt','Unrelated file body.');
    const ref='knowledge_source:'+source.id;
    const previous=(await list({linked_to:ref})).items.map(x=>x.id);
    await ok(route+'/'+linked.id+'/links',{...author,method:'POST',body:{resource_type:'knowledge_source',resource_id:source.id,slug:'handover'}},201);
    const all=await list({limit:'100'});
    const independent=await list({linked_to:ref});
    const command=await cli(['list','--linked-to',ref,'--json']);
    const selected=JSON.parse(command.stdout.toString());
    row.actual={linked:linked.id,unrelated:omitted.id,control:all.items.some(x=>x.id===omitted.id),previous,http:independent.items.map(x=>x.id),cli:selected.items?.map(x=>x.id),cliExit:command.exit,cliError:command.exit ? selected.error : undefined};
    assert.equal(command.exit,0);
    assert.equal(row.actual.control,true);
    assert.ok(!previous.includes(linked.id)&&!previous.includes(omitted.id));
    assert.ok(!row.actual.http.includes(omitted.id));
    assert.deepEqual([...row.actual.http].sort(),[...previous,linked.id].sort());
    assert.deepEqual(row.actual.cli,row.actual.http);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
