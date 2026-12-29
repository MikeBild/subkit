// QA-14508: opens the local workspace's owner session with the launch secret, invites two independent members with
// API keys of their own (the operator who manages the destination and its rule, and the reader who reopens every
// result), runs the selected cases and writes attempt.json.
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const redact=text=>secrets.reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),text);
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,redact(JSON.stringify(value,null,1))+'\n');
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
let started=null,setup=[];
try {
 // The workspace owner's session, opened with the launcher's one-time launch secret.
 const launch=readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim();
 secrets.push(launch);
 const local=await call('/v1/identity/local-session',{method:'POST',as:'owner',headers:{'x-subkit-launch-secret':launch},
  body:{device_id:randomUUID(),device_label:'Synthetic QA14508 workspace',owner:{name:'Synthetic workspace owner'}}});
 if(!local.res.ok) throw new Error('POST /v1/identity/local-session HTTP '+local.res.status);
 const cookie=local.res.headers.getSetCookie().find(value=>value.startsWith('subkit_session='))?.split(';',1)[0]??local.res.headers.getSetCookie()[0]?.split(';',1)[0];
 if(!cookie) throw new Error('POST /v1/identity/local-session without a session cookie');
 secrets.push(cookie.slice(cookie.indexOf('=')+1));
 const prefix='/cockpit/i/'+local.result.installation_id+'/api';
 const session={cookie,origin:env.QA_BASE};
 const {csrf_token}=await api(prefix+'/v1/cockpit/bootstrap',{as:'owner',headers:session});
 const owner={...session,'x-subkit-csrf':csrf_token};
 // Two independent members, each with their own key.
 const member=async(label,display_name)=>{
  const person=await api(prefix+'/v1/identity/users',{as:'owner',method:'POST',headers:owner,body:{email:label+'@example.test',display_name,role:'member',invite:{}}});
  await api('/v1/identity/invites/redeem',{method:'POST',body:{token:person.invite.plaintext_token}});
  const key=await api(prefix+'/v1/identity/api-keys',{as:'owner',method:'POST',headers:owner,body:{owner_kind:'user',owner_id:person.id,name:display_name+' key',expires_at:new Date(Date.now()+3600000).toISOString()}});
  return {id:person.id,key:key.plaintext_key};
 };
 const operator=await member('qa14508-operator','Synthetic destination operator');
 const reader=await member('qa14508-reader','Synthetic independent reader');
 if(operator.id===reader.id) throw new Error('the two members share one identity');
 const keys={operator:operator.key,reader:reader.key};
 const principals={operator:operator.id,reader:reader.id};
 // Setup ends here: the Engine-log check covers the judged cases, from this instant on.
 await new Promise(resolve=>setTimeout(resolve,50));
 setup=http.splice(0);
 started=new Date().toISOString();
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  const ports={
   request:async(path,options={})=>{
    const key=keys[options.as];
    if(!key) throw new Error('unknown HTTP principal '+options.as);
    const {res,result}=await call(path,{...options,key});
    return {status:res.status,body:result};
   },
  };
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
save('setup.json',{session_and_identity_requests:setup});
save('attempt.json',{started,finished:new Date().toISOString(),http,executions:[],attempts,verdict_before_log_check:status});
