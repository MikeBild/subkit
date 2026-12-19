// QA-14474: bootstraps a server-mode Engine, creates a fixture writer and a separate administrator
// (the auditor), runs the selected audit cases and writes attempt.json for the Engine-log check.
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {ids,expected,exercise,judge} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
async function api(path,{key,as,method='GET',body}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 if(!res.ok) throw new Error(method+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 if(result?.execution_id) executions.push(result.execution_id);
 return result;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14474-owner@example.test',tenant_name:'Synthetic QA14474 audit workspace',llm_provider:'mock',llm_api_key:'mock'}});
 secrets.push(boot.api_key);
 const issue=async(owner_id,name)=>{const key=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id,name,expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;secrets.push(key);return key;};
 // The auditor is a separate administrator: an invited person with their own key, never the writer.
 const auditor=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:'qa14474-auditor@example.test',display_name:'Synthetic auditor',role:'admin',invite:{}}});
 secrets.push(auditor.invite.plaintext_token);
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:auditor.invite.plaintext_token}});
 const keys={writer:await issue(boot.user_id,'Synthetic fixture writer'),auditor:await issue(auditor.id,'Synthetic audit reader')};
 const principals={writer:boot.user_id,auditor:auditor.id};
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {
   const observation=await exercise(index,{
    request:(path,options={})=>{if(!keys[options.as]) throw new Error('unknown HTTP principal '+options.as);return api(path,{...options,key:keys[options.as]});},
    wait:ms=>delay(ms),
   });
   row=judge(index,observation);
  } catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals=principals;
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,verdict_before_log_check:status});
