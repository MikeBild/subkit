import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';

const out=process.argv[2];
const {QA_BASE,QA_CHAT_ENGINE_CONTAINER,SUBKIT_BOOTSTRAP_KEY}=process.env;
const start=new Date().toISOString();
const path='/v1/identity/me/notification-pause';
const doc='https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/';
const day=86400000;
const report={
  id:'notification-pause-limit-persists-through-indefinite-preset',
  start,status:'inconclusive',http:[],
  expected:'The notification guide promises at most 30 days for a pause. A finite replacement beyond 30 days must return 422 pause_too_long and preserve the previous pause. A provided Cockpit preset must not create a pause with no end.',
  contract:doc+'notifications-and-quiet-hours.en.md#L64-L71',
  negativeReason:doc+'reference-pair-invites-pause.en.md#L76-L81',
};
let browser;
let stage='bootstrap';
function receipt(method,route,status,json) {
  report.http.push({time:new Date().toISOString(),method,route,status,reason:json?.code??null});
}
async function request(key,method,route,body) {
  const res=await fetch(new URL(route,QA_BASE),{
    method,signal:AbortSignal.timeout(12000),
    headers:{...(key&&{authorization:'Bearer '+key}),...(body&&{'content-type':'application/json'})},
    body:body&&JSON.stringify(body),
  });
  const json=await res.json().catch(()=>null);
  receipt(method,route,res.status,json);
  return {status:res.status,json};
}
async function api(key,method,route,body,status=200) {
  const result=await request(key,method,route,body);
  assert.equal(result.status,status,method+' '+route+' '+(result.json?.code??''));
  return result.json;
}
async function member(admin,name) {
  const person=await api(admin,'POST','/v1/identity/users',{
    email:name+'@example.test',display_name:name,role:'member',invite:{},
  },201);
  await api(null,'POST','/v1/identity/invites/redeem',{token:person.invite.plaintext_token});
  const create=async label=>(await api(admin,'POST','/v1/identity/api-keys',{
    owner_kind:'user',owner_id:person.id,name:label,
  },201)).plaintext_key;
  return {key:await create(name+' operator'),independent:await create(name+' independent')};
}
async function signIn(key) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.goto(QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(key);
  const form=input.locator('xpath=ancestor::form');
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  receipt('POST','/v1/identity/login/start',response.status());
  assert.equal(response.status(),302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:3500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  await page.getByTestId('nav-settings').filter({visible:true}).first().click();
  await page.getByTestId('settings-area-nav-notifications').filter({visible:true}).first().click();
  const more=page.getByTestId('settings-notification-more-toggle');
  await more.waitFor();
  if(await more.getAttribute('aria-expanded')==='false') await more.click();
  return page;
}
async function click(page,id,method) {
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()===method&&new URL(r.url()).pathname===path),
    page.getByTestId('settings-notification-pause-'+id).filter({visible:true}).first().click(),
  ]);
  const json=await response.json().catch(()=>null);
  receipt(method,path,response.status(),json);
  return {status:response.status(),json};
}
function assertEngineLog() {
  assert.match(QA_CHAT_ENGINE_CONTAINER,/^[0-9a-f]{64}$/);
  const logs=execFileSync('docker',['logs','--timestamps','--since',start,QA_CHAT_ENGINE_CONTAINER],{
    encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','ignore'],
  });
  const paths=new Set(report.http.map(row=>row.route));
  const selected=[];
  const counts=new Map();
  for(const line of logs.split('\n')) {
    const split=line.indexOf(' ');
    const timestamp=line.slice(0,split);
    if(split<0||!Number.isFinite(Date.parse(timestamp))||Date.parse(timestamp)<Date.parse(start)) continue;
    let row;
    try {row=JSON.parse(line.slice(split+1));} catch {continue;}
    if(row.module!=='http'||row.action!=='request.completed'||!paths.has(row.path)
      ||!Number.isInteger(row.status)||!['GET','PUT','POST','DELETE'].includes(row.method)) continue;
    const key=JSON.stringify([row.method,row.path,row.status]);
    counts.set(key,(counts.get(key)??0)+1);
    selected.push({timestamp,method:row.method,route:row.path,status:row.status,execution_id:null});
  }
  writeFileSync(join(out,'engine-operations.jsonl'),selected.map(row=>JSON.stringify(row)).join('\n')+'\n');
  for(const row of report.http) {
    const key=JSON.stringify([row.method,row.route,row.status]);
    assert.ok((counts.get(key)??0)>0,'Missing native Engine receipt '+key);
    counts.set(key,counts.get(key)-1);
  }
  report.engineLog={assertedReceipts:report.http.length,executionIds:[],explanation:'Notification pause is a personal preference and creates no workflow execution.'};
}

