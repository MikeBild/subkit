// QA-14488: bootstraps a server-mode Engine, keeps the bootstrap owner as the fixture writer, invites a
// separate administrator (the branding reader) and a separate member (the category reader), runs the
// selected cases and writes attempt.json for the Engine-log check.
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {ids,expected,exercise} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
// Every plaintext credential the Engine hands out is redacted from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function send(path,{key,as,method='GET',body}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 return res;
}
async function call(path,options={}) {
 const res=await send(path,options);
 const body=await res.json().catch(()=>null);
 collect(body);
 return {status:res.status,body};
}
async function api(path,options={}) {
 const {status,body}=await call(path,options);
 if(status<200||status>299) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+status+' '+(body?.code??''));
 return body;
}
async function asset(path,options={}) {
 const res=await send(path,options);
 const bytes=Buffer.from(await res.arrayBuffer());
 return {status:res.status,type:res.headers.get('content-type'),bytes:bytes.length,
  sha256:res.ok?createHash('sha256').update(bytes).digest('hex'):null,png:bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'};
}
async function invite(owner,label,role) {
 const user=await api('/v1/identity/users',{key:owner,method:'POST',body:{email:label+'@example.test',display_name:label,role,invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
 return user;
}
const issue=(owner,id,name)=>api('/v1/identity/api-keys',{key:owner,method:'POST',body:{owner_kind:'user',owner_id:id,name,expires_at:new Date(Date.now()+3600000).toISOString()}}).then(row=>row.plaintext_key);
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14488-owner@example.test',tenant_name:'Synthetic QA14488 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // Three separate people: the owner writes fixtures, an invited administrator and an invited member read back.
 const admin=await invite(boot.api_key,'qa14488-branding-reader','admin');
 const reader=await invite(boot.api_key,'qa14488-category-reader','member');
 const keys={
  // The bootstrap credential is not a person's key; the owner acts through a key of their own.
  writer:await issue(boot.api_key,boot.user_id,'Synthetic fixture writer'),
  admin:await issue(boot.api_key,admin.id,'Independent branding reader'),
  reader:await issue(boot.api_key,reader.id,'Independent category reader'),
 };
 const principals={writer:boot.user_id,admin:admin.id,reader:reader.id};
 const credential=options=>{const key=keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key};};
 const ports={call:(path,options={})=>call(path,credential(options)),asset:(path,options={})=>asset(path,credential(options))};
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {row=await exercise(index,ports);}
  catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals=principals;
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
save('attempt.json',{started,finished:new Date().toISOString(),http,executions:[],attempts,verdict_before_log_check:status});
