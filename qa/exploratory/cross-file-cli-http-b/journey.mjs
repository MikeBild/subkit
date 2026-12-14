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
  await goal('cross-file-cli-stdout-stream-preserves-binary-bytes',contract+':318-346',
    'Downloading to stdout emits only the original bytes, independently returned by the Engine HTTP download.',async row=>{
    const made=await apiUpload('byte-sample.bin',raw,'application/octet-stream');
    const result=await cli(['download',made.id,'--output','-']);
    const second=await download(made.id);
    row.actual={exit:result.exit,cliDigest:sha(result.stdout),httpDigest:sha(second.result),fixtureDigest:sha(raw),http:second.status};
    assert.equal(result.exit,0);assert.equal(second.status,200);
    assert.ok(result.stdout.equals(raw));assert.ok(second.result.equals(raw));
  });
  await goal('cross-file-cli-mime-override-reopens-on-http',contract+':264-300',
    'A CLI MIME override beats the neutral suffix and is visible to a separate HTTP reader together with the original file bytes.',async row=>{
    const bytes=Buffer.from('alpha,beta\n20,30\n');
    const uploaded=await jsonCli(['upload',write('measurement.data',bytes),'--content-type','text/csv']);
    const read=await detail(uploaded.id);
    const stream=await download(uploaded.id);
    row.actual={cli:uploaded.content_type,http:read.content_type,filename:read.filename,unchanged:stream.result.equals(bytes)};
    assert.deepEqual(row.actual,{cli:'text/csv',http:'text/csv',filename:'measurement.data',unchanged:true});
  });
  await goal('cross-file-cli-default-dedup-reuses-byte-identical-content',contract+':235-260,270-275',
    'With the default checksum deduplication, a local rename alone does not create another remote file.',async row=>{
    const payload='Synthetic checksum fixture, independent of its local filename.';
    const a=await jsonCli(['upload',write('checksum-a.txt',payload)]);
    const before=(await ok(route,reader)).items.length;
    const b=await jsonCli(['upload',write('checksum-b.txt',payload)]);
    const after=(await ok(route,reader)).items.length;
    const read=await detail(a.id);
    row.actual={same:a.id===b.id,before,after,filename:read.filename,digest:read.sha256};
    assert.equal(a.id,b.id);assert.equal(before,after);assert.equal(read.filename,'checksum-a.txt');
    assert.equal(read.sha256,sha(payload));
  });
  await goal('cross-file-cli-scanner-verdict-report-matches-http',contract+':538-575',
    'The scanner-verdict text report includes exactly the same verdict counts as HTTP and does not present the status section instead.',async row=>{
    const http=await ok(route+'/stats',reader);
    const result=await cli(['stats','--by','scanner_verdict']);
    const rendered=result.stdout.toString();
    const scan=rendered.split('by scanner verdict:\n')[1]?.split(/\n\s*\n/)[0];
    const pairs=Object.fromEntries((scan??'').trim().split('\n').filter(Boolean).map(line=>{
      const [k,v]=line.trim().split(/\s+/);return [k,Number(v)];
    }));
    row.actual={exit:result.exit,reported:pairs,independent:http.scan_verdicts,statusHeading:rendered.includes('by status:')};
    assert.equal(result.exit,0);assert.ok(scan);assert.equal(row.actual.statusHeading,false);
    assert.ok(Object.keys(http.scan_verdicts).length>0);assert.deepEqual(pairs,http.scan_verdicts);
  });
  await goal('cross-file-cli-json-get-preserves-localized-http-metadata',contract+':198-225',
    'The signed CLI JSON metadata reader exposes exact Unicode values saved over independent HTTP.',async row=>{
    const a=await apiUpload('draft-metadata.txt','Synthetic localized metadata');
    const target={filename:'Rapport Zürich 東京.txt',description:'Sélection — aperçu à 12 h',category:'rapport-local'};
    await ok(route+'/'+a.id,{...reader,method:'PATCH',body:target});
    const read=await detail(a.id),shown=await jsonCli(['get',a.id]);
    const project=({filename,description,category})=>({filename,description,category});
    row.actual={http:project(read),cli:project(shown)};
    assert.deepEqual(row.actual.http,target);assert.deepEqual(row.actual.cli,target);
  });
  await goal('cross-file-cli-missing-download-keeps-stdout-clean-and-recovers',
    contract+':318-340; apps/engine/src/http/routes/files.ts',
    'A missing file produces a not-found refusal and no stdout bytes, without affecting a subsequent valid binary download.',async row=>{
    const valid=await apiUpload('readback.bin',Buffer.from([0xff,0x0a,0x09,0x41]),'application/octet-stream');
    const absent='fid_'+randomUUID();
    const unknown=await api(route+'/'+absent+'/content',reader);
    const refused=await cli(['download',absent,'--output','-']);
    const response=await download(valid.id);
    const recovered=await cli(['download',valid.id,'--output','-']);
    row.actual={status:unknown.status,code:unknown.result?.code,exit:refused.exit,stdoutBytes:refused.stdout.length,positiveHttp:response.status,positiveCli:recovered.exit,sha:sha(recovered.stdout)};
    assert.equal(unknown.status,404);assert.equal(unknown.result?.code,'not_found');
    assert.notEqual(refused.exit,null);assert.notEqual(refused.exit,0);assert.equal(refused.stdout.length,0);
    assert.equal(response.status,200);assert.equal(recovered.exit,0);assert.ok(recovered.stdout.equals(response.result));
  });
} catch(error) { report.setup_error=String(error.message).slice(0,600); }
finally{
  if(proxy)await new Promise(resolve=>proxy.close(resolve));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
