// QA-14495: bootstraps a server-mode Engine, lets the owner act through the signed CLI (behind a recording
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
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>{server.closeAllConnections?.();server.close(()=>resolve());});
// Every plaintext credential the Engine hands out is withheld from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function call(path,{key,as,method='GET',body}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(60000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 collect(result);
 return {res,result};
}
async function api(path,options={}) {
 const {res,result}=await call(path,options);
 if(!res.ok) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 return result;
}
async function content(path,{key,as}) {
 const res=await fetch(env.QA_BASE+path,{signal:AbortSignal.timeout(60000),headers:{authorization:'Bearer '+key}});
 const bytes=Buffer.from(await res.arrayBuffer());
 http.push({method:'GET',path:path.split('?')[0],as,status:res.status});
 return {status:res.status,bytes};
}
// The connectors point at this loopback endpoint; the journey sends nothing through them.
const receiver=createServer((incoming,outgoing)=>{incoming.resume();outgoing.writeHead(200,{'content-type':'application/json'}).end('{"received":true}');});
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
const cliUrl=await listen(proxy);
const receiverUrl=await listen(receiver);
const runCli=(args,{cwd,environment})=>new Promise(resolve=>{
 execFile(env.QA_CLI,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,env:{PATH:env.PATH,NO_COLOR:'1',NO_UPDATE_CHECK:'1',...environment}},(error,stdout,stderr)=>{
  resolve({exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr});
 });
});
let started=null,setup=[];
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14495-owner@example.test',tenant_name:'Synthetic QA14495 cli workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 const ownerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic CLI file steward',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // The reader is a separate administrator: an invited person with their own key, never the CLI caller.
 const reader=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:'qa14495-reader@example.test',display_name:'Synthetic independent reader',role:'admin',invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
 const readerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:reader.id,name:'Synthetic independent reader',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 const keys={owner:ownerKey,reader:readerKey};
 const principals={owner:boot.user_id,reader:reader.id};
 // The connectors' loopback base URL is allowed; API-key file downloads follow the Egress rule (#1436).
 await api('/v1/settings/egress.mode',{key:ownerKey,method:'PUT',body:{value:'permissive'}});
 await allowWorkspaceEgressWithKey(env.QA_BASE,ownerKey);
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const credential=options=>{const key=options.key??keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key,as:options.as??'case'};};
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[];
  const record=(args,run,extra={})=>trace.push({args:args.map(arg=>arg.startsWith(folder)?arg.slice(folder.length+1):redact(arg)),exit:run.exit,stdoutBytes:run.stdout.length,stderr:redact(run.stderr.slice(0,400)),...extra});
  const ports={
   request:(path,options={})=>api(path,credential(options)),
   content:(path,options={})=>content(path,credential(options)),
   receiver:{url:receiverUrl},
   file:(name,value)=>{const path=join(folder,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,value);return path;},
   digest,
   cli:async args=>{
    calls=[];
    const run=await runCli(args,{cwd:folder,environment:{HOME:join(env.QA_RUNTIME,'home'),SUBKIT_ENGINE_URL:cliUrl,SUBKIT_API_KEY:ownerKey}});
    const made=calls;calls=null;
    try {collect(JSON.parse(run.stdout));} catch {}
    record(args,run,{calls:made});
    return {...run,calls:made};
   },
  };
  mkdirSync(folder,{recursive:true});
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:redact(String(error.message))};}
  row.principals=principals;row.cli=trace;
  cli.push(...trace.map(entry=>({id,...entry})));
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
} finally {
 await Promise.all([close(proxy),close(receiver)]);
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{bootstrap_and_egress_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions:[],attempts,cli,verdict_before_log_check:status});
