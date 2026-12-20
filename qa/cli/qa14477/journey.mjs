// QA-14477: bootstraps a server-mode Engine, lets the owner act through the signed CLI (behind a recording
// loopback proxy, so every CLI request is claimed for the Engine-log check), invites a separate
// administrator as the independent HTTP reader, runs the selected cases and writes attempt.json.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {dirname,join} from 'node:path';
import {allowWorkspaceEgressWithKey} from '../../lib/workspace-egress.mjs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[],cli=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
const digest=content=>createHash('sha256').update(content).digest('hex');
// Every plaintext credential the Engine hands out is withheld from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function call(path,{key,as,method='GET',body,binary}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(60000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=binary?Buffer.from(await res.arrayBuffer()):await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 if(!binary) collect(result);
 return {res,result};
}
async function api(path,options={}) {
 const {res,result}=await call(path,options);
 if(!res.ok) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 return result;
}
// The CLI talks to this proxy; it forwards to the Engine and claims each request under surface CLI.
let calls=null;
const proxy=createServer((incoming,outgoing)=>{
 const target=new URL(incoming.url,env.QA_BASE),origin=new URL(env.QA_BASE);
 const sent=forward({hostname:origin.hostname,port:origin.port,path:target.pathname+target.search,method:incoming.method,headers:{...incoming.headers,host:origin.host}},reply=>{
  const row={method:incoming.method,path:target.pathname,status:reply.statusCode,surface:'CLI'};
  http.push(row);calls?.push(row);
  outgoing.writeHead(reply.statusCode,reply.headers);reply.pipe(outgoing);
 });
 sent.on('error',()=>outgoing.writeHead(502).end());
 incoming.pipe(sent);
});
await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
const cliUrl='http://127.0.0.1:'+proxy.address().port;
let started=null,setup=[];
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14477-owner@example.test',tenant_name:'Synthetic QA14477 cli workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 const ownerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic CLI operator',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // The reader is a separate administrator: an invited person with their own key, never the CLI caller.
 const reader=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:'qa14477-reader@example.test',display_name:'Synthetic independent reader',role:'admin',invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
 const readerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:reader.id,name:'Synthetic independent reader',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 const keys={owner:ownerKey,reader:readerKey};
 const principals={owner:boot.user_id,reader:reader.id};
 // Since #1436 API-key file downloads follow the workspace Egress rule (default Ask = HTTP 409).
 await allowWorkspaceEgressWithKey(env.QA_BASE,readerKey);
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const credential=options=>{const key=options.key??keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key,as:options.as??'case'};};
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[];
  const ports={
   request:(path,options={})=>api(path,credential(options)),
   probe:async(path,options={})=>{const {res,result}=await call(path,credential(options));return {status:res.status,code:result?.code??null,body:result};},
   download:async(path,options={})=>{const {res,result}=await call(path,{...credential(options),binary:true});return {status:res.status,size:result.length,sha256:digest(result)};},
   file:(name,content)=>{const path=join(folder,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);return path;},
   digest,
   secret:value=>{secrets.push(value);},
   cli:args=>new Promise(resolve=>{
    calls=[];
    execFile(env.QA_CLI,args,{cwd:folder,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,env:{
     PATH:env.PATH,HOME:join(env.QA_RUNTIME,'home'),SUBKIT_ENGINE_URL:cliUrl,SUBKIT_API_KEY:ownerKey,NO_COLOR:'1',NO_UPDATE_CHECK:'1',
    }},(error,stdout,stderr)=>{
     const run={exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr,calls};
     calls=null;
     try {collect(JSON.parse(stdout));} catch {}
     trace.push({args:args.map(arg=>arg.startsWith(folder)?arg.slice(folder.length+1):arg),exit:run.exit,stdoutBytes:stdout.length,stderr:stderr.slice(0,400),calls:run.calls});
     resolve(run);
    });
   }),
  };
  mkdirSync(folder,{recursive:true});
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals=principals;row.cli=trace;
  cli.push(...trace.map(entry=>({id,...entry})));
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
} finally {
 await new Promise(resolve=>proxy.close(resolve));
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{bootstrap_and_egress_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions:[],attempts,cli,verdict_before_log_check:status});
