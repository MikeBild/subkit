// QA-14518: bootstraps a server-mode Engine, keeps the bootstrap owner as the writer (signed in for approvals),
// invites a member (the independent file reader, signed in for downloads) and an administrator (the independent run
// reviewer), runs the selected cases and writes attempt.json for the Engine-log check.
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
// Every plaintext credential the Engine hands out is redacted from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
const keys={},sessions={};
async function send(path,{as,method='GET',body,bytes,headers={}}={}) {
 if(as&&!keys[as]) throw new Error('unknown HTTP principal '+as);
 const json=body!==undefined;
 const res=await fetch(env.QA_BASE+path,{method,redirect:'manual',signal:AbortSignal.timeout(60000),
  headers:{...(as?{authorization:'Bearer '+keys[as]}:{}),...(json?{'content-type':'application/json'}:{}),...headers},
  body:json?JSON.stringify(body):bytes});
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 return res;
}
// JSON HTTP as a named principal.
async function call(path,options={}) {
 const res=await send(path,options);
 const json=await res.json().catch(()=>null);
 collect(json);
 return {status:res.status,body:json};
}
const session=(path,options={})=>call(path,{...options,headers:sessions.owner});
// Bytes in, text out: a refusal is JSON and keeps its stable code.
async function text(path,options) {
 const res=await send(path,options);
 const content=await res.text();
 if(res.ok) return {status:res.status,code:null,text:content};
 let code=null;
 try {code=JSON.parse(content)?.code??null;} catch {}
 return {status:res.status,code,text:null};
}
async function api(path,options={}) {
 const {status,body}=await call(path,options);
 if(status<200||status>299) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+status+' '+(body?.code??''));
 return body;
}
// Signs a person in through the product's API-key login form and answers the browser session headers.
async function signIn(as) {
 const path='/v1/identity/login/start';
 const choices=await send(path,{headers:{accept:'text/html'}});
 const html=await choices.text();
 const state=html.match(/login_state=([A-Za-z0-9_.%\-]+)/)?.[1],provider=html.match(/provider=([A-Za-z0-9_.%\-]+)/)?.[1];
 if(!choices.ok||!state||!provider) throw new Error('GET '+path+' HTTP '+choices.status+' without an API-key login form');
 const login=await send(path,{method:'POST',bytes:new URLSearchParams({provider:decodeURIComponent(provider),login_state:decodeURIComponent(state),api_key:keys[as]})});
 const cookie=login.headers.getSetCookie().find(value=>value.startsWith('subkit_session='))?.split(';',1)[0];
 if(!cookie) throw new Error('POST '+path+' HTTP '+login.status+' without a session cookie');
 secrets.push(cookie.slice('subkit_session='.length));
 const headers={cookie,origin:env.QA_BASE};
 const {csrf_token}=await api('/v1/cockpit/bootstrap',{headers});
 return {...headers,'x-subkit-csrf':csrf_token};
}
// client.mjs in a process of its own, as the owner; only the receipts file outlives it.
const receipts=join(env.QA_RUNTIME,'dispatch-receipts.json');
function client(mode,request) {
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[join(env.QA_JOURNEY_DIR,'client.mjs'),mode,receipts],{stdio:['pipe','pipe','pipe'],timeout:180000,env:{PATH:env.PATH}});
  let stdout='',stderr='';
  child.stdout.on('data',chunk=>{stdout+=chunk;});
  child.stderr.on('data',chunk=>{stderr+=chunk;});
  child.on('error',reject);
  child.on('close',exit=>{
   let report={error:stderr.slice(0,400)};
   try {report=JSON.parse(stdout);} catch {}
   const {http:calls=[],...rest}=report;
   http.push(...calls);
   resolve({...rest,pid:child.pid,exit});
  });
  child.stdin.on('error',()=>{});
  child.stdin.end(JSON.stringify({...request,base:env.QA_BASE,key:keys.owner}));
 });
}
let started=null,setup=[],principals={};
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14518-owner@example.test',tenant_name:'Synthetic QA14518 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 keys.bootstrap=boot.api_key;
 const issue=async(id,name)=>(await api('/v1/identity/api-keys',{as:'bootstrap',method:'POST',body:{owner_kind:'user',owner_id:id,name,expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 const invite=async(name,role)=>{
  const user=await api('/v1/identity/users',{as:'bootstrap',method:'POST',body:{email:name+'@example.test',display_name:name,role,invite:{}}});
  await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
  return user.id;
 };
 // Three separate people, each with a key of their own; the bootstrap credential is not a person's key.
 principals={owner:boot.user_id,reader:await invite('qa14518-reader','member'),reviewer:await invite('qa14518-reviewer','admin')};
 for(const [as,id] of Object.entries(principals)) keys[as]=await issue(id,'Synthetic '+as);
 delete keys.bootstrap;
 sessions.owner=await signIn('owner');
 sessions.reader=await signIn('reader');
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const ports={call,session,client,raw:text,download:path=>text(path,{headers:sessions.reader}),
  execution:id=>{if(!executions.includes(id)) executions.push(id);}};
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:redact(String(error.message))};}
  row.principals=principals;
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:redact(String(error.message))});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
started??=new Date().toISOString();
save('setup.json',{bootstrap_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,verdict_before_log_check:status});
