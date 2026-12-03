import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const {QA_BASE:base,QA_OUTPUT:out,QA_CHAT_CLI:cli,QA_CHAT_ENGINE_CONTAINER:engine}=process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
assert.equal(JSON.parse(readFileSync(join(out,'isolation.json'))).engine_network_internal,true);
const report={started:new Date().toISOString(),goal:'Install a Google Chat space as its admin and independently verify the installer identity link.',http:[]};
let ownerKey;
async function api(path,{method='GET',input,expected=200,key=ownerKey}={}){
  const response=await fetch(base+path,{method,headers:{
    ...(key&&{Authorization:'Bearer '+key}),...(input&&{'Content-Type':'application/json'})},
    body:input&&JSON.stringify(input),signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  report.http.push({path,method,status:response.status,code:data.code??null});
  if(expected!==null)assert.equal(response.status,expected,path+' '+(data.code??''));
  return {status:response.status,data};
}
async function readback(){
  const spaces=await api('/v1/chat/workspaces');
  const identities=await api('/v1/chat/identities');
  return {spaces:spaces.data.items,identities:identities.data.items};
}
try{
  const {data:bootstrap}=await api('/v1/bootstrap/complete',{method:'POST',input:{
    token:process.env.SUBKIT_BOOTSTRAP_KEY,admin_email:'chat-owner@example.test',tenant_name:'Synthetic Chat Operations',
    llm_provider:'mock',llm_api_key:'mock'}});
  ownerKey=bootstrap.api_key;
  const {data:userKey}=await api('/v1/identity/api-keys',{method:'POST',expected:201,input:{
    owner_kind:'user',owner_id:bootstrap.user_id,name:'Synthetic external chat owner'}});
  ownerKey=userKey.plaintext_key;
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},
    publicKeyEncoding:{type:'spki',format:'pem'}});
  for(const [field,value] of Object.entries({project_id:'synthetic-chat-operations',client_email:'chat-app@example.test',
    private_key:privateKey,audience:'synthetic-chat-audience'})){
    await api('/v1/settings/platform.googlechat.'+field,{method:'PUT',input:{value,force:true}});
  }
  const {data:saved}=await api('/v1/settings');
  assert.match(engine,/^[a-f0-9]{64}$/);
  execFileSync('docker',['restart','--time','15',engine],{stdio:'ignore',timeout:35000});
  let ready=false;
  for(let attempt=0;attempt<60&&!ready;attempt++){
    ready=await fetch(base+'/ready',{signal:AbortSignal.timeout(1500)}).then(r=>r.ok).catch(()=>false);
    if(!ready)await delay(750);
  }
  assert.ok(ready);
  const {data:active}=await api('/v1/settings');
  report.config={savedRevision:saved.saved_revision,activeRevision:active.active_revision,
    pendingBefore:saved.pending_restart_fields,pendingAfter:active.pending_restart_fields};
  assert.equal(active.active_revision,saved.saved_revision);
  const space='spaces/QA'+randomUUID().replaceAll('-','').slice(0,12);
  const person='users/109876543210123456789';
  report.before=await readback();
  const pending=await api('/v1/chat/spaces/pending',{expected:null});
  report.pending={status:pending.status,items:pending.data.items?.length};
  const args=['chat','install-space','google_chat',space,'--as',person,'--json'];
  const command=spawnSync(cli,args,{encoding:'utf8',timeout:20000,
    env:{PATH:process.env.PATH,HOME:process.env.QA_RUNTIME,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:ownerKey,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}});
  report.cli={args,exit:command.status,stdout:command.stdout,stderr:command.stderr};
  report.afterCli=await readback();
  if(command.status!==0){
    const result=await api('/v1/chat/workspaces',{method:'POST',expected:null,input:{
      platform:'google_chat',workspace_id:space,installer_platform_user_id:person}});
    report.normalInstall={status:result.status,code:result.data.code,message:result.data.message};
    report.afterInstall=await readback();
  }
  const installed=report.afterCli.spaces.find(row=>row.workspace_id===space);
  if(!installed){
    const link=await api('/v1/chat/identities',{method:'POST',expected:null,input:{
      platform:'google_chat',workspace_id:space,platform_user_id:person,user_id:bootstrap.user_id}});
    report.normalLink={status:link.status,code:link.data.code,message:link.data.message};
    report.afterLink=await readback();
  }
  report.setup={workspaceVerified:report.afterCli.spaces.some(row=>row.workspace_id===space),
    installerLinkVerified:report.afterCli.identities.some(row=>row.workspace_id===space&&row.platform_user_id===person&&row.user_id===bootstrap.user_id)};
  report.providerBoundary='No Google-issued event credentials or Google-owned test space available. Release hydration hardcodes Google JWKS, token endpoint, and Chat API. No inbound event was manufactured.';
  report.handoff={first:'unverified',sameThread:'unverified',new:'unverified'};
  report.conclusion=report.setup.workspaceVerified&&report.setup.installerLinkVerified?'passed':'blocked';
}catch(error){
  report.conclusion='inconclusive';
  report.diagnostic=String(error.message).split('\n').slice(0,8).join('\n');
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
}
