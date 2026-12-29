// QA-14508: bootstraps a server-mode Engine that serves a verified CLI bundle, runs the selected release
// distribution cases and writes attempt.json. The release operator runs the Engine's skill installer behind a
// recording loopback proxy that keeps its own Host, so the script's ENGINE_URL is the proxy and every installer
// request is claimed for the Engine-log check. The independent reader reads the Engine directly.
import {execFile} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {join,relative} from 'node:path';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>{server.closeAllConnections?.();server.close(()=>resolve());});
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
const release=JSON.parse(readFileSync(env.QA_RESULTS+'/release.json','utf8'));
const publicKey=env.QA_RELEASE_PUBLIC_KEY||'qa/release-public-key.pem';
const run=(command,args,environment={})=>new Promise(resolve=>{
 const child=execFile(command,args,{encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,env:{PATH:env.PATH,...environment}},(error,stdout,stderr)=>{
  resolve({exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr});
 });
 child.stdin.on('error',()=>{});
 child.stdin.end('');
});
// The independent reader: a direct anonymous GET on the Engine.
async function get(path,as='reader') {
 const res=await fetch(env.QA_BASE+path,{redirect:'manual',signal:AbortSignal.timeout(60000)});
 const bytes=new Uint8Array(await res.arrayBuffer());
 http.push({method:'GET',path,as,status:res.status});
 return {status:res.status,contentType:res.headers.get('content-type'),bytes};
}
// The installer's channel: forwards to the Engine with the proxy's own Host and records every request.
const proxy=createServer((incoming,outgoing)=>{
 const target=new URL(incoming.url,env.QA_BASE),origin=new URL(env.QA_BASE);
 const sent=forward({hostname:origin.hostname,port:origin.port,path:target.pathname+target.search,method:incoming.method,headers:incoming.headers},reply=>{
  http.push({method:incoming.method,path:target.pathname,status:reply.statusCode,surface:'skill installer'});
  outgoing.writeHead(reply.statusCode,reply.headers);reply.pipe(outgoing);
 });
 sent.on('error',()=>outgoing.writeHead(502).end());
 incoming.pipe(sent);
});
const installerUrl=await listen(proxy);
const tree=dir=>{
 const files={};
 const walk=folder=>{for(const name of readdirSync(folder)) {const path=join(folder,name);if(statSync(path).isDirectory()) walk(path);else files[relative(dir,path)]=new Uint8Array(readFileSync(path));}};
 if(existsSync(dir)) walk(dir);
 return files;
};
let started=null,setup=[];
try {
 const boot=await fetch(env.QA_BASE+'/v1/bootstrap/complete',{method:'POST',signal:AbortSignal.timeout(60000),headers:{'content-type':'application/json'},
  body:JSON.stringify({token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14508-operator@example.test',tenant_name:'Synthetic QA14508 release workspace',llm_provider:'mock',llm_api_key:'mock'})});
 collect(await boot.json().catch(()=>null));
 http.push({method:'POST',path:'/v1/bootstrap/complete',status:boot.status});
 if(!boot.ok) throw new Error('POST /v1/bootstrap/complete HTTP '+boot.status);
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  mkdirSync(folder,{recursive:true});
  const ports={
   get,
   install:async label=>{
    const scratch=join(folder,label),dir=join(scratch,'override'),home=join(scratch,'home'),tmp=join(scratch,'tmp'),script=join(scratch,'install-skill.sh');
    for(const path of [dir,home,tmp]) mkdirSync(path,{recursive:true});
    const res=await fetch(installerUrl+'/install/skill',{signal:AbortSignal.timeout(60000)});
    writeFileSync(script,new Uint8Array(await res.arrayBuffer()),{mode:0o700});
    const invocation=res.ok?await run('bash',[script],{HOME:home,TMPDIR:tmp,SUBKIT_SKILL_DIR:dir}):{exit:null,stderr:'not run'};
    return {scriptStatus:res.status,exit:invocation.exit,stderr:invocation.stderr,tree:tree(dir),
     defaults:['.claude/skills','.agents/skills'].filter(path=>existsSync(join(home,path)))};
   },
   download:async name=>{
    const file=join(folder,'release-'+name);
    // QA_SUBJECT lets the runner's curl shim serve a main subject's assets under the release URL.
    const fetched=await run('curl',['-fsSL','--retry','3','-o',file,'https://github.com/MikeBild/subkit/releases/download/'+release.tag+'/'+name],env.QA_SUBJECT?{QA_SUBJECT:env.QA_SUBJECT}:{});
    return {exit:fetched.exit,stderr:fetched.stderr,bytes:fetched.exit===0&&existsSync(file)?new Uint8Array(readFileSync(file)):null};
   },
   verify:async(manifest,signature)=>{
    const m=join(folder,'served-SHA256SUMS'),s=join(folder,'served-SHA256SUMS.sig');
    writeFileSync(m,manifest);writeFileSync(s,signature);
    const verification=await run('openssl',['pkeyutl','-verify','-pubin','-inkey',publicKey,'-rawin','-in',m,'-sigfile',s]);
    return {exit:verification.exit,stderr:verification.stderr+verification.stdout};
   },
  };
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:redact(String(error.message))};}
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
} finally {
 await close(proxy);
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{bootstrap_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions:[],attempts,verdict_before_log_check:status});
