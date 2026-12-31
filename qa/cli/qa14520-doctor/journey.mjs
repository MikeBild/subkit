// QA-14520 doctor: opens the local workspace's owner session with the launch secret, issues the operator's own API key,
// runs the signed CLI from a saved profile behind a recording loopback proxy (every CLI request is claimed for the
// Engine-log check), stops and starts only PostgreSQL (database.sh), and writes attempt.json.
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createServer,request as forward} from 'node:http';
import {connect} from 'node:net';
import {join} from 'node:path';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],liveness=[],secrets=[env.SUBKIT_DB_PASSWORD],attempts=[],cli=[],control=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
// The Engine leaves its liveness probe out of the request log, so /health is claimed apart from the logged requests.
const claim=row=>(row.path==='/health'?liveness:http).push(row);
async function call(path,{as,method='GET',body,headers={}}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(60000),headers:{...headers,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 claim({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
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
  claim(row);calls?.push(row);
  outgoing.writeHead(reply.statusCode,reply.headers);reply.pipe(outgoing);
 });
 sent.on('error',()=>outgoing.writeHead(502).end());
 incoming.pipe(sent);
});
const cliUrl=await new Promise(resolve=>proxy.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+proxy.address().port)));
const run=(file,args,options)=>new Promise(resolve=>{
 const child=execFile(file,args,{encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,...options},(error,stdout,stderr)=>{
  resolve({exit:error?(Number.isInteger(error.code)?error.code:null):0,stdout,stderr});
 });
 child.stdin.on('error',()=>{});
 child.stdin.end('');
});
let started=null,setup=[];
try {
 const launch=readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim();
 secrets.push(launch);
 const local=await call('/v1/identity/local-session',{method:'POST',as:'owner',headers:{'x-subkit-launch-secret':launch},
  body:{device_id:randomUUID(),device_label:'Synthetic QA14520 workspace',owner:{name:'Synthetic engine operator'}}});
 if(!local.res.ok) throw new Error('POST /v1/identity/local-session HTTP '+local.res.status);
 const cookie=local.res.headers.getSetCookie()[0]?.split(';',1)[0];
 if(!cookie) throw new Error('POST /v1/identity/local-session without a session cookie');
 secrets.push(cookie.slice(cookie.indexOf('=')+1));
 const prefix='/cockpit/i/'+local.result.installation_id+'/api',session={cookie,origin:env.QA_BASE};
 const {csrf_token}=await api(prefix+'/v1/cockpit/bootstrap',{as:'owner',headers:session});
 secrets.push(csrf_token);
 const who=await api(prefix+'/v1/identity/whoami',{as:'owner',headers:session});
 const {plaintext_key:key}=await api(prefix+'/v1/identity/api-keys',{as:'owner',method:'POST',headers:{...session,'x-subkit-csrf':csrf_token},
  body:{owner_kind:'user',owner_id:who.id,name:'Synthetic operator CLI',expires_at:new Date(Date.now()+3600000).toISOString()}});
 secrets.push(key);
 // A working workspace has an AI provider; without one doctor blocks on its setup check in every phase. The Engine
 // applies a written setting with a short delay.
 const operator={as:'operator',headers:{authorization:'Bearer '+key}};
 await api('/v1/settings/llm.provider',{...operator,method:'PUT',body:{value:'mock'}});
 let diagnosis;
 for(let attempt=0;attempt<60;attempt++) {
  diagnosis=await api('/v1/diagnostics/setup',operator);
  if(diagnosis.overall_status!=='blocked') break;
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 if(diagnosis.overall_status==='blocked') throw new Error('the synthetic workspace stayed blocked in GET /v1/diagnostics/setup');
 // Setup ends here: the Engine-log check covers the judged case, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const home=join(env.QA_RUNTIME,'home-operator');
 mkdirSync(home,{recursive:true});
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const trace=[];
  const runCli=async args=>{
   calls=[];
   const result=await run(env.QA_CLI,args,{cwd:home,env:{PATH:env.PATH,HOME:home,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}});
   const made=calls;calls=null;
   trace.push({args:args.map(redact),exit:result.exit,stdout:redact(result.stdout).slice(0,8000),stderr:redact(result.stderr).slice(0,400),calls:made});
   return {...result,calls:made};
  };
  const ports={
   now:()=>new Date().toISOString(),
   wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
   login:()=>runCli(['login','--engine-url',cliUrl,'--api-key',key]),
   cli:runCli,
   open:async path=>{const {res,result}=await call(path,{as:'public'});return {status:res.status,body:result};},
   database:async action=>{
    const {exit,stderr}=await run('bash',[join(env.QA_JOURNEY_DIR,'database.sh'),action],{env});
    control.push({action,exit,at:new Date().toISOString()});
    if(exit!==0) throw new Error('PostgreSQL '+action+' exited '+exit+': '+redact(stderr).slice(0,400));
   },
   databaseReachable:()=>new Promise(resolve=>{
    const socket=connect({host:'127.0.0.1',port:Number(env.SUBKIT_DB_PORT),timeout:5000});
    const done=value=>{socket.destroy();resolve(value);};
    socket.once('connect',()=>done(true));socket.once('error',()=>done(false));socket.once('timeout',()=>done(false));
   }),
   engineAlive:async()=>{try {process.kill(Number(env.QA_ENGINE_PID),0);return true;} catch {return false;}},
  };
  let row;
  try {row=judge(index,await exercise(index,ports));}
  // A database the harness itself cannot stop or start says nothing about the product.
  catch(error) {row={status:control.some(entry=>entry.exit!==0)?'blocked':'failed',expected:expected[index],actual:redact(String(error.message)),reason:redact(String(error.message))};}
  row.principals={operator:who.id};row.cli=trace;row.database_control=control;
  cli.push(...trace.map(entry=>({id,...entry})));
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
} finally {
 await new Promise(resolve=>{proxy.closeAllConnections?.();proxy.close(()=>resolve());});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{session_and_identity_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,liveness,executions:[],attempts,cli,verdict_before_log_check:status});
