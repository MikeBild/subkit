// QA-14481: bootstraps a server-mode Engine (and, for the package journey, a second isolated one as the target
// workspace), lets each owner act through the signed CLI behind a recording loopback proxy, so every CLI request
// is claimed for the Engine-log check, invites a separate administrator per workspace as the independent HTTP
// reader, runs the selected cases and writes attempt.json (and target/attempt.json for the second Engine).
import {createHash} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {dirname,join} from 'node:path';
import {allowWorkspaceEgressWithKey} from '../../lib/workspace-egress.mjs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const secrets=[],attempts=[],cli=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>{mkdirSync(dirname(env.QA_RESULTS+'/'+name),{recursive:true});writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');};
const digest=content=>createHash('sha256').update(content).digest('hex');
// Every plaintext credential the Engine hands out is withheld from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
const packageCase=ids[1];
// One workspace per Engine: its base URL, its own request log (checked against that Engine's log) and its proxy.
const workspaces={source:{base:env.QA_BASE,bootstrap:env.QA_BOOTSTRAP_KEY,http:[]}};
if(selected.includes(packageCase)&&env.QA_TARGET_BASE) workspaces.target={base:env.QA_TARGET_BASE,bootstrap:env.QA_TARGET_BOOTSTRAP_KEY,http:[]};
async function call(on,path,{key,as,method='GET',body,binary}={}) {
 const workspace=workspaces[on];
 if(!workspace) throw new Error('the '+on+' workspace is not running');
 const res=await fetch(workspace.base+path,{method,signal:AbortSignal.timeout(60000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=binary?Buffer.from(await res.arrayBuffer()):await res.json().catch(()=>null);
 workspace.http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 if(!binary) collect(result);
 return {res,result};
}
async function api(on,path,options={}) {
 const {res,result}=await call(on,path,options);
 if(!res.ok) throw new Error(on+' '+(options.method??'GET')+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 return result;
}
// The CLI talks to this proxy; it forwards to the workspace's Engine and claims each request under surface CLI.
let calls=null;
function proxy(workspace) {
 const server=createServer((incoming,outgoing)=>{
  const target=new URL(incoming.url,workspace.base),origin=new URL(workspace.base);
  const sent=forward({hostname:origin.hostname,port:origin.port,path:target.pathname+target.search,method:incoming.method,headers:{...incoming.headers,host:origin.host}},reply=>{
   const row={method:incoming.method,path:target.pathname,status:reply.statusCode,surface:'CLI'};
   workspace.http.push(row);calls?.push(row);
   outgoing.writeHead(reply.statusCode,reply.headers);reply.pipe(outgoing);
  });
  sent.on('error',()=>outgoing.writeHead(502).end());
  incoming.pipe(sent);
 });
 return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>{workspace.server=server;workspace.cliUrl='http://127.0.0.1:'+server.address().port;resolve();}));
}
for(const workspace of Object.values(workspaces)) await proxy(workspace);
// Bootstrap, the operator's own key and a separately invited administrator as the independent reader.
async function provision(on) {
 const workspace=workspaces[on];
 const boot=await api(on,'/v1/bootstrap/complete',{method:'POST',body:{token:workspace.bootstrap,admin_email:`qa14481-${on}-owner@example.test`,tenant_name:`Synthetic QA14481 ${on} workspace`,llm_provider:'mock',llm_api_key:'mock'}});
 const issue=async(owner,name)=>(await api(on,'/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:owner,name,expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 const owner=await issue(boot.user_id,'Synthetic CLI operator');
 const reader=await api(on,'/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:`qa14481-${on}-reader@example.test`,display_name:'Synthetic independent reader',role:'admin',invite:{}}});
 await api(on,'/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
 workspace.keys={owner,reader:await issue(reader.id,'Synthetic independent reader')};
 workspace.principals={owner:boot.user_id,reader:reader.id};
 // Since #1436 API-key file downloads follow the workspace Egress rule (default Ask = HTTP 409).
 await allowWorkspaceEgressWithKey(workspace.base,workspace.keys.reader);
}
const quote=arg=>"'"+String(arg).replaceAll("'","'\\''")+"'";
let started=null;
const setup={};
try {
 for(const on of Object.keys(workspaces)) await provision(on);
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 for(const [on,workspace] of Object.entries(workspaces)) setup[on]=workspace.http.splice(0);
 started=new Date().toISOString();
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  if(id===packageCase&&!workspaces.target) {
   attempts.push({id,status:'blocked',expected:expected[index],reason:env.QA_TARGET_UNAVAILABLE??'The target workspace of the package journey did not start (QA_TARGET_BASE is unset).'});
   continue;
  }
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[];
  const credential=(options)=>{
   const on=options.on??'source',key=workspaces[on]?.keys?.[options.as];
   if(!key) throw new Error('unknown HTTP principal '+options.as+' in the '+on+' workspace');
   return [on,{...options,key,as:(on==='source'?'':on+' ')+options.as}];
  };
  const cliEnv=on=>({PATH:env.PATH,HOME:join(env.QA_RUNTIME,'home-'+on),SUBKIT_ENGINE_URL:workspaces[on].cliUrl,SUBKIT_API_KEY:workspaces[on].keys.owner,NO_COLOR:'1',NO_UPDATE_CHECK:'1'});
  const shown=args=>args.map(arg=>arg.startsWith(folder)?arg.slice(folder.length+1):arg);
  const ports={
   request:(path,options={})=>{const [on,resolved]=credential(options);return api(on,path,resolved);},
   probe:async(path,options={})=>{const [on,resolved]=credential(options);const {res,result}=await call(on,path,resolved);return {status:res.status,code:result?.code??null,body:result};},
   download:async(path,options={})=>{const [on,resolved]=credential(options);const {res,result}=await call(on,path,{...resolved,binary:true});return {status:res.status,size:result.length,sha256:digest(result)};},
   file:(name,content)=>{const path=join(folder,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);return path;},
   digest,
   execution:value=>{executions.push(value);},
   cli:(args,{on='source'}={})=>new Promise(resolve=>{
    calls=[];
    mkdirSync(join(env.QA_RUNTIME,'home-'+on),{recursive:true});
    execFile(env.QA_CLI,args,{cwd:folder,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,env:cliEnv(on)},(error,stdout,stderr)=>{
     const run={exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr,calls};
     calls=null;
     try {collect(JSON.parse(stdout));} catch {}
     trace.push({on,args:shown(args),exit:run.exit,stdoutBytes:stdout.length,stderr:stderr.slice(0,400),calls:run.calls});
     resolve(run);
    });
   }),
   // A terminal session (util-linux `script` allocates the pseudo-terminal); `send` is typed once `until` appears.
   prompt:(args,{on='source',until,send})=>new Promise(resolve=>{
    calls=[];
    mkdirSync(join(env.QA_RUNTIME,'home-'+on),{recursive:true});
    const child=spawn('script',['-qefc',[env.QA_CLI,...args].map(quote).join(' '),'/dev/null'],{cwd:folder,env:{...cliEnv(on),TERM:'xterm'}});
    // The prompt library draws a question character by character between cursor moves, so `until` is matched
    // on the visible characters alone (escape sequences, whitespace and box drawing removed).
    const visible=text=>text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\s\u2500-\u25ff]/g,'');
    let transcript='',typed=false;
    const timer=setTimeout(()=>child.kill('SIGKILL'),90000);
    child.stdout.on('data',chunk=>{transcript+=chunk;if(!typed&&visible(transcript).includes(visible(until))){typed=true;setTimeout(()=>child.stdin.write(send),300);}});
    child.on('close',code=>{
     clearTimeout(timer);
     const clean=transcript.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replaceAll('\r','');
     const run={exit:code,prompted:typed,transcript:clean,calls};
     calls=null;
     trace.push({on,args:shown(args),terminal:true,exit:code,prompted:typed,transcript:clean.slice(-1200),calls:run.calls});
     resolve(run);
    });
   }),
  };
  mkdirSync(folder,{recursive:true});
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:redact(error.message)};}
  row.principals=Object.fromEntries(Object.entries(workspaces).map(([on,workspace])=>[on,workspace.principals]));
  row.cli=trace;
  cli.push(...trace.map(entry=>({id,...entry})));
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
} finally {
 for(const workspace of Object.values(workspaces)) if(workspace.server) await new Promise(resolve=>workspace.server.close(resolve));
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
const finished=new Date().toISOString();
save('setup.json',{bootstrap_and_egress_requests:setup});
save('attempt.json',{started,finished,http:workspaces.source.http,executions,attempts,cli,verdict_before_log_check:status});
// The target Engine's own request log check covers only the package journey.
if(workspaces.target) save('target/attempt.json',{started,finished,http:workspaces.target.http,executions:[],attempts:attempts.filter(row=>row.id===packageCase).map(row=>({id:row.id,status:row.status})),verdict_before_log_check:attempts.find(row=>row.id===packageCase)?.status??'blocked'});
