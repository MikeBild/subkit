// QA-14499: bootstraps a server-mode Engine, keeps the bootstrap owner as the fixture writer, invites the
// MCP operator and an independent HTTP reader, runs the selected cases and writes attempt.json for the
// Engine-log check.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Client} from '../../exploratory/mcp-member-task/client.mjs';
import {ids,expected,exercise,awaitPublicOrigin,readerPrincipal,writerPrincipal} from './cases.mjs';
const env=process.env;
const started=new Date().toISOString(),http=[],secrets=[],attempts=[],executions=[];
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
// Every plaintext credential the Engine hands out is redacted from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$|^csrf_token$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function send(path,{key,as,method='GET',body,headers={}}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(30000),headers:{...headers,...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const result=await res.json().catch(()=>null);
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 collect(result);
 return {res,result};
}
async function api(path,options={}) {
 const {res,result}=await send(path,options);
 if(!res.ok) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+res.status+' '+(result?.code??''));
 return result;
}
// Signs a person in through the product's API-key login form and answers the browser session headers.
async function signIn(key) {
 const path='/v1/identity/login/start';
 const choices=await fetch(env.QA_BASE+path,{headers:{accept:'text/html'},signal:AbortSignal.timeout(30000)});
 http.push({method:'GET',path,as:'owner-browser',status:choices.status});
 const html=await choices.text();
 const state=html.match(/login_state=([A-Za-z0-9_.%\-]+)/)?.[1],provider=html.match(/provider=([A-Za-z0-9_.%\-]+)/)?.[1];
 if(!choices.ok||!state||!provider) throw new Error('GET '+path+' HTTP '+choices.status+' without an API-key login form');
 const login=await fetch(env.QA_BASE+path,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),
  body:new URLSearchParams({provider:decodeURIComponent(provider),login_state:decodeURIComponent(state),api_key:key})});
 http.push({method:'POST',path,as:'owner-browser',status:login.status});
 const cookie=login.headers.getSetCookie().find(value=>value.startsWith('subkit_session='))?.split(';',1)[0];
 if(!cookie) throw new Error('POST '+path+' HTTP '+login.status+' without a session cookie');
 secrets.push(cookie.slice('subkit_session='.length));
 const headers={cookie,origin:env.QA_BASE};
 const {csrf_token}=await api('/v1/cockpit/bootstrap',{as:'owner-browser',headers});
 return {...headers,'x-subkit-csrf':csrf_token};
}
let ownerKey;
async function credential(owner_id,name,scopes) {
 const result=await api('/v1/identity/api-keys',{key:ownerKey,as:writerPrincipal,method:'POST',body:{owner_kind:'user',owner_id,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+3600000).toISOString()}});
 return result.plaintext_key;
}
async function identity(name,role) {
 const user=await api('/v1/identity/users',{key:ownerKey,as:writerPrincipal,method:'POST',body:{email:name+'@example.test',display_name:name,role,invite:{}}});
 await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
 return user;
}
async function connect(persona,key) {
 const client=new Client(env.QA_BASE,persona,key,{push:entry=>http.push({method:'POST',path:'/mcp',status:entry.http})});
 await client.initialize();await client.refresh();return client;
}
try {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14499-owner@example.test',tenant_name:'Synthetic QA14499 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // The bootstrap credential is not a person's key; the owner acts through a key of their own.
 ownerKey=(await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic fixture writer',expires_at:new Date(Date.now()+3600000).toISOString()}})).plaintext_key;
 // Approval links name the Engine's public address.
 await api('/v1/settings/server.public_base_url',{key:ownerKey,as:writerPrincipal,method:'PUT',body:{value:env.QA_BASE}});
 // The setting applies on the Engine's next config tick; wait for it before the first MCP call.
 await awaitPublicOrigin({base:env.QA_BASE,pause:sleep,
  resource:async()=>(await send('/.well-known/oauth-protected-resource',{as:'anonymous'})).result?.resource});
 // Separate people: the MCP operator and the independent HTTP reader. The owner only creates them and writes fixtures.
 const operator=await identity('qa14499-mcp-operator','admin');
 const reader=await identity('qa14499-http-reader','admin');
 const keys={
  [writerPrincipal]:ownerKey,
  [readerPrincipal]:await credential(reader.id,'Independent HTTP reader'),
 };
 // The documented admin mode is the credential scope mcp:admin; the product-mode key of the same person has no MCP scope.
 const adminKey=await credential(operator.id,'MCP operator (admin mode)',['*','mcp:authoring','mcp:admin']);
 const productKey=await credential(operator.id,'MCP operator (product mode)');
 const product=await connect('QA14499 MCP operator (product mode)',productKey);
 const discoveryAdmin=await connect('QA14499 MCP operator (admin mode)',adminKey);
 const discovery={admin:discoveryAdmin.tools.map(tool=>tool.name).sort(),product:product.tools.map(tool=>tool.name).sort()};
 const principal=as=>{assert.ok(keys[as],'unknown HTTP principal '+as);return keys[as];};
 let browser;
 for(const [index,id] of ids.entries()) {
  if(!selected.includes(id)) continue;
  let row;
  try {
   const client=await connect('QA14499 MCP operator (admin mode)',adminKey);
   row=await exercise(index,{
    // Every request names its principal; there is no default person.
    request:(path,options={})=>api(path,{...options,key:principal(options.as)}),
    read:async(path,options={})=>{const {res,result}=await send(path,{...options,key:principal(options.as)});return {status:res.status,body:result};},
    session:async(path,options={})=>{browser??=await signIn(ownerKey);return api(path,{...options,as:'owner-browser',headers:browser});},
    call:(tool,args)=>client.call(tool,args,{includeProtocolStatus:true}),
    discovery,
    claim:execution=>{if(!executions.includes(execution)) executions.push(execution);},
    pause:ms=>sleep(ms),
   });
  } catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
  row.principals={mcp:operator.id,http:reader.id,owner:boot.user_id};
  attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
// The Engine log must name exactly the executions claimed here: the one run the MCP call started.
save('attempt.json',{started,finished:new Date().toISOString(),http,executions,attempts,verdict_before_log_check:status});
