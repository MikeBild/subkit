import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {exercise,ids} from './exercise.mjs';
const env=process.env, started=new Date().toISOString(),http=[],secrets=[env.QA_BOOTSTRAP_KEY];
const safe=value=>secrets.filter(Boolean).reduce((s,key)=>s.replaceAll(key,'[redacted]'),String(value));
let writer,reader;
async function request(path,method='GET',body,key=method==='GET'?reader:writer){
 const response=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json();http.push({method,path:new URL(path,env.QA_BASE).pathname,status:response.status});return {status:response.status,data};
}
const selected=(env.QA_ONLY??'').split(',').filter(id=>ids.includes(id));
if(!selected.length)throw new Error('QA_ONLY must select a QA-3 journey');
let setupError;
try{
 const boot=await request('/v1/bootstrap/complete','POST',{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa-owner@example.test',tenant_name:'QA catalog audit',llm_provider:'mock',llm_api_key:'mock'});
 if(boot.status!==200)throw new Error('Bootstrap HTTP '+boot.status);
 writer=boot.data.api_key;secrets.push(writer);
 const author=await request('/v1/identity/api-keys','POST',{owner_kind:'user',owner_id:boot.data.user_id,name:'Journey author'});
 if(author.status!==201)throw new Error('Author key HTTP '+author.status);
 writer=author.data.plaintext_key;secrets.push(writer);
 const user=await request('/v1/identity/users','POST',{email:'qa-reader@example.test',display_name:'Independent reader',role:'admin',invite:{}});
 if(user.status!==201)throw new Error('Reader creation HTTP '+user.status);
 const redeemed=await request('/v1/identity/invites/redeem','POST',{token:user.data.invite.plaintext_token});
 if(redeemed.status!==200)throw new Error('Reader invite HTTP '+redeemed.status);
 const issued=await request('/v1/identity/api-keys','POST',{owner_kind:'user',owner_id:user.data.id,name:'Independent readback'});
 if(issued.status!==201)throw new Error('Reader key HTTP '+issued.status);
 reader=issued.data.plaintext_key;secrets.push(reader);
}catch(error){setupError=safe(error.message);}
const attempts=[];
for(const id of selected){
 let row;
 try{
  if(setupError)row={status:'blocked',reason:setupError};
  else row=await exercise(id,{request,readExport:()=>readFileSync(env.QA_RESULTS+'/audit-export.ndjson','utf8'),cli:args=>{
   const from=new Date().toISOString();
   const result=spawnSync(env.QA_CLI,args.map(x=>x.replace('{export}',env.QA_RESULTS+'/audit-export.ndjson')),{encoding:'utf8',timeout:60000,env:{PATH:env.PATH,HOME:env.QA_RUNTIME+'/cli-home',SUBKIT_ENGINE_URL:env.QA_BASE,SUBKIT_API_KEY:reader,NO_UPDATE_CHECK:'1',NO_COLOR:'1'}});
   if(result.error)throw result.error;
   for(const line of readFileSync(env.QA_RUNTIME+'/engine.raw','utf8').split('\n')){
    let event;try{event=JSON.parse(line);}catch{continue;}
    if(event.action==='request.completed'&&event.trace_id?.startsWith('cli-')&&event.ts>=from)http.push({method:event.method,path:event.path,status:event.status??event.status_code});
   }
   return {exit:result.status,stdout:safe(result.stdout),stderr:safe(result.stderr)};
  }});
 }catch(error){row={status:['TimeoutError','AbortError'].includes(error.name)||error.code==='ENOENT'?'blocked':'failed',expected:'Journey contract holds through independent readback',actual:safe(error.message),reason:safe(error.message)};}
 attempts.push({id,...row});writeFileSync(env.QA_RESULTS+'/'+id+'.json',JSON.stringify(row,null,2)+'\n');
}
const status=attempts.some(x=>x.status==='failed')?'failed':attempts.some(x=>x.status==='blocked')?'blocked':'passed';
writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify({started,finished:new Date().toISOString(),http,attempts,verdict_before_log_check:status},null,2)+'\n');
