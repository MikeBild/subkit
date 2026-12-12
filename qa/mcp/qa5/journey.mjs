import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Client} from '../../exploratory/mcp-member-task/client.mjs';
import {ids,expected,exercise} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
async function api(path,{key,method='GET',body,binary=false}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=binary?Buffer.from(await res.arrayBuffer()):await res.json();
 http.push({method,path:path.split('?')[0],status:res.status});
 assert.ok(res.ok,method+' '+path+' HTTP '+res.status+' '+(result?.code??''));return result;
}
let admin;
async function credential(owner_id,name,scopes) {
 const result=await api('/v1/identity/api-keys',{key:admin,method:'POST',body:{owner_kind:'user',owner_id,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+3600000).toISOString()}});
 secrets.push(result.plaintext_key);return result.plaintext_key;
}
async function identity(name,role='member') {
 const user=await api('/v1/identity/users',{key:admin,method:'POST',body:{email:name+'@example.test',display_name:name,role,invite:{}}});
 secrets.push(user.invite.plaintext_token);
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
 return user;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa5-owner@example.test',tenant_name:'Synthetic QA5 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 admin=boot.api_key;secrets.push(admin);
 const member=await identity('qa5-member');
 const integrationReader=selected.some(id=>ids.slice(2).includes(id))?await identity('qa5-integration-reader'):member;
 const integrationKey=await credential(integrationReader.id,'Integration HTTP reader');
 const adminWriter=await credential(boot.user_id,'Fixture administrator');
 const memberWriter=await credential(member.id,'Member writer');
 const reader=await credential(member.id,'Independent HTTP reader');
 const key=await credential(member.id,'MCP author',['*','mcp:authoring']);
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {
   const writer=index===1?memberWriter:adminWriter;
   const client=new Client(env.QA_BASE,'QA5 MCP author',key,{push:entry=>http.push({method:'POST',path:'/mcp',status:entry.http})});
   await client.initialize();await client.refresh();
   row=await exercise(index,{
    request:(path,options={})=>api(path,{...options,key:options.writer?writer:index>=2?integrationKey:reader}),
    mcp:async(name,args)=>{const reply=await client.call(name,args,{includeProtocolStatus:true});assert.equal(reply.protocol_error,false,name+' protocol error');assert.notEqual(reply.ok,false,name+' failed');return reply.data??reply;},
   });
  } catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals={mcp:member.id,http:index>=2?integrationReader.id:member.id};
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
save('attempt.json',{started,finished:new Date().toISOString(),http,attempts,verdict_before_log_check:status});
