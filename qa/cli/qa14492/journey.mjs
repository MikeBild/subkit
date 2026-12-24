// QA-14492: bootstraps a server-mode Engine, lets the owner act through the signed CLI (behind a recording
// loopback proxy, so every CLI request is claimed for the Engine-log check), invites a separate
// administrator as the independent HTTP reader, runs the selected cases and writes attempt.json.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {Agent,createServer,request as forward} from 'node:http';
import {dirname,join} from 'node:path';
import {allowWorkspaceEgressWithKey} from '../../lib/workspace-egress.mjs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[],cli=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
const digest=content=>createHash('sha256').update(content).digest('hex');
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>{server.closeAllConnections?.();server.close(()=>resolve());});
// Every plaintext credential the Engine hands out is withheld from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function call(path,{key,as,method='GET',body,headers={}}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(60000),headers:{...headers,...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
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
// Signs a person in through the product's API-key login form and answers the browser session headers.
async function signIn(key) {
 const path='/v1/identity/login/start';
 const choices=await fetch(env.QA_BASE+path,{headers:{accept:'text/html'},signal:AbortSignal.timeout(30000)});
 http.push({method:'GET',path,as:'owner-browser',status:choices.status});
 const html=await choices.text();
 const state=html.match(/login_state=([A-Za-z0-9_.%\-]+)/)?.[1],provider=html.match(/provider=([A-Za-z0-9_.%\-]+)/)?.[1];
 if(!choices.ok||!state||!provider) throw new Error('GET '+path+' HTTP '+choices.status+' without an API-key login form');
 const login=await fetch(env.QA_BASE+path,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),
  body:new URLSearchParams({provider:decodeURIComponent(provider),login_state:decodeURIComponent(state),api_key:key})});
 http.push({method:'POST',path,as:'owner-browser',status:login.status});
 const cookie=login.headers.getSetCookie().find(value=>value.startsWith('subkit_session='))?.split(';',1)[0];
 if(!cookie) throw new Error('POST '+path+' HTTP '+login.status+' without a session cookie');
 secrets.push(cookie.slice('subkit_session='.length));
 const headers={cookie,origin:env.QA_BASE};
 const {csrf_token}=await api('/v1/cockpit/bootstrap',{as:'owner-browser',headers});
 return {...headers,'x-subkit-csrf':csrf_token};
}
// A persistent polling caller: one keep-alive socket, reused for every read while the Engine keeps it open.
let socketCount=0;
const socketIds=new WeakMap();
function poller() {
 const agent=new Agent({keepAlive:true,maxSockets:1});
 const origin=new URL(env.QA_BASE);
 return {
  read:(key,label)=>new Promise((resolve,reject)=>{
   const sent=forward({hostname:origin.hostname,port:origin.port,path:'/v1/workflows?limit=1',method:'GET',agent,timeout:15000,headers:{authorization:'Bearer '+key}},reply=>{
    reply.resume();
    reply.on('end',()=>{
     const row={status:reply.statusCode,socket,reused:sent.reusedSocket};
     http.push({method:'GET',path:'/v1/workflows',as:'poller: '+label,status:reply.statusCode});
     resolve(row);
    });
    reply.on('error',reject);
   });
   let socket=null;
   sent.on('socket',value=>{if(!socketIds.has(value)) socketIds.set(value,++socketCount);socket=socketIds.get(value);});
   sent.on('error',reject);
   sent.on('timeout',()=>sent.destroy(new Error('polling request timed out')));
   sent.end();
  }),
  close:()=>agent.destroy(),
 };
}
// Isolated simulated engines for the profile route: they answer every read and record who received it.
async function engines(labels) {
 const received=[],servers=[],urls={};
 for(const label of labels) {
  const server=createServer((incoming,outgoing)=>{
   received.push({engine:label,method:incoming.method,path:incoming.url.split('?')[0]});
   incoming.resume();
   const body=JSON.stringify({status:'ok',qa_endpoint:label});
   outgoing.writeHead(200,{'content-type':'application/json','content-length':Buffer.byteLength(body)}).end(body);
  });
  servers.push(server);
  urls[label]=await listen(server);
 }
 return {urls,received,close:()=>Promise.all(servers.map(close))};
}
// The loopback dispatch receiver parses each multipart body itself.
const received=[];
const receiver=createServer(async(incoming,outgoing)=>{
 const chunks=[];
 for await (const chunk of incoming) chunks.push(chunk);
 const body=Buffer.concat(chunks),contentType=incoming.headers['content-type']??null;
 const row={method:incoming.method,path:incoming.url,contentType,multipart:/^multipart\/form-data/i.test(contentType??'')};
 if(row.multipart) {
  try {
   const form=await new Response(body,{headers:{'content-type':contentType}}).formData();
   const document=form.get('document');
   if(document&&typeof document!=='string') {const bytes=Buffer.from(await document.arrayBuffer());row.document={size:bytes.length,sha256:digest(bytes),filename:document.name??null};}
   else row.document=document??null;
   row.marker=form.get('marker');
   row.parts=[...new Set([...form.keys()])];
  } catch(error) {row.parseError=String(error.message).slice(0,200);}
 }
 received.push(row);
 outgoing.writeHead(200,{'content-type':'application/json'}).end('{"received":true}');
});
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
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14492-owner@example.test',tenant_name:'Synthetic QA14492 cli workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 const ownerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic CLI operator',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // The reader is a separate administrator: an invited person with their own key, never the CLI caller.
 const reader=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:'qa14492-reader@example.test',display_name:'Synthetic independent reader',role:'admin',invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
 const readerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:reader.id,name:'Synthetic independent reader',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 const keys={owner:ownerKey,reader:readerKey};
 const principals={owner:boot.user_id,reader:reader.id};
 // The dispatch receiver is on loopback; the workspace allows it, and file references follow the Egress rule (#1436).
 await api('/v1/settings/egress.mode',{key:ownerKey,method:'PUT',body:{value:'permissive'}});
 await allowWorkspaceEgressWithKey(env.QA_BASE,ownerKey);
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const credential=options=>{const key=options.key??keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key,as:options.as??'case'};};
 let browser;
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[];
  const record=(args,run,extra={})=>trace.push({args:args.map(arg=>arg.startsWith(folder)?arg.slice(folder.length+1):redact(arg)),exit:run.exit,stdoutBytes:run.stdout.length,stderr:redact(run.stderr.slice(0,400)),...extra});
  const ports={
   request:(path,options={})=>api(path,credential(options)),
   session:async(path,options={})=>{browser??=await signIn(ownerKey);return api(path,{...options,as:'owner-browser',headers:browser});},
   poller,
   engines,
   home:()=>mkdtempSync(join(env.QA_RUNTIME,'isolated-home-')),
   isolatedCli:async(home,args)=>{const run=await runCli(args,{cwd:home,environment:{HOME:home}});record(args,run,{home:'isolated'});return run;},
   receiver:{url:receiverUrl,received},
   file:(name,content)=>{const path=join(folder,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);return path;},
   digest,
   secret:value=>{secrets.push(value);},
   execution:executionId=>{executions.push(executionId);},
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
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,cli,verdict_before_log_check:status});
