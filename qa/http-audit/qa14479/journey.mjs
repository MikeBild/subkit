// QA-14479: bootstraps a server-mode Engine, keeps the bootstrap owner as the fixture writer, invites a
// separate administrator (the auditor), runs the selected audit cases and writes attempt.json for the
// Engine-log check.
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
// Every plaintext credential the Engine hands out is redacted from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function call(path,{key,as,method='GET',body}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 collect(result);
 if(res.ok&&result?.execution_id) executions.push(result.execution_id);
 return {res,result};
}
async function api(path,options={}) {
 const {res,result}=await call(path,options);
 if(!res.ok) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 return result;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14479-owner@example.test',tenant_name:'Synthetic QA14479 audit workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // The auditor is a separate administrator: an invited person with their own key, never the writer.
 const auditor=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:'qa14479-auditor@example.test',display_name:'Synthetic auditor',role:'admin',invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:auditor.invite.plaintext_token}});
 const auditorKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:auditor.id,name:'Synthetic audit reader',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 const ownerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic fixture writer',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 const keys={owner:ownerKey,auditor:auditorKey};
 const principals={owner:boot.user_id,auditor:auditor.id};
 const credential=options=>{const key=options.key??keys[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return {...options,key,as:options.as??'case'};};
 const ports={
  request:(path,options={})=>api(path,credential(options)),
  probe:async(path,options={})=>{const {res,result}=await call(path,credential(options));return {status:res.status,code:result?.code??null};},
  wait:ms=>delay(ms),
 };
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {row=judge(index,await exercise(index,ports));}
  catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals=principals;
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,verdict_before_log_check:status});