try {
  assert.equal(new URL(QA_BASE).hostname,'127.0.0.1');
  const boot=await api(null,'POST','/v1/bootstrap/complete',{
    token:SUBKIT_BOOTSTRAP_KEY,admin_email:'pause-admin@example.test',tenant_name:'Notification pause ceiling QA',
    llm_provider:'mock',llm_api_key:'mock',
  });
  const alice=await member(boot.api_key,'pause-member');
  const bob=await member(boot.api_key,'pause-control');
  stage='save a finite pause just inside the ceiling';
  const until=new Date(Date.now()+30*day-3600000).toISOString();
  report.finite=await api(alice.key,'PUT',path,{mode:'until',until});
  assert.equal(report.finite.paused,true);
  assert.equal(report.finite.mode,'until');
  assert.equal(Date.parse(report.finite.until),Date.parse(until));
  const saved=await api(alice.independent,'GET',path);
  assert.deepEqual(saved,report.finite);

  stage='attempt an over-limit replacement and read back through a separate credential';
  report.overLimit=await request(alice.key,'PUT',path,{
    mode:'until',until:new Date(Date.now()+30*day+3600000).toISOString(),
  });
  report.afterRefusal=await api(alice.independent,'GET',path);
  const finiteContract=report.overLimit.status===422 && report.overLimit.json?.code==='pause_too_long'
    && JSON.stringify(report.afterRefusal)===JSON.stringify(saved);
  await api(alice.key,'DELETE',path);
  assert.equal((await api(alice.independent,'GET',path)).paused,false);

  stage='use the Cockpit preset and reopen the actual saved state';
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  const page=await signIn(alice.key);
  report.preset=await click(page,'resumed','PUT');
  report.presetIndependent=await api(alice.independent,'GET',path);
  report.control=await api(bob.independent,'GET',path);
  if(report.preset.status===200 && report.presetIndependent.paused) {
    await page.context().close();
    const reopened=await signIn(alice.independent);
    const current=reopened.getByTestId('settings-notification-pause-state').filter({visible:true}).first();
    await current.waitFor();
    report.reopenedText=await current.innerText();
    await current.screenshot({path:join(out,'persisted-pause-after-reopen.png'),animations:'disabled'});
    await click(reopened,'resume','DELETE');
  } else {
    const area=page.getByTestId('settings-notification-pause').filter({visible:true}).first();
    await area.screenshot({path:join(out,'pause-preset-after-attempt.png'),animations:'disabled'});
  }
  const pause=report.presetIndependent;
  const bounded=!pause.paused || (pause.until!==null && pause.until!==undefined
    && Date.parse(pause.until)-Date.parse(pause.paused_at)<=30*day);
  report.cleaned=await api(alice.independent,'GET',path);
  assert.equal(report.cleaned.paused,false);
  report.status=finiteContract && bounded && !report.control.paused?'passed':'failed';
  if(report.status==='failed') process.exitCode=1;
} catch(error) {
  report.stage=stage;
  report.error=String(error.message).split('\n').slice(0,8).join('\n');
  process.exitCode=1;
} finally {
  try {assertEngineLog();} catch(error) {
    report.engineLogError=String(error.message).split('\n')[0];
    report.status='inconclusive';
    process.exitCode=1;
  }
  await browser?.close();
  report.finished=new Date().toISOString();
  writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
}
