import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import { PIN } from '../../release-pin.mjs';

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const output=process.env.QA_VAULT_BUSINESS_OUTPUT;
const sensitive=[readFileSync('bootstrap-token','utf8')];
const marker=()=>{
  const value=randomBytes(24).toString('hex');
  sensitive.push(value);
  return value;
};
const expected=JSON.parse(readFileSync(new URL('./expected.json',import.meta.url)));
const observations={release:PIN.tag,expected,trials:[],http:[],started:new Date().toISOString()};
async function api(method,path,key,payload,status=200){
  const response=await fetch(new URL(path,base),{method,signal:AbortSignal.timeout(20000),headers:{
    'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{}),
  },body:payload===undefined?undefined:JSON.stringify(payload)});
  const data=await response.json();
  observations.http.push({at:new Date().toISOString(),method,route:new URL(path,base).pathname,status:response.status,reason:data?.code??null,execution_id:null});
  assert.equal(response.status,status,method+' '+path+' '+(data?.code??''));
  return data;
}
let browser;
try{
  const boot=await api('POST','/v1/bootstrap/complete',null,{token:sensitive[0],admin_email:'qa-alpha@example.test',
    tenant_name:'Concurrent Vault audit fixture',llm_provider:'mock',llm_api_key:'mock'});
  sensitive.push(boot.api_key);
  const invited=await api('POST','/v1/identity/users',boot.api_key,{email:'qa-beta@example.test',
    display_name:'Beta operator',role:'admin',invite:{}},201);
  sensitive.push(invited.invite.plaintext_token);
  const beta=await api('POST','/v1/identity/invites/redeem',null,{token:invited.invite.plaintext_token});
  sensitive.push(beta.api_key);
  const operators=await Promise.all([boot.api_key,beta.api_key].map(async key=>{
    const identity=await api('GET','/v1/identity/whoami',key);
    assert.equal(identity.role_name,'admin');
    return {key,id:identity.id};
  }));
  for(let attempt=1;attempt<=5;attempt++){
    const item=await api('POST','/v1/vault',boot.api_key,{name:'concurrent-rotation-'+attempt,
      scope:'workspace',kind:'secret',environment:'dev',token:marker()},201);
    const path='/v1/vault/'+item.id;
    const replacements=operators.map(()=>marker());
    const responses=await Promise.all(operators.map((operator,index)=>api('PATCH',path,operator.key,{token:replacements[index]})));
    const itemAfter=await api('GET',path,boot.api_key);
    const audit=await api('GET','/v1/audit-log?resource_id='+item.id,boot.api_key);
    const activity=await api('GET',path+'/activity',boot.api_key);
    const rotated=audit.items.filter(event=>event.action==='vault.item.rotated');
    const details=await Promise.all(rotated.map(event=>api('GET','/v1/audit-log/'+event.id,boot.api_key)));
    const events=details.map(event=>({id:event.id,action:event.action,actor:operators.findIndex(operator=>operator.id===event.actor_id),
      version:activity.items.find(entry=>entry.id===event.id)?.metadata?.version,auditVersion:event.details?.version??null,resourceMatches:event.resource_id===item.id,trace:event.trace_id}));
    const trial={itemId:item.id,initial:item.version,updateResponses:responses.map(response=>response.version),
      reopenedVersion:itemAfter.version,events,activityCount:activity.items?.length};
    observations.trials.push(trial);
    trial.complete=itemAfter.version===item.version+2 && JSON.stringify(events.map(event=>event.actor).sort())==='[0,1]' &&
      events.every(event=>event.resourceMatches&&Number.isInteger(event.version));
    trial.distinctVersions=JSON.stringify(events.map(event=>event.version).sort((a,b)=>a-b))===
      JSON.stringify([item.version+1,item.version+2]);
  }
  observations.verdict=observations.trials.filter(trial=>!trial.complete||!trial.distinctVersions).length>=2?'failed':
    observations.trials.every(trial=>trial.complete&&trial.distinctVersions)?'passed':'inconclusive';
  const sample=observations.trials.find(trial=>!trial.distinctVersions)??observations.trials[0];
  if(sample){
    try{
      const browserKey=await api('POST','/v1/identity/api-keys',boot.api_key,{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic audit viewer'},201);
      sensitive.push(browserKey.plaintext_key);
      const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
      browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??'/usr/bin/chromium'});
      const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
      await page.goto(base.origin);
      await page.getByTestId('auth-provider-api-key').click();
      const field=page.locator('input[name=api_key]');
      await field.fill(browserKey.plaintext_key);
      await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
      await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
      const skip=page.getByTestId('setup-skip').filter({visible:true});
      const nav=page.getByTestId('nav-workflows').filter({visible:true});
      await nav.or(skip).first().waitFor();
      if(await skip.isVisible())await skip.click();
      await page.goto(new URL('/cockpit/audit?resource_type=vault_item&resource_id='+sample.itemId,base).href);
      await page.getByTestId('audit-timeline-event').first().waitFor({timeout:8000});
      const readback=await page.goto(new URL('/v1/vault/'+sample.itemId+'/activity',base).href);
      assert.equal(readback.status(),200);
      const browserActivity=await readback.json();
      const versions=browserActivity.items.filter(entry=>entry.action==='vault.item.rotated').map(entry=>entry.metadata.version);
      assert.deepEqual(versions,sample.events.map(entry=>entry.version));
      await page.screenshot({path:output+'/audit-screen.png',mask:[page.getByText(/@example\.test/).filter({visible:true})]});
    }catch(error){observations.screenshot_error=error.message.split('\n')[0];}
  }
}catch(error){
  observations.verdict='inconclusive';
  observations.diagnostic=error.message;
  process.exitCode=1;
}finally{
  await browser?.close();
  observations.finished=new Date().toISOString();
  const engine=readFileSync('engine.private.log','utf8').split('\n').flatMap(line=>{
    try{
      const entry=JSON.parse(line);
      if(entry.module!=='http'||entry.action!=='request.completed')return [];
      return [{timestamp:entry.timestamp??entry.ts??entry.time,route:entry.path,method:entry.method,status:entry.status,execution_id:entry.execution_id??null}];
    }catch{return [];}
  }).filter(entry=>entry.route?.startsWith('/v1/')&&entry.timestamp);
  const received=new Map();
  for(const entry of engine){
    const instant=new Date(entry.timestamp);
    if(instant<new Date(observations.started)||instant>new Date(observations.finished))continue;
    const key=JSON.stringify([entry.method,entry.route,entry.status]);
    received.set(key,(received.get(key)??0)+1);
  }
  observations.engineMatches=observations.http.every(entry=>{
    const key=JSON.stringify([entry.method,entry.route,entry.status]);
    const count=received.get(key)??0;
    received.set(key,count-1);
    return count>0;
  });
  if(!observations.engineMatches||observations.screenshot_error){
    observations.productVerdict=observations.verdict;
    observations.verdict='inconclusive';
  }
  writeFileSync(output+'/engine-http.jsonl',engine.map(entry=>JSON.stringify(entry)).join('\n')+'\n');
  const record=sensitive.reduce((text,value)=>text.replaceAll(value,'[redacted]'),JSON.stringify(observations,null,2));
  writeFileSync(output+'/observations.json',record+'\n');
}
