// QA-14503: bootstraps a server-mode Engine, invites one member per journey with two separate keys (writer,
// independent reader), issues a system account key scoped to conversation read/write and runs the selected
// cases. It runs in two phases around a real Engine restart (local.sh restarts the process in between):
//   QA_PHASE=prepare  every selected journey, journey 2 up to the restart; the state goes to $QA_RUNTIME
//   QA_PHASE=resume   journey 2 after the restart ($QA_RESULTS/restart.json), then attempt.json for the
//                     Engine-log check
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {allowWorkspaceEgressWithKey} from '../../lib/workspace-egress.mjs';
import {ids,expected,exercise,beforeRestart,afterRestart,restartCase} from './cases.mjs';
const env=process.env;
const phase=env.QA_PHASE??'prepare';
const stateFile=env.QA_RUNTIME+'/qa14503-state.json';
const state=phase==='resume'?JSON.parse(readFileSync(stateFile,'utf8')):{started:new Date().toISOString(),http:[],secrets:[],attempts:[],keys:null,pending:null};
const {http,secrets,attempts}=state;
const selected=env.QA_ONLY?env.QA_ONLY.split(/[ ,]+/):ids;
const safe=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),JSON.stringify(value));
const save=(name,value)=>writeFileSync(env.QA_RESULTS+'/'+name,safe(value)+'\n');
// Every plaintext credential the Engine hands out is redacted from the receipts.
const collect=value=>{if(value&&typeof value==='object') for(const [field,inner] of Object.entries(value)) {if(/^plaintext_|^api_key$/.test(field)&&typeof inner==='string') secrets.push(inner); else collect(inner);}};
async function call(path,{key,as,method='GET',body,binary=false}={}) {
 const res=await fetch(env.QA_BASE+path,{method,signal:AbortSignal.timeout(60000),headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 http.push({method,path:path.split('?')[0],...(as?{as}:{}),status:res.status});
 if(binary&&res.ok) return {status:res.status,body:Buffer.from(await res.arrayBuffer())};
 const json=await res.json().catch(()=>null);
 collect(json);
 return {status:res.status,body:json};
}
async function api(path,options={}) {
 const {status,body}=await call(path,options);
 if(status<200||status>299) throw new Error((options.method??'GET')+' '+path.split('?')[0]+' HTTP '+status+' '+(body?.code??''));
 return body;
}
// The shared helper's requests are recorded like every other call, so the Engine request-log check still sees them.
async function recorded(work) {
 const original=globalThis.fetch;
 globalThis.fetch=async(input,init={})=>{
  const res=await original(input,init);
  http.push({method:init.method??'GET',path:new URL(String(input)).pathname,as:'owner',status:res.status});return res;
 };
 try {return await work();} finally {globalThis.fetch=original;}
}
const expires=()=>new Date(Date.now()+3600000).toISOString();
const issue=(owner,id,name)=>api('/v1/identity/api-keys',{key:owner,method:'POST',body:{owner_kind:'user',owner_id:id,name,expires_at:expires()}}).then(row=>row.plaintext_key);
async function setup() {
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:env.QA_BOOTSTRAP_KEY,admin_email:'qa14503-owner@example.test',tenant_name:'Synthetic QA14503 workspace',llm_provider:'mock',llm_api_key:'mock'}});
 // A new workspace asks before a file's bytes leave SubKit through an API key (when-subkit-asks.en.md); the
 // documented way to read them without a question is workspace Egress, which the owner allows as fixture setup.
 await recorded(()=>allowWorkspaceEgressWithKey(env.QA_BASE,boot.api_key));
 const system=await api('/v1/identity/system-accounts',{key:boot.api_key,method:'POST',body:{name:'Synthetic dispatch process'}});
 const systemKey=await api('/v1/identity/api-keys',{key:boot.api_key,method:'POST',body:{owner_kind:'system_account',owner_id:system.id,name:'Synthetic composer caller',scopes:['conversation:read','conversation:write'],expires_at:expires()}});
 const keys={owner:boot.api_key,system:systemKey.plaintext_key,members:[],principals:{owner:boot.user?.id??null,system:system.id}};
 // One member per journey keeps every tray and inventory isolated; each has a writer and an independent reader key.
 for(const index of ids.keys()) {
  const user=await api('/v1/identity/users',{key:boot.api_key,method:'POST',body:{email:`qa14503-member-${index+1}@example.test`,display_name:`qa14503-member-${index+1}`,role:'member',invite:{}}});
  await api('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
  keys.members.push({id:user.id,writer:await issue(boot.api_key,user.id,'Synthetic composer session'),reader:await issue(boot.api_key,user.id,'Independent composer readback')});
 }
 const all=[keys.owner,keys.system,...keys.members.flatMap(member=>[member.writer,member.reader])];
 if(new Set(all).size!==all.length) throw new Error('the Engine issued the same key twice');
 return keys;
}
const portsFor=(keys,index)=>{
 const member=keys.members[index];
 const credentials={owner:keys.owner,system:keys.system,writer:member.writer,reader:member.reader};
 return {call:(path,options={})=>{const key=credentials[options.as];if(!key) throw new Error('unknown HTTP principal '+options.as);return call(path,{...options,key});}};
};
const principalsFor=(keys,index)=>({writer:keys.members[index].id,reader:keys.members[index].id,system:keys.principals.system});
const record=(keys,index,row)=>{
 const id=ids[index];
 if(keys) row.principals=principalsFor(keys,index);
 attempts.push({id,...row,evidence:id+'.json'});save(id+'.json',row);
};
try {
 if(phase==='prepare') {
  state.keys=await setup();
  for(const [index,id] of ids.entries()) {
   if(!selected.includes(id)) continue;
   let row;
   try {row=index===restartCase?await beforeRestart(portsFor(state.keys,index)):await exercise(index,portsFor(state.keys,index));}
   catch(error) {row={status:'failed',expected:expected[index],actual:error.message};}
   if(row.status==='restart') state.pending=row.actual; else record(state.keys,index,row);
  }
 } else if(state.pending) {
  // local.sh writes restart.json only after the restarted Engine answers /ready.
  const receipt=env.QA_RESULTS+'/restart.json';
  const restart=existsSync(receipt)?JSON.parse(readFileSync(receipt,'utf8')):null;
  const row=await afterRestart(state.pending,restart,portsFor(state.keys,restartCase));
  if(!restart) {row.status='failed';row.diagnostic='the Engine did not answer /ready again after the restart';}
  state.pending=null;
  record(state.keys,restartCase,row);
 }
} catch(error) {
 for(const [index,id] of ids.entries()) if(selected.includes(id)&&!attempts.some(row=>row.id===id)&&!(phase==='prepare'&&index===restartCase&&state.pending)) attempts.push({id,status:'blocked',expected:expected[index],reason:error.message});
}
if(phase==='prepare') writeFileSync(stateFile,JSON.stringify(state),{mode:0o600});
else {
 const status=attempts.some(row=>row.status==='failed')?'failed':attempts.some(row=>row.status==='blocked')?'blocked':'passed';
 save('attempt.json',{started:state.started,finished:new Date().toISOString(),http,executions:[],attempts,verdict_before_log_check:status});
}
// Tells local.sh whether journey 2 waits for the restart.
if(phase==='prepare'&&state.pending) writeFileSync(env.QA_RUNTIME+'/qa14503-restart-requested','');
