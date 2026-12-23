import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Client} from '../../exploratory/mcp-member-task/client.mjs';
import {allowWorkspaceEgressWithKey} from '../../lib/workspace-egress.mjs';
import {ids,expected,exercise,httpPrincipal,mcpPrincipal,auditPrincipal} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
async function api(path,{key,as,method='GET',body}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 assert.ok(res.ok,method+' '+path+' HTTP '+res.status+' '+(result?.code??''));return result;
}
// Raw bytes of a download, so a byte count is not a character count.
async function bytes(path,{key,as}) {
 const res=await fetch(env.QA_BASE+path,{signal:AbortSignal.timeout(30000),headers:{authorization:'Bearer '+key}});
 const body=new Uint8Array(await res.arrayBuffer());
 http.push({method:'GET',path,as,status:res.status});
 assert.ok(res.ok,'GET '+path+' HTTP '+res.status);return body;
}
async function recorded(work) {
 const original=globalThis.fetch;
 globalThis.fetch=async(input,init={})=>{
  const res=await original(input,init);
  http.push({method:init.method??'GET',path:new URL(String(input)).pathname,as:'writer',status:res.status});return res;
 };
 try {return await work();} finally {globalThis.fetch=original;}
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
// The MCP resource picker, all pages.
async function picker(client) {
 const items=[];let cursor;
 do {
  const page=await client.rpc('resources/list',cursor?{cursor}:{});
  items.push(...(page.resources??[]));cursor=page.nextCursor;
  assert.ok(items.length<=1000,'resource picker exceeds 1000 items');
 } while(cursor);
 return items;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14490-owner@example.test',tenant_name:'Synthetic QA14490 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 owner=boot.api_key;secrets.push(owner);
 // A new workspace asks before any file leaves SubKit (Egress rule); the owner allows workspace egress as fixture setup.
 // The shared helper's requests are recorded like every other call, so the Engine request-log check still sees them.
 await recorded(()=>allowWorkspaceEgressWithKey(env.QA_BASE,owner));
 // Separate people: the fixture writer (owner), the MCP workspace member, the independent HTTP member reader and,
 // because members cannot read the audit log, an independent auditor.
 const people={
  member:await identity('qa14490-member','member'),
  reader:await identity('qa14490-http-reader','member'),
  auditor:await identity('qa14490-auditor','admin'),
 };
 const keys={
  writer:await credential(boot.user_id,'Fixture administrator'),
  reader:await credential(people.reader.id,'Independent HTTP member reader'),
  auditor:await credential(people.auditor.id,'Independent auditor'),
  member:await credential(people.member.id,'MCP workspace member',['*','mcp:authoring']),
 };
 const persona='QA14490 MCP workspace member';
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {
   const client=await connect(persona,keys[mcpPrincipal]);
   // 'same' uses the case's open session; 'fresh' opens a new session of the same member for every read.
   const session=async name=>name==='fresh'?connect(persona+' (reopened)',keys[mcpPrincipal]):client;
   // Every request names its principal; there is no default person.
   const principal=as=>{assert.ok(keys[as],'unknown HTTP principal '+as);return keys[as];};
   row=await exercise(index,{
    request:(path,options={})=>api(path,{...options,key:principal(options.as)}),
    download:(path,options={})=>bytes(path,{...options,key:principal(options.as)}),
    resources:async name=>picker(await session(name)),
    read:async(name,uri)=>(await (await session(name)).rpc('resources/read',{uri})).contents?.[0]??{},
    member:people[mcpPrincipal].id,
   });
  } catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals={mcp:people[mcpPrincipal].id,http:people[httpPrincipal].id,audit:people[auditPrincipal].id,writer:boot.user_id};
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
save('attempt.json',{started,finished:new Date().toISOString(),http,attempts,verdict_before_log_check:status});
