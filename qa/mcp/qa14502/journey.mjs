// QA-14502: bootstraps a server-mode Engine. The owner (workspace owner and operator) acts through the signed CLI
// behind a recording loopback proxy, through MCP with personal keys and through a signed-in Cockpit session; a
// separately invited administrator is the independent HTTP reader. Runs the selected cases and writes attempt.json
// for the Engine-log check.
import {execFile} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {Client} from '../../exploratory/mcp-member-task/client.mjs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[],cli=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),String(text));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>{server.closeAllConnections?.();server.close(()=>resolve());});
// Every plaintext credential the Engine hands out is withheld from the receipts, and so is the approval link token.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$|^approval_url$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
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
// The synthetic persisted ledger goes straight into the Engine's database (qa/mcp/qa14502/ledger.mjs).
const runLedger=input=>new Promise((resolve,reject)=>{
 const child=execFile('bun',[env.QA_JOURNEY_DIR+'/ledger.mjs'],{encoding:'utf8',timeout:30000,env:{PATH:env.PATH,QA_DATABASE_URL:env.QA_DATABASE_URL}},(error,stdout,stderr)=>{
  if(error) reject(new Error('the synthetic ledger could not be written: '+String(stderr||error.message).replaceAll(env.QA_DATABASE_URL??'\0','[database]').slice(0,300)));
  else resolve(JSON.parse(stdout));
 });
 child.stdin.end(JSON.stringify(input));
});
let started=null,setup=[];
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14502-owner@example.test',tenant_name:'Synthetic QA14502 mcp workspace',llm_provider:'mock',llm_api_key:'mock'}});
 const issue=async(id,name,scopes)=>(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:id,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // The bootstrap credential is not a person's key; the owner acts through keys of their own: one without an MCP
 // scope (CLI, HTTP and the default product-mode MCP discovery) and one in the documented admin mode (mcp:admin).
 const ownerKey=await issue(boot.user_id,'Synthetic workspace owner');
 const ownerAdminKey=await issue(boot.user_id,'Synthetic workspace owner (MCP admin mode)',['*','mcp:authoring','mcp:admin']);
 // Approval links name the Engine's public address; the setting applies on the Engine's config tick.
 await api('/v1/settings/server.public_base_url',{key:ownerKey,as:'owner',method:'PUT',body:{value:env.QA_BASE}});
 for(let attempt=0;attempt<80;attempt++) {
  if((await call('/.well-known/oauth-protected-resource',{as:'anonymous'})).result?.resource===env.QA_BASE+'/mcp') break;
  if(attempt===79) throw new Error('server.public_base_url did not become active within 20 s');
  await sleep(250);
 }
 // The reader is a separate administrator: an invited person with their own key, never a CLI or MCP caller.
 const reader=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:'qa14502-reader@example.test',display_name:'Synthetic independent reader',role:'admin',invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
 const keys={owner:ownerKey,reader:await issue(reader.id,'Synthetic independent reader')};
 const principals={owner:boot.user_id,reader:reader.id,tenant:boot.tenant_id};
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await sleep(50);
 setup=http.splice(0);
 started=new Date().toISOString();
 const credential=options=>{const key=keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key};};
 let browser;
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const folder=join(env.QA_RUNTIME,'cases',id);
  const trace=[],wire=[];
  const ports={
   request:(path,options={})=>api(path,credential(options)),
   probe:async(path,options={})=>{const {res,result}=await call(path,credential(options));return {status:res.status,body:result};},
   session:async(path,options={})=>{browser??=await signIn(keys.owner);return api(path,{...options,as:'owner-browser',headers:browser});},
   page:async(url,{method='GET',form}={})=>{
    browser??=await signIn(keys.owner);
    const target=new URL(url,env.QA_BASE);
    const res=await fetch(env.QA_BASE+target.pathname+target.search,{method,redirect:'manual',signal:AbortSignal.timeout(30000),
     headers:{cookie:browser.cookie,origin:env.QA_BASE,accept:'text/html'},body:form?new URLSearchParams(form):undefined});
    http.push({method,path:target.pathname,as:'owner-browser',status:res.status});
    return {status:res.status,text:await res.text()};
   },
   cli:async args=>{
    calls=[];
    const run=await runCli(args,{cwd:folder,environment:{HOME:join(env.QA_RUNTIME,'home-owner'),SUBKIT_ENGINE_URL:cliUrl,SUBKIT_API_KEY:keys.owner}});
    const made=calls;calls=null;
    try {collect(JSON.parse(run.stdout));} catch {}
    trace.push({args:args.map(arg=>redact(arg)),exit:run.exit,stdoutBytes:run.stdout.length,stderr:redact(run.stderr.slice(0,400)),calls:made});
    return run;
   },
   mcp:async mode=>{
    const client=new Client(env.QA_BASE,'QA14502 owner ('+mode+' mode)',mode==='admin'?ownerAdminKey:keys.owner,{push:entry=>{wire.push(entry);http.push({method:'POST',path:'/mcp',surface:'MCP',status:entry.http});}});
    await client.initialize();await client.refresh();
    return {tools:client.tools.map(tool=>tool.name).sort(),call:async(tool,args)=>{const payload=await client.call(tool,args,{includeProtocolStatus:true});collect(payload);return payload;}};
   },
   ledger:rows=>runLedger({tenant_id:principals.tenant,user_id:principals.owner,rows}),
   principals,
   execution:executionId=>{if(!executions.includes(executionId)) executions.push(executionId);},
   pause:ms=>sleep(ms),
  };
  mkdirSync(folder,{recursive:true});
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual:redact(error.message)};}
  row.principals=principals;row.cli=trace;row.mcp=wire.map(({persona,method,http:status,tool})=>({persona,method,status,tool}));
  cli.push(...trace.map(entry=>({id,...entry})));
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(error.message)});
} finally {
 await close(proxy);
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{bootstrap_and_identity_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,cli,verdict_before_log_check:status});
