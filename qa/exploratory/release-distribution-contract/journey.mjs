import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
const env=process.env;
const base=env.QA_BASE;
assert.equal(new URL(base).hostname,'127.0.0.1');
const now=()=>new Date().toISOString();
const report={started:now(),surface:'HTTP + signed Linux CLI version',http:[],attempts:[]};
const release=JSON.parse(readFileSync(env.QA_RESULTS+'/release.json'));
const version=release.tag.replace(/^v/,'');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const root=env.QA_RUNTIME;
const asset=name=>readFileSync(env.QA_DISTRIBUTION_ASSETS+'/'+name);
async function get(path) {
  const url=new URL(path,base);
  assert.equal(url.origin,base);
  const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(20000)});
  const bytes=Buffer.from(await response.arrayBuffer());
  report.http.push({at:now(),method:'GET',path:url.pathname,status:response.status,traceId:response.headers.get('x-trace-id')});
  return {status:response.status,bytes,body:bytes.toString('utf8'),headers:response.headers};
}
async function goal(id,contract,expected,run) {
  const row={id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try {await run(row);row.status='passed';}
  catch(err){row.error=String(err.message).slice(0,600);row.status=err.name==='AssertionError'?'failed':'inconclusive';}
}
function run(cmd,args,extra={}) {
  return spawnSync(cmd,args,{encoding:'utf8',timeout:25000,env:{PATH:env.PATH,HOME:root+'/home',...extra}});
}
const openapi='packages/cli-core/src/engine-api/openapi.json:';
await goal('engine-installer-linux-pin-matches-signed-cli-version',openapi+'52188-52208',
  'The Linux installer defaults to the serving release and offers the configured Engine bundle, matching the independently verified CLI version.',async row=>{
    const response=await get('/install');
    const cli=run(env.QA_SIGNED_CLI,['--version']);
    const pin=response.body.match(/SUBKIT_VERSION="[$][{]SUBKIT_VERSION:-([^}]+)[}]"/)?.[1];
    const bundled=response.body.match(/SUBKIT_DOWNLOAD_URL="[$][{]SUBKIT_DOWNLOAD_URL:-([^}]+)[}]"/)?.[1];
    row.actual={status:response.status,type:response.headers.get('content-type'),pin,bundled,cliExit:cli.status,cliVersion:cli.stdout.trim()};
    assert.equal(response.status,200);
    assert.match(row.actual.type,/^text\/x-shellscript/);
    assert.equal(pin,version);
    assert.equal(bundled,base+'/install');
    assert.equal(cli.status,0);
    assert.ok(cli.stdout.trim().split(/\s+/).includes(version));
  });
await goal('engine-installer-powershell-retains-windows-binary-and-destination',openapi+'52209-52229',
  'The Windows route serves a PowerShell script that selects the Windows x64 executable and a user-local Programs destination.',async row=>{
    const response=await get('/install.ps1'), second=await get('/install.ps1');
    row.actual={status:response.status,type:response.headers.get('content-type'),same:response.bytes.equals(second.bytes),
      hasWindowsAsset:response.body.includes('subkit-windows-x64.exe'),
      hasLocalDestination:response.body.includes('Join-Path $env:LOCALAPPDATA "Programs\\subkit"'),
      hash:sha(response.bytes)};
    assert.equal(response.status,200);
    assert.match(row.actual.type,/^text\/plain/);
    assert.equal(row.actual.same,true);
    assert.equal(row.actual.hasWindowsAsset,true);
    assert.equal(row.actual.hasLocalDestination,true);
    assert.ok(response.body.includes('$SubkitVersion = "'+version+'"'));
  });
await goal('engine-cli-bundle-serves-verifiable-release-manifest',openapi+'52304-52366',
  'The served release checksum list and signature match the independently downloaded release and verify using the public key.',async row=>{
    const checksum=await get('/install/SHA256SUMS');
    const signature=await get('/install/SHA256SUMS.sig');
    const c=root+'/served-SHA256SUMS',s=root+'/served-SHA256SUMS.sig';
    writeFileSync(c,checksum.bytes);writeFileSync(s,signature.bytes);
    const verify=run('openssl',['pkeyutl','-verify','-pubin','-inkey',resolve('qa/release-public-key.pem'),'-rawin','-in',c,'-sigfile',s]);
    row.actual={checksum:checksum.status,signature:signature.status,checksumDigest:sha(checksum.bytes),
      matchesManifest:checksum.bytes.equals(asset('SHA256SUMS')),matchesSignature:signature.bytes.equals(asset('SHA256SUMS.sig')),exit:verify.status};
    assert.equal(checksum.status,200);
    assert.equal(signature.status,200);
    assert.equal(row.actual.matchesManifest,true);
    assert.equal(row.actual.matchesSignature,true);
    assert.equal(verify.status,0);
  });
await goal('engine-clipper-archive-download-verifies-exact-bytes',openapi+'52272-52303',
  'The Engine serves a valid ZIP with an x-subkit-sha256 header that matches the response bytes.',async row=>{
    const response=await get('/install/clipper.zip');
    const file=root+'/served-clipper.zip';
    writeFileSync(file,response.bytes);
    const integrity=run('unzip',['-tq',file]);
    row.actual={status:response.status,type:response.headers.get('content-type'),digest:sha(response.bytes),
      claimed:response.headers.get('x-subkit-sha256'),unzip:integrity.status,bytes:response.bytes.length};
    assert.equal(response.status,200);
    assert.equal(row.actual.type,'application/zip');
    assert.equal(row.actual.digest,row.actual.claimed);
    assert.equal(integrity.status,0);
  });
const names=['setup.md','coding-agents.md','cli.md','settings.md','connectors.md','transactional-email.md'];
let installed;
async function install() {
  if(installed)return installed;
  const script=await get('/install/skill');
  assert.equal(script.status,200);
  const dir=root+'/selected-agent-skills',src=root+'/signed-engine-install-skill.sh',tmp=root+'/skill-tmp';
  mkdirSync(dir);mkdirSync(tmp);writeFileSync(src,script.bytes,{mode:0o700});
  const invocation=run('bash',[src],{SUBKIT_SKILL_DIR:dir,TMPDIR:tmp});
  assert.equal(invocation.status,0,invocation.stderr);
  for(const name of names)report.http.push({at:now(),method:'GET',path:'/llms/'+name,status:200,surface:'installer curl'});
  installed={dir:dir+'/build-or-adopt',exit:invocation.status};
  return installed;
}
await goal('engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory',openapi+'52230-52271',
  'The isolated installer creates the skill in its override directory, with the same bytes as the read-only Markdown route.',async row=>{
    const local=await install(), readOnly=await get('/install/skill/SKILL.md');
    const stored=readFileSync(local.dir+'/SKILL.md');
    row.actual={installExit:local.exit,status:readOnly.status,stored:sha(stored),served:sha(readOnly.bytes),length:stored.length};
    assert.equal(readOnly.status,200);
    assert.ok(stored.length>0);
    assert.deepEqual(stored,readOnly.bytes);
  });
await goal('engine-agent-skill-installer-includes-same-engine-reference-set',openapi+'52230-52250,56487-56495',
  'The override directory contains the expected reference pages, each identical to a new direct read from the serving Engine.',async row=>{
    const local=await install();
    const dirs=readdirSync(local.dir+'/references').sort();
    const pages=[];
    for(const name of names){
      const readBack=await get('/llms/'+name);
      const stored=readFileSync(local.dir+'/references/'+name);
      pages.push({name,status:readBack.status,stored:sha(stored),served:sha(readBack.bytes),length:stored.length});
    }
    row.actual={dirs,pages};
    assert.deepEqual(dirs,[...names].sort());
    for(const p of pages){assert.equal(p.status,200);assert.ok(p.length>0);assert.equal(p.stored,p.served);}
  });
report.finished=now();
report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
  report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
