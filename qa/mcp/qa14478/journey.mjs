import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Client} from '../../exploratory/mcp-member-task/client.mjs';
import {ids,expected,exercise} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
async function api(path,{key,as,method='GET',body,raw=false}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 if(raw) return {status:res.status,result};
 assert.ok(res.ok,method+' '+path+' HTTP '+res.status+' '+(result?.code??''));return result;
}
let owner;
async function credential(owner_id,name,scopes) {
 const result=await api('/v1/identity/api-keys',{key:owner,method:'POST',body:{owner_kind:'user',owner_id,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+3600000).toISOString()}});
 secrets.push(result.plaintext_key);return result.plaintext_key;
}
async function identity(name,role) {
 const user=await api('/v1/identity/users',{key:owner,method:'POST',body:{email:name+'@example.test',display_name:name,role,invite:{}}});
 secrets.push(user.invite.plaintext_token);
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
 return user;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14478-owner@example.test',tenant_name:'Synthetic QA14478 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 owner=boot.api_key;secrets.push(owner);
 // Three separate people: the fixture writer (owner), the MCP app administrator and the independent HTTP administrator.
 const appAdmin=await identity('qa14478-app-admin','admin');
 const auditor=await identity('qa14478-http-administrator','admin');
 const keys={
  writer:await credential(boot.user_id,'Fixture administrator'),
  admin:await credential(auditor.id,'Independent HTTP administrator'),
  appAdmin:await credential(appAdmin.id,'MCP app administrator',['*','mcp:authoring','mcp:admin']),
 };
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {
   const client=new Client(env.QA_BASE,'QA14478 MCP app administrator',keys.appAdmin,{push:entry=>http.push({method:'POST',path:'/mcp',status:entry.http})});
   await client.initialize();await client.refresh();
   row=await exercise(index,{
    // Every request names its principal; there is no default person.
    request:(path,options={})=>{assert.ok(keys[options.as],'unknown HTTP principal '+options.as);return api(path,{...options,key:keys[options.as]});},
    mcp:async(name,args)=>{const reply=await client.call(name,args,{includeProtocolStatus:true});assert.equal(reply.protocol_error,false,name+' protocol error');assert.notEqual(reply.ok,false,name+' failed');return reply.data??reply;},
   });
  } catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals={mcp:appAdmin.id,http:auditor.id,writer:boot.user_id};
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
save('attempt.json',{started,finished:new Date().toISOString(),http,attempts,verdict_before_log_check:status});
