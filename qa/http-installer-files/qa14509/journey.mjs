// QA-14509: bootstraps a server-mode Engine, keeps the bootstrap owner as the fixture writer, invites a separate
// member (the independent reader), runs the selected cases and writes attempt.json for the Engine-log check.
import {writeFileSync} from 'node:fs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
// Every plaintext credential the Engine hands out is redacted from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
const keys={};
const headers=(as,body)=>{
 const key=as?keys[as]:null;
 if(as&&!key) throw new Error('unknown HTTP principal '+as);
 return {...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})};
};
async function call(path,{as,method='GET',body}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:headers(as,body),body:body?JSON.stringify(body):undefined});
 const json=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 collect(json);
 return {status:res.status,body:json};
}
async function api(path,options={}) {
 const {status,body}=await call(path,options);
 if(status<200||status>299) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+status+' '+(body?.code??''));
 return body;
}
// Anonymous: the public installer route, read as a named person without a credential.
async function get(path,as) {
 const res=await fetch(env.QA_BASE+path,{redirect:'manual',signal:AbortSignal.timeout(30000)});
 const bytes=new Uint8Array(await res.arrayBuffer());
 http.push({method:'GET',path,as,anonymous:true,status:res.status});
 return {status:res.status,contentType:res.headers.get('content-type'),bytes};
}
// Signs a person in through the product's API-key login form and answers the browser session headers.
async function signIn(key,as) {
 const path='/v1/identity/login/start';
 const choices=await fetch(env.QA_BASE+path,{headers:{accept:'text/html'},signal:AbortSignal.timeout(30000)});
 http.push({method:'GET',path,as,status:choices.status});
 const html=await choices.text();
 const state=html.match(/login_state=([A-Za-z0-9_.%\-]+)/)?.[1],provider=html.match(/provider=([A-Za-z0-9_.%\-]+)/)?.[1];
 if(!choices.ok||!state||!provider) throw new Error('GET '+path+' HTTP '+choices.status+' without an API-key login form');
 const login=await fetch(env.QA_BASE+path,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),
  body:new URLSearchParams({provider:decodeURIComponent(provider),login_state:decodeURIComponent(state),api_key:key})});
 http.push({method:'POST',path,as,status:login.status});
 const cookie=login.headers.getSetCookie().find(value=>value.startsWith('subkit_session='))?.split(';',1)[0];
 if(!cookie) throw new Error('POST '+path+' HTTP '+login.status+' without a session cookie');
 secrets.push(cookie.slice('subkit_session='.length));
 return {cookie,origin:env.QA_BASE};
}
// A person's own download: the reader's browser session, the channel a person downloads a file through. An
// API-key download is an external request the Egress rule holds for a person's approval (guardFileEgress).
const sessions={};
async function download(path,as) {
 if(!sessions[as]) throw new Error('no browser session for '+as);
 const res=await fetch(env.QA_BASE+path,{redirect:'manual',signal:AbortSignal.timeout(30000),headers:sessions[as]});
 const bytes=new Uint8Array(await res.arrayBuffer());
 // A refusal is JSON: keep its stable code and message as evidence.
 let refusal=null;
 if(res.status!==200) {try {refusal=JSON.parse(new TextDecoder().decode(bytes));} catch {}}
 http.push({method:'GET',path,as,session:true,status:res.status,...(refusal?.code?{code:refusal.code}:{})});
 return {status:res.status,bytes,code:refusal?.code??null,message:refusal?.message??null};
}
let started=null,setup=[],principals={};
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14509-writer@example.test',tenant_name:'Synthetic QA14509 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 const issue=(owner,id,name)=>api('/v1/identity/api-keys',{as:owner,method:'POST',body:{owner_kind:'user',owner_id:id,name,expires_at:new Date(Date.now()+3600000).toISOString()}}).then(row=>row.plaintext_key);
 keys.bootstrap=boot.api_key;
 // Two separate people: the owner writes fixtures, an invited member reads back.
 const user=await api('/v1/identity/users',{as:'bootstrap',method:'POST',body:{email:'qa14509-reader@example.test',display_name:'qa14509-reader',role:'member',invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 keys.writer=await issue('bootstrap',boot.user_id,'Synthetic fixture writer');
 keys.reader=await issue('bootstrap',user.id,'Independent reader');
 delete keys.bootstrap;
 sessions.reader=await signIn(keys.reader,'reader');
 principals={writer:boot.user_id,reader:user.id};
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 const ports={get,call,download};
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
save('attempt.json',{started,finished:new Date().toISOString(),http,executions:[],attempts,verdict_before_log_check:status});
