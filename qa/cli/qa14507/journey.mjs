// QA-14507: bootstraps two separate server-mode workspaces (the primary Engine and the comparison Engine, each on
// its own database). In each one the owner gets a key of their own and is the independent HTTP reader; two invited
// members (`collector`, `peer`, role member) act over HTTP and through the signed CLI with their own keys and CLI
// homes. Each Engine has a recording loopback proxy for the CLI, so every CLI request is claimed for that Engine's
// log check. Runs the selected cases and writes attempt.json (primary) and comparison/attempt.json.
import {execFile} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {dirname,join} from 'node:path';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const secrets=[],attempts=[],cli=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>{mkdirSync(dirname(env.QA_RESULTS+'/'+name),{recursive:true});writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');};
// Every plaintext credential the Engine hands out is withheld from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
// One workspace per Engine: its base URL, its own request log (checked against that Engine's log) and its proxy.
const workspaces={primary:{base:env.QA_BASE,bootstrap:env.QA_BOOTSTRAP_KEY,http:[]}};
if(env.QA_COMPARISON_BASE) workspaces.comparison={base:env.QA_COMPARISON_BASE,bootstrap:env.QA_COMPARISON_BOOTSTRAP_KEY,http:[]};
async function call(on,path,{key,as,method='GET',body}={}) {
 const workspace=workspaces[on];
 if(!workspace) throw new Error('the '+on+' workspace is not running');
 const res=await fetch(workspace.base+path,{method,signal:AbortSignal.timeout(60000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 workspace.http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 collect(result);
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
// Bootstrap, the owner's own key (the independent reader) and two invited members with their own keys.
async function provision(on) {
 const workspace=workspaces[on];
 const boot=await api(on,'/v1/bootstrap/complete',{method:'POST',body:{token:workspace.bootstrap,admin_email:`qa14507-${on}-owner@example.test`,tenant_name:`Synthetic QA14507 ${on} workspace`,llm_provider:'mock',llm_api_key:'mock'}});
 const issue=async(owner,name)=>(await api(on,'/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:owner,name,expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 const member=async label=>{
  const person=await api(on,'/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:`qa14507-${on}-${label}@example.test`,display_name:`Synthetic ${label}`,role:'member',invite:{}}});
  await api(on,'/v1/identity/invites/redeem',{method:'POST',body:{token:person.invite.plaintext_token}});
  return {id:person.id,key:await issue(person.id,`Synthetic ${label}`)};
 };
 // The bootstrap credential is not a person's key; the owner reads through a key of their own.
 const owner=await issue(boot.user_id,'Synthetic independent reader');
 const collector=await member('collector'),peer=await member('peer');
 workspace.keys={owner,collector:collector.key,peer:peer.key};
 workspace.principals={tenant:boot.tenant_id??null,owner:boot.user_id,collector:collector.id,peer:peer.id};
}
let started=null;
const setup={};
try {
 if(!workspaces.comparison) throw new Error(env.QA_COMPARISON_UNAVAILABLE??'The comparison workspace did not start (QA_COMPARISON_BASE is unset).');
 for(const on of Object.keys(workspaces)) await provision(on);
 // Setup ends here: the Engine-log checks cover the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 for(const [on,workspace] of Object.entries(workspaces)) setup[on]=workspace.http.splice(0);
 started=new Date().toISOString();
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[];
  const credential=options=>{
   const on=options.on??'primary',key=workspaces[on]?.keys?.[options.as];
   if(!key) throw new Error('unknown HTTP principal '+options.as+' in the '+on+' workspace');
   return [on,{...options,key,as:on+' '+options.as}];
  };
  const ports={
   workspaces:Object.keys(workspaces),
   request:(path,options={})=>{const [on,resolved]=credential(options);return api(on,path,resolved);},
   probe:async(path,options={})=>{const [on,resolved]=credential(options);const {res,result}=await call(on,path,resolved);return {status:res.status,body:result};},
   cli:(args,{on='primary',as}={})=>new Promise(resolve=>{
    if(as!=='collector'&&as!=='peer') throw new Error('unknown CLI member '+as);
    const home=join(env.QA_RUNTIME,`home-${on}-${as}`);
    mkdirSync(home,{recursive:true});
    calls=[];
    // stdin is always closed.
    const child=execFile(env.QA_CLI,args,{cwd:folder,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,env:{PATH:env.PATH,HOME:home,SUBKIT_ENGINE_URL:workspaces[on].cliUrl,SUBKIT_API_KEY:workspaces[on].keys[as],NO_COLOR:'1',NO_UPDATE_CHECK:'1'}},(error,stdout,stderr)=>{
     const run={exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr,calls};
     calls=null;
     try {collect(JSON.parse(stdout));} catch {}
     trace.push({on,as,args,exit:run.exit,stdoutBytes:stdout.length,stdout:stdout.slice(0,2000),stderr:stderr.slice(0,400),calls:run.calls});
     resolve(run);
    });
    child.stdin.on('error',()=>{});
    child.stdin.end('');
   }),
  };
  mkdirSync(folder,{recursive:true});
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:redact(String(error.message))};}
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
save('setup.json',{bootstrap_and_identity_requests:setup});
save('attempt.json',{started,finished,http:workspaces.primary.http,executions:[],attempts,cli,verdict_before_log_check:status});
// The comparison Engine's log check judges only its request log; the journeys' verdicts stay in attempt.json.
if(workspaces.comparison&&workspaces.comparison.keys) save('comparison/attempt.json',{started,finished,http:workspaces.comparison.http,executions:[],attempts:[],verdict_before_log_check:'passed'});
