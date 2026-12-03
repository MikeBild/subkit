import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const {QA_BASE:base,QA_FIXTURE_BASE:receiver,SUBKIT_API_KEY:key,QA_RUNTIME:runtime}=process.env;
const report={release:process.env.QA_RELEASE_TAG,goal:'google-chat-diagnose-disabled-api-and-retest-same-connector',steps:[]};
let stage='initial';
async function request(origin,path,method='GET',body){
  const response=await fetch(origin+path,{
    method,headers:{...(origin===base&&{authorization:'Bearer '+key}),
      ...(body!==undefined&&{'content-type':'application/json'})},
    ...(body!==undefined&&{body:JSON.stringify(body)}),signal:AbortSignal.timeout(12000),
  });
  const json=await response.json().catch(()=>null);
  return {status:response.status,data:json};
}
const api=(path,method,body)=>request(base,path,method,body);
const fixture=(path='/_state',method)=>request(receiver,path,method);
try{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  assert.equal(new URL(receiver).hostname,'127.0.0.1');
  for(let i=0;i<15;i++){
    if((await api('/v1/settings/egress.mode')).data.value==='permissive')break;
    if(i===14)throw Error('Fixture egress did not settle');
    await delay(1000);
  }
  stage='verify-shipped-probe-contract';
  const slug='/v1/connector-templates/google-chat';
  const templates=(await api('/v1/connector-templates')).data;
  const catalog=Array.isArray(templates)?templates:templates.items??templates.templates;
  const template=catalog.find(item=>item.slug==='google-chat');
  const recipes=(await api(slug+'/recipes')).data.recipes;
  assert.equal(recipes.length,0);
  report.catalog={slug:template.slug,shipped_auth:template.auth_type,recipes:recipes.length};
  stage='configure-local-synthetic-probe';
  const created=await api('/v1/connectors','POST',{
    slug:'google-chat',name:'Synthetic Google Chat diagnostic',driver:'http',template_slug:'google-chat',
    auth_type:'bearer',environment:'dev',base_url:'http://fixture:8081/v1',
    config:{probe_endpoint:{method:'GET',path:'/spaces',expected_status:[200,299]}},
  });
  assert.equal(created.status,201);
  const id=created.data.id;
  const test='/v1/connectors/'+id+'/test';
  const saved=await api('/v1/connectors/'+id+'/credentials','POST',{
    mode:'bearer',token:'synthetic-chat-qa-bearer-value',
  });
  assert.equal(saved.status,201);
  stage='test-disabled-api';
  const disabled=await api(test,'POST');
  report.steps.push({stage,path:test,response:disabled,fixture:(await fixture()).data});
  assert.equal(disabled.status,200);
  assert.equal(disabled.data.ok,false);
  assert.equal(disabled.data.status,403);
  assert.equal(disabled.data.error_code,'remote_api_disabled');
  assert.equal(disabled.data.provider_action_url,'https://console.cloud.google.com/apis/library/chat.googleapis.com');
  stage='enable-synthetic-service-and-recheck';
  assert.equal((await fixture('/_enable','POST')).status,200);
  const recovered=await api(test,'POST');
  const after=(await fixture()).data;
  report.steps.push({stage,path:test,response:recovered,fixture:after});
  assert.equal(recovered.status,200);
  assert.equal(recovered.data.ok,true);
  assert.equal(recovered.data.status,200);
  assert.equal(recovered.data.error_code,undefined);
  assert.deepEqual(after.journal.map(r=>[r.method,r.path,r.authenticated,r.status]),[
    ['GET','/v1/spaces',true,403],['GET','/v1/spaces',true,200],
  ]);
  assert.deepEqual(after.journal[1].response.spaces,after.spaces);
  report.result='passed';
}catch(error){
  report.result='incomplete';
  report.interruption={stage,reason:String(error.message).split('\n').slice(0,8).join('\n')};
  process.exitCode=1;
}finally{
  writeFileSync(runtime+'/evidence/google-chat-probe.json',JSON.stringify(report,null,2)+'\n');
}
