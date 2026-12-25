import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Client} from '../../exploratory/mcp-member-task/client.mjs';
import {ids,expected,exercise,readerPrincipal} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
async function api(path,{key,as,method='GET',body,traced=false}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 assert.ok(res.ok,method+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 // The trace the Engine published for this request (x-trace-id response header).
 return traced?{body:result,trace:res.headers.get('x-trace-id')}:result;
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
async function connect(persona,key) {
 const client=new Client(env.QA_BASE,persona,key,{push:entry=>http.push({method:'POST',path:'/mcp',status:entry.http})});
 await client.initialize();await client.refresh();return client;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14496-owner@example.test',tenant_name:'Synthetic QA14496 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 owner=boot.api_key;secrets.push(owner);
 // Separate people: the MCP caller, the independent HTTP reader and two editors. The owner only creates them.
 // The built-in member role has no audit:read, so every person has the admin role.
 const people={
  mcp:await identity('qa14496-mcp-caller','admin'),
  [readerPrincipal]:await identity('qa14496-http-reader','admin'),
  editorA:await identity('qa14496-editor-a','admin'),
  editorB:await identity('qa14496-editor-b','admin'),
 };
 const keys={
  mcp:await credential(people.mcp.id,'MCP workspace caller',['*','mcp:authoring']),
  [readerPrincipal]:await credential(people[readerPrincipal].id,'Independent HTTP reader'),
  editorA:await credential(people.editorA.id,'Editor A'),
  editorB:await credential(people.editorB.id,'Editor B'),
 };
 const persona='QA14496 MCP workspace caller';
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {
   const client=await connect(persona,keys.mcp);
   // Every request names its principal; there is no default person.
   const principal=as=>{assert.ok(keys[as]&&as!=='mcp','unknown HTTP principal '+as);return keys[as];};
   row=await exercise(index,{
    request:(path,options={})=>api(path,{...options,key:principal(options.as)}),
    call:async(tool,args)=>{
     const payload=await client.call(tool,args,{includeProtocolStatus:true});
     assert.equal(payload.protocol_error,false,tool+' returned a protocol error: '+JSON.stringify(payload).slice(0,300));
     assert.notEqual(payload.ok,false,tool+' refused: '+JSON.stringify(payload.data??payload).slice(0,300));
     return payload.data??payload;
    },
    pause:ms=>sleep(ms),
   });
  } catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals={mcp:people.mcp.id,http:people[readerPrincipal].id,editorA:people.editorA.id,editorB:people.editorB.id,owner:boot.user_id};
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
// The journeys start no runs, so no execution is claimed for the Engine-log check.
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,verdict_before_log_check:status});
