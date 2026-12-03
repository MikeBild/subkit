import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createDecipheriv, createECDH, hkdfSync, randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';

const {QA_BASE, QA_STATE, QA_MODEL_KEY, QA_CHAT_ENGINE_CONTAINER, SUBKIT_BOOTSTRAP_KEY} = process.env;
const output = process.argv[2];
const start = new Date().toISOString();
const source = 'https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/notifications-and-quiet-hours.en.md#L46-L54';
const result = {
  id:'member-daily-browser-push-omits-settled-approval', start, source,
  expected:'No browser push arrives before the daily time. If one of two pending decisions is settled before that time, one push names only the still-open decision through its item ID.',
  status:'inconclusive', http:[],
};
const subscriptionUrl = '/v1/cockpit/push-subscription';
const setupUrl = '/v1/identity/me/setup';
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const delayUntil = at => sleep(Math.max(0,at-Date.now()));
let browser, ownerKey, authorKey;
let stage='verify signed release readiness and receiver setup';

function record(method, path, status, code) {
  result.http.push({at:new Date().toISOString(),method,route:path,status,reason:code??null});
}
async function api(key, method, path, body, expected=200) {
  const response=await fetch(new URL(path,QA_BASE),{
    method,signal:AbortSignal.timeout(12000),
    headers:{...(key && {authorization:'Bearer '+key}),...(body && {'content-type':'application/json'})},
    body:body && JSON.stringify(body),
  });
  const data=await response.json().catch(()=>null);
  record(method,path,response.status,data?.code);
  assert.equal(response.status,expected,method+' '+path+' '+(data?.code??''));
  return data;
}
async function login(key) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.goto(QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(key);
  const form=field.locator('xpath=ancestor::form');
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  record('POST','/v1/identity/login/start',response.status());
  assert.equal(response.status(),302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:3500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}
async function browserHttp(page, method, path, body, expected=200, expectedCode) {
  const receipt=await page.evaluate(async ({method,path,body})=>{
    const bootstrap=await (await fetch('/v1/cockpit/bootstrap')).json();
    const response=await fetch(path,{
      method, headers:{'content-type':'application/json','x-subkit-csrf':bootstrap.csrf_token},
      body:body===null?undefined:JSON.stringify(body),
    });
    return {status:response.status,data:await response.json().catch(()=>null)};
  },{method,path,body:body??null});
  record(method,path,receipt.status,receipt.data?.code);
  assert.equal(receipt.status,expected,method+' '+path);
  if(expectedCode) assert.equal(receipt.data?.code,expectedCode);
  return receipt.data;
}
async function waitFor(read, timeoutMs) {
  const end=Date.now()+timeoutMs;
  do {
    const value=await read();
    if(value) return value;
    await sleep(450);
  } while(Date.now()<end);
  return null;
}
async function receiver(path, key) {
  const response=await fetch(new URL('/push-state',QA_STATE),{
    headers:{authorization:'Bearer '+QA_MODEL_KEY},signal:AbortSignal.timeout(5000),
  });
  assert.equal(response.status,200);
  return (await response.json()).pushes.filter(x=>x.path===path).map(row=>decrypt(row,key));
}
function makeEndpoint(label) {
  const exchange=createECDH('prime256v1');
  const publicKey=exchange.generateKeys();
  const auth=randomBytes(16);
  const path='/fcm/send/qa-'+label;
  return {exchange,publicKey,auth,path,body:{
    endpoint:'https://fcm.googleapis.com'+path,
    keys:{p256dh:publicKey.toString('base64url'),auth:auth.toString('base64url')},
  }};
}
function decrypt(row,key) {
  assert.equal(row.encoding,'aes128gcm');
  const data=Buffer.from(row.ciphertext,'base64');
  const idLength=data.readUInt8(20);
  assert.equal(idLength,65);
  const serverKey=data.subarray(21,21+idLength);
  const encrypted=data.subarray(21+idLength);
  const shared=key.exchange.computeSecret(serverKey);
  const info=Buffer.concat([Buffer.from('WebPush: info\0'),key.publicKey,serverKey]);
  const ikm=hkdfSync('sha256',shared,key.auth,info,32);
  const salt=data.subarray(0,16);
  const aes=hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16);
  const nonce=hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12);
  const cipher=createDecipheriv('aes-128-gcm',aes,nonce);
  cipher.setAuthTag(encrypted.subarray(-16));
  const plaintext=Buffer.concat([cipher.update(encrypted.subarray(0,-16)),cipher.final()]);
  let delimiter=plaintext.length-1;
  while(plaintext[delimiter]===0) delimiter--;
  assert.equal(plaintext[delimiter],2);
  const payload=JSON.parse(plaintext.subarray(0,delimiter).toString('utf8'));
  return {
    type:payload.type, more:payload.more,
    items:payload.items?.map(({id,class:kind})=>({id,kind}))??[],
    summary:payload.summary??null,
  };
}
async function approval(label) {
  const workflow=await api(authorKey,'POST','/v1/workflows',{
    name:'Daily push QA '+label,slug:'daily-push-qa-'+label,
    steps:[{kind:'transform',id:'sample',language:'javascript',expression:'return 17;'}],
  },201);
  const schedule=await api(authorKey,'POST','/v1/schedules',{
    workflow_id:workflow.id,cron:'0 8 1 1 *',timezone:'UTC',execution_mode:'dev',input:{},
  },201);
  return {id:'workflow:'+workflow.id, schedule:schedule.id,name:workflow.name};
}
async function decisions() {
  const data=await api(ownerKey,'GET','/v1/attention');
  return data.items.filter(row=>row.reason==='version_awaiting_approval').map(row=>row.id).sort();
}
async function settle(item) {
  const saved=await api(authorKey,'PUT','/v1/schedules/'+item.schedule,{paused:true});
  assert.equal(saved.paused,true);
}
function engineEvidence() {
  assert.match(QA_CHAT_ENGINE_CONTAINER,/^[a-f0-9]{64}$/);
  const raw=execFileSync('docker',['logs','--timestamps','--since',start,QA_CHAT_ENGINE_CONTAINER],{
    encoding:'utf8',maxBuffer:12*1024*1024,stdio:['ignore','pipe','ignore'],
  });
  const rows=[];
  const safeRoute=/^\/v1\/(?:bootstrap\/complete|identity\/(?:login\/start|api-keys|users|invites\/redeem|me\/setup)|settings\/egress\.mode|attention|executions(?:\/[0-9a-f-]{36})?|workflows(?:\/[0-9a-f-]{36})?|schedules(?:\/[0-9a-f-]{36})?|cockpit\/push-subscription(?:\/prepare)?)$/;
  for(const line of raw.split('\n')) {
    const firstSpace=line.indexOf(' ');
    if(firstSpace<0) continue;
    const timestamp=line.slice(0,firstSpace);
    const millis=Date.parse(timestamp);
    if(!Number.isFinite(millis) || millis<Date.parse(start)) continue;
    let event;
    try {event=JSON.parse(line.slice(firstSpace+1));} catch {continue;}
    if(event.module==='http' && event.action==='request.completed' && safeRoute.test(event.path)
      && ['GET','POST','PUT','DELETE'].includes(event.method) && Number.isInteger(event.status)) {
      const executionId=event.path.match(/^\/v1\/executions\/([0-9a-f-]{36})$/)?.[1]??null;
      rows.push({timestamp,route:event.path,method:event.method,status:event.status,execution_id:executionId});
    }
    if(event.module==='notifications' && ['cockpit_push.sent','cockpit_push.send_failed','cockpit_push.subject_unavailable'].includes(event.action)) {
      rows.push({timestamp,route:null,status:null,execution_id:null,action:event.action});
    }
  }
  writeFileSync(join(output,'engine-operations.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  const recorded=new Map();
  for(const row of rows) {
    const signature=JSON.stringify([row.method,row.route,row.status]);
    recorded.set(signature,(recorded.get(signature)??0)+1);
  }
  for(const row of result.http) {
    const signature=JSON.stringify([row.method,row.route,row.status]);
    const count=recorded.get(signature)??0;
    assert.ok(count>0,'Missing native Engine receipt for '+signature);
    recorded.set(signature,count-1);
  }
  const executionIds=[...new Set(rows.map(row=>row.execution_id).filter(Boolean))];
  if(result.controlExecution) assert.ok(executionIds.includes(result.controlExecution));
  result.engineLog={receiptCount:result.http.length,executionIds,
    explanation:'The immediate-delivery positive control is a failed workflow execution. The two daily cases are schedule approvals without a workflow run.'};
}

try {
  assert.equal(new URL(QA_BASE).hostname,'127.0.0.1');
  assert.equal(new URL(QA_STATE).hostname,'127.0.0.1');
  const boot=await api(null,'POST','/v1/bootstrap/complete',{
    token:SUBKIT_BOOTSTRAP_KEY,admin_email:'push-owner@example.test',tenant_name:'Daily Web Push QA',
    llm_provider:'mock',llm_api_key:'mock',
  });
  // The release guide permits private endpoints only in the operator's reviewed
  // network. The launcher asserts the Engine can reach only its isolated sink.
  await api(boot.api_key,'PUT','/v1/settings/egress.mode',{value:'permissive'});
  const permissive=await waitFor(async()=>{
    const read=await api(boot.api_key,'GET','/v1/settings/egress.mode');
    return read.value==='permissive';
  },12000);
  assert.ok(permissive,'The documented egress setting must be active inside the isolated test fixture');
  ownerKey=(await api(boot.api_key,'POST','/v1/identity/api-keys',{
    owner_kind:'user',owner_id:boot.user_id,name:'Push fixture owner',
  },201)).plaintext_key;
  const author=await api(ownerKey,'POST','/v1/identity/users',{
    email:'push-author@example.test',display_name:'Push fixture author',role:'member',invite:{},
  },201);
  authorKey=(await api(null,'POST','/v1/identity/invites/redeem',{token:author.invite.plaintext_token})).api_key;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  const control=makeEndpoint('control');
  const controlPage=await login(ownerKey);
  await browserHttp(controlPage,'POST',subscriptionUrl+'/prepare',{});
  await browserHttp(controlPage,'PUT',subscriptionUrl,{...control.body,endpoint:'https://127.0.0.1/fcm/send/qa-control'},400,'invalid_push_subscription');
  result.invalidSubscriptionReadback=(await browserHttp(controlPage,'GET',subscriptionUrl)).subscribed;
  assert.equal(result.invalidSubscriptionReadback,false);
  await browserHttp(controlPage,'PUT',subscriptionUrl,control.body,204);
  assert.equal((await browserHttp(controlPage,'GET',subscriptionUrl)).subscribed,true);
  await api(ownerKey,'PUT',setupUrl,{notifications:{mode:'immediately'}});
  assert.equal((await api(ownerKey,'GET',setupUrl)).notifications.mode,'immediately');
  const controlWorkflow=await api(authorKey,'POST','/v1/workflows',{
    name:'Daily push QA failing control',slug:'daily-push-qa-failing-control',
    steps:[{kind:'transform',id:'fixture',language:'javascript',expression:"throw new Error('Synthetic Web Push control');"}],
  },201);
  const failed=await api(authorKey,'POST','/v1/executions',{
    source:'saved',workflow_id:controlWorkflow.id,input:{},idempotency_key:'qa-push-control',
  });
  result.controlExecution=failed.execution_id;
  assert.equal(failed.status,'failed');
  assert.equal((await api(ownerKey,'GET','/v1/executions/'+failed.execution_id)).status,'failed');
  const controlItem=await waitFor(async()=>{
    const attention=await api(ownerKey,'GET','/v1/attention');
    const row=attention.items.find(item=>item.subject?.id===controlWorkflow.id && item.reason==='failing');
    return row?{id:row.id,reason:row.reason}:null;
  },12000);
  assert.ok(controlItem,'The actual failed control must appear in the independent attention read');
  result.controlAttention=controlItem;
  const controlPush=await waitFor(async()=>{
    const rows=await receiver(control.path,control);
    return rows.length?rows:null;
  },80000);
  if(!controlPush) throw new Error('Signed Web Push transport prerequisite did not deliver the immediate control');
  assert.deepEqual(controlPush.flatMap(item=>item.items.map(x=>x.id)),[controlItem.id]);
  result.control=controlPush;
  await api(ownerKey,'DELETE','/v1/workflows/'+controlWorkflow.id,null,204);
  const left=await waitFor(async()=>{
    const attention=await api(ownerKey,'GET','/v1/attention');
    return !attention.items.some(item=>item.id===controlItem.id);
  },12000);
  assert.ok(left,'The deleted control must be absent before starting the daily case');
  await browserHttp(controlPage,'DELETE',subscriptionUrl,null,204);
  assert.equal((await browserHttp(controlPage,'GET',subscriptionUrl)).subscribed,false);
  await controlPage.context().close();

  stage='apply a verified daily schedule and create two open decisions';
  const due=Math.ceil((Date.now()+90000)/60000)*60000;
  const at=new Date(due).toISOString().slice(11,16);
  await api(ownerKey,'PUT',setupUrl,{notifications:{mode:'daily_digest',at},timezone:'UTC'});
  const settings=await api(ownerKey,'GET',setupUrl);
  assert.equal(settings.notifications.mode,'daily_digest');
  assert.equal(settings.notifications.at,at);
  assert.equal(settings.timezone,'UTC');
  const daily=makeEndpoint('daily');
  const dailyPage=await login(ownerKey);
  await browserHttp(dailyPage,'POST',subscriptionUrl+'/prepare',{});
  await browserHttp(dailyPage,'PUT',subscriptionUrl,daily.body,204);
  assert.equal((await browserHttp(dailyPage,'GET',subscriptionUrl)).subscribed,true);
  const settled=await approval('settled');
  const remaining=await approval('remaining');
  result.dueAt=new Date(due).toISOString();
  result.beforeSettling=await waitFor(async()=>{
    const found=await decisions();
    return found.includes(settled.id)&&found.includes(remaining.id)?found:null;
  },15000);
  assert.deepEqual(result.beforeSettling,[settled.id,remaining.id].sort());
  await settle(settled);
  result.afterSettling=await waitFor(async()=>{
    const found=await decisions();
    return found.length===1&&found[0]===remaining.id?found:null;
  },15000);
  assert.deepEqual(result.afterSettling,[remaining.id]);
  assert.ok(Date.now()<due-5000,'Too little time before delivery to establish the negative leg');
  await dailyPage.goto(new URL('/cockpit',QA_BASE).href);
  await dailyPage.getByText(remaining.name,{exact:true}).first().waitFor({timeout:10000});
  assert.equal(await dailyPage.getByText(settled.name,{exact:true}).count(),0);
  await dailyPage.screenshot({path:join(output,'remaining-decision-after-settling.png'),animations:'disabled',
    mask:[dailyPage.getByText('push-owner@example.test',{exact:true})],maskColor:'#4b5563'});

  stage='read the independent receiver before and after the scheduled time';
  await delayUntil(due-1200);
  result.beforeDue=await receiver(daily.path,daily);
  await delayUntil(due+1000);
  await delayUntil(due+75000);
  result.daily=await receiver(daily.path,daily);
  result.afterDelivery=await decisions();
  const targetIds=result.daily.flatMap(x=>x.items.map(item=>item.id));
  const passed=result.beforeDue.length===0 && result.daily.length===1 && result.daily[0]?.more===0
    && targetIds.length===1 && targetIds[0]===remaining.id;
  result.status=passed?'passed':'failed';
  if(!passed) process.exitCode=1;
  await browserHttp(dailyPage,'DELETE',subscriptionUrl,null,204);
  await settle(remaining);
} catch(error) {
  result.stage=stage;
  result.diagnostic=String(error.message).split('\n').slice(0,7).join('\n');
  result.status=stage==='verify signed release readiness and receiver setup'?'blocked':'inconclusive';
  process.exitCode=1;
} finally {
  try {engineEvidence();} catch(error) {
    result.engineLogError=String(error.message).split('\n')[0].slice(0,240);
    result.status='inconclusive';
    process.exitCode=1;
  }
  await browser?.close();
  result.finished=new Date().toISOString();
  writeFileSync(join(output,'result.json'),JSON.stringify(result,null,2)+'\n');
}
