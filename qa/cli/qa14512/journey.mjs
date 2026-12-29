// QA-14512: bootstraps a server-mode Engine, allows loopback egress (the documented self-hosted `egress.mode:
// permissive` setting, so the Engine reaches the journey's own receivers), lets the owner (an administrator, the
// integration maintainer) act over HTTP and through the signed CLI behind a recording loopback proxy (every CLI
// request is claimed for the Engine-log check), invites a separate administrator as the independent HTTP reader, runs
// the selected cases against loopback webhook receivers and a Google Chat REST fixture, and writes attempt.json.
import {execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {join} from 'node:path';
import {ids,expected,exercise,judge,chatFixture} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[],cli=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>{server.closeAllConnections?.();server.close(()=>resolve());});
const readBody=async incoming=>{const chunks=[];for await (const chunk of incoming) chunks.push(chunk);return Buffer.concat(chunks).toString('utf8');};
// Every plaintext credential the Engine hands out is withheld from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$|^secret$|^rotating_secret$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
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
// stdin is always closed.
const runCli=(args,{cwd,environment})=>new Promise(resolve=>{
 const child=execFile(env.QA_CLI,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,env:{PATH:env.PATH,NO_COLOR:'1',NO_UPDATE_CHECK:'1',...environment}},(error,stdout,stderr)=>{
  resolve({exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr});
 });
 child.stdin.on('error',()=>{});
 child.stdin.end('');
});
// A loopback webhook receiver: records every delivery with its raw body and the Standard Webhooks headers, so the
// case verifies each envelope itself. It answers 204.
async function receiver(name,servers) {
 const rows=[];
 const server=createServer(async(incoming,outgoing)=>{
  const raw=await readBody(incoming);
  let body=null;try {body=JSON.parse(raw);} catch {}
  rows.push({name,at:new Date().toISOString(),method:incoming.method,path:incoming.url,headers:{id:incoming.headers['webhook-id']??null,timestamp:incoming.headers['webhook-timestamp']??null,signature:incoming.headers['webhook-signature']??null},raw,body});
  outgoing.writeHead(204).end();
 });
 servers.push(server);
 return {url:(await listen(server))+'/events',deliveries:()=>rows.map(row=>({...row}))};
}
// The Google Chat REST fixture: the contract lives in cases.mjs (chatFixture), this only puts it on a loopback port.
async function chat(servers) {
 const token=randomBytes(24).toString('hex');
 secrets.push(token);
 const fixture=chatFixture(token);
 const server=createServer(async(incoming,outgoing)=>{
  const url=new URL(incoming.url,'http://fixture');
  const answer=fixture.handle({method:incoming.method,path:url.pathname,query:Object.fromEntries(url.searchParams),authorization:incoming.headers.authorization??null,body:await readBody(incoming)});
  outgoing.writeHead(answer.status,{'content-type':'application/json'}).end(JSON.stringify(answer.body));
 });
 servers.push(server);
 return {baseUrl:(await listen(server))+'/v1',token,journal:fixture.journal,messages:fixture.messages};
}
let started=null,setup=[];
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14512-owner@example.test',tenant_name:'Synthetic QA14512 cli workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // `run-the-engine.en.md`: a self-hosted Engine reaches loopback services only with `egress.mode: permissive`.
 await api('/v1/settings/egress.mode',{key:boot.api_key,method:'PUT',body:{value:'permissive'}});
 const issue=(id,name)=>api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:id,name,expires_at:new Date(Date.now()+3600000).toISOString()}});
 const invite=async(email,display_name,role)=>{
  const person=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email,display_name,role,invite:{}}});
  await api('/v1/identity/invites/redeem',{method:'POST',body:{token:person.invite.plaintext_token}});
  return person;
 };
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 const owner=await issue(boot.user_id,'Synthetic integration maintainer');
 // The reader is a separate administrator: an invited person with their own key, never a CLI caller.
 const reader=await invite('qa14512-reader@example.test','Synthetic independent reader','admin');
 const readerKey=(await issue(reader.id,'Synthetic independent reader')).plaintext_key;
 const keys={owner:owner.plaintext_key,reader:readerKey};
 const principals={owner:boot.user_id,ownerKey:owner.id,reader:reader.id};
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const credential=options=>{const key=keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key};};
 let browser;
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[],servers=[];
  const record=(args,run,extra={})=>trace.push({args:args.map(arg=>redact(arg)),exit:run.exit,stdoutBytes:run.stdout.length,stderr:redact(run.stderr.slice(0,400)),...extra});
  const ports={
   request:(path,options={})=>api(path,credential(options)),
   probe:async(path,options={})=>{const {res,result}=await call(path,credential(options));return {status:res.status,body:result};},
   session:async(path,options={})=>{browser??=await signIn(keys.owner);return api(path,{...options,as:'owner-browser',headers:browser});},
   principals,
   now:()=>new Date().toISOString(),
   wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
   execution:executionId=>{if(!executions.includes(executionId)) executions.push(executionId);},
   secret:()=>{const value=randomBytes(32).toString('hex');secrets.push(value);return value;},
   receiver:name=>receiver(name,servers),
   chat:()=>chat(servers),
   cli:async(args,{as='owner'}={})=>{
    calls=[];
    const run=await runCli(args,{cwd:folder,environment:{HOME:join(env.QA_RUNTIME,'home-'+as),SUBKIT_ENGINE_URL:cliUrl,SUBKIT_API_KEY:keys[as]}});
    const made=calls;calls=null;
    try {collect(JSON.parse(run.stdout));} catch {}
    record(args,run,{as,calls:made});
    return {...run,calls:made};
   },
  };
  mkdirSync(folder,{recursive:true});
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:redact(String(error.message))};}
  finally {await Promise.all(servers.map(close));}
  row.principals=principals;row.cli=trace;
  cli.push(...trace.map(entry=>({id,...entry})));
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
} finally {
 await close(proxy);
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{bootstrap_and_identity_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,cli,verdict_before_log_check:status});
