import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const stage=process.argv[2];
const evidence=runtime+'/evidence';
const fixturePath=runtime+'/fixture.json';
const observed={stage,checks:[]};
const hash=value=>createHash('sha256').update(value).digest('hex');
let admin,browser;

async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||''));
  return {status:res.status, json};
}

async function createUser(email, role) {
  const user = (await request('/v1/identity/users', {method:'POST',expected:201,body:{email,display_name:role,role,invite:{}}})).json;
  await request('/v1/identity/invites/redeem',{method:'POST',expected:200,key:null,body:{token:user.invite.plaintext_token}});
  return user;
}

async function issueKey(user,name,scopes) {
  return (await request('/v1/identity/api-keys',{method:'POST',expected:201,body:{
    owner_kind:'user',owner_id:user,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+45*60000).toISOString(),
  }})).json.plaintext_key;
}

async function cockpit(browser, key) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}

const first='Warehouse handoff v1\nCafé: keep the pallet count.\n';
const second='Warehouse handoff v2\nCafé: recount sealed totes.\n';
const later='Warehouse handoff v3\nPost-backup control.\n';
const label='Recovery dock handoff';
const sourceTitle='Recovery dock reference';
const filePath = fid => '/v1/files/'+fid;

function cli(key,args,{input}={}) {
  const home=runtime+'/profile-'+stage;
  mkdirSync(home,{recursive:true,mode:0o700});
  try {
    return execFileSync(runtime+'/subkit-linux-x64',args,{
      env:{...process.env,HOME:home,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_COLOR:'1',NO_UPDATE_CHECK:'1'},
      input,stdio:['pipe','pipe','pipe'],timeout:30000,
    });
  } catch(err) {
    throw new Error('CLI '+args.slice(0,2).join(' ')+' exited '+(err.status??'without an exit code'));
  }
}
const cliJson=(key,args,options)=>JSON.parse(cli(key,args,options));

function mark(goal,expected,actual) {
  observed.checks.push({goal,expected,actual});
}

async function fileVersion(key,id,version) {
  const response=await fetch(base+filePath(id)+'/versions/'+version+'/content',{
    headers:{authorization:'Bearer '+key},signal:AbortSignal.timeout(15000),
  });
  return {status:response.status,sha256:response.ok?hash(Buffer.from(await response.arrayBuffer())):null};
}

async function linkedSource(key,id) {
  const usage=(await request(filePath(id)+'/usage',{key,expected:200})).json;
  return usage;
}

async function active(key,page,name,slug,steps,output_transform) {
  const draft=(await request('/v1/workflows/drafts',{key,method:'POST',expected:201,
    body:{definition:{name,slug,steps,output_transform,input_schema:{type:'object'}}}})).json;
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=(await request(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',{key,expected:200})).json;
  const approval=await page.evaluate(async ({path,body})=>{
    const {csrf_token}=await (await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path+'/activate-draft',{method:'POST',headers:{
      'content-type':'application/json','x-subkit-csrf':csrf_token},body:JSON.stringify(body)});
    return {status:res.status,code:(await res.json()).code};
  },{path,body:{workflow_version_id:draft.version_id,expected_current_version_id:null,
    expected_manifest_digest:preview.digest,execution_environment:'dev'}});
  assert.equal(approval.status,200,approval.code);
  const detail=(await request(path,{key,expected:200})).json;
  assert.equal(detail.current_version_id,draft.version_id);
  return {id:draft.workflow_id,version:draft.version_id};
}
async function consume(fixture, expected, historyCount) {
  const {reader,file,parent,schedule,originalExecution}=fixture;
  const download=cli(reader,['files','download',file,'--output','-']);
  assert.equal(hash(download),hash(expected));
  const history=cliJson(reader,['files','versions',file,'--json']).items;
  assert.equal(history.length,historyCount);
  const previous=await fileVersion(reader,file,1);
  assert.deepEqual(previous,{status:200,sha256:hash(first)});
  const draftRead=(await request('/v1/workflows/'+parent.id,{key:reader,expected:200})).json;
  assert.equal(draftRead.current_version_id,parent.version);
  const original=(await request('/v1/executions/'+originalExecution,{key:reader,expected:200})).json;
  assert.equal(original.result_markdown,fixture.historicalReport);
  const usage=await linkedSource(reader,file);
  assert.ok(JSON.stringify(usage).includes(originalExecution));
  const expectedReport='Dispatch check: '+expected.trim().split('\n').at(-1);
  const result=(await request('/v1/executions',{key:reader,method:'POST',expected:200,
    body:{source:'saved',workflow_id:parent.id,input:{document:download.toString('utf8')}}})).json;
  const row=(await request('/v1/executions/'+result.execution_id,{key:reader,expected:200})).json;
  assert.equal(row.status,'succeeded');
  assert.equal(row.workflow_version_id,parent.version);
  assert.equal(row.result_markdown,expectedReport);
  const scheduleRow=(await request('/v1/schedules?workflow_id='+parent.id,{key:reader,expected:200})).json.schedules.find(row=>row.id===schedule);
  assert.equal(scheduleRow.paused,true);
  const occurrences=(await request('/v1/workflows/'+parent.id+'/schedule-occurrences',{key:reader,expected:200})).json;
  assert.equal((occurrences.items??occurrences.occurrences).length,0);
  mark('member retrieves and processes the recovered operating document',
    'Recovered version bytes, linked prior run and exact active workflow produce matching member readback.',
    {currentSha256:hash(download),historical:previous,currentVersion:history.find(v=>v.current).version,
      workflowVersion:row.workflow_version_id,execution:row.id,report:row.result_markdown,
      priorExecution:originalExecution,priorReport:original.result_markdown,
      schedule:{id:scheduleRow.id,cron:scheduleRow.cron,paused:scheduleRow.paused,occurrences:0}});
}
try {
  if(stage==='seed') {
    const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
      token:bootstrapToken,admin_email:'recovery-operator@example.test',tenant_name:'Synthetic recovered dispatch',
      llm_provider:'mock',llm_api_key:'mock'}})).json;
    admin=boot.api_key;
    const reader=await issueKey((await createUser('recovery-dispatcher@example.test','member')).id,'Dispatch member');
    const curator=await issueKey(boot.user_id,'Dispatch recovery operator');
    browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-proxy-server']});
    const page=await cockpit(browser,curator);
    const child=await active(curator,page,'Recovered dispatch document reader','recovery-document-reader',
      [{id:'parse',kind:'transform',language:'javascript',expression:'return {line:input.input.document.trim().split("\\n").at(-1)};'}],
      '$scope.parse.data');
    const parent=await active(curator,page,'Recovered dispatch handoff','recovery-dispatch-parent',
      [{id:'load',kind:'call',workflow_slug:'recovery-document-reader',input:{document:'${input.document}'}},
       {id:'report',kind:'transform',depends_on:['load'],language:'javascript',
        expression:'return {result_markdown:"Dispatch check: "+input.scope.load.data.output.line};'}],
      '$scope.report.data');
    const res=(await request('/v1/executions',{key:reader,method:'POST',expected:200,
      body:{source:'saved',workflow_id:parent.id,input:{document:second}}})).json;
    const saved=(await request('/v1/executions/'+res.execution_id,{key:reader,expected:200})).json;
    assert.equal(saved.status,'succeeded');
    assert.equal(saved.result_markdown,'Dispatch check: Café: recount sealed totes.');
    const schedule=(await request('/v1/schedules',{key:curator,method:'POST',expected:201,
      body:{workflow_id:parent.id,cron:'* * * * *',timezone:'UTC',execution_mode:'dev',paused:true,input:{document:second}}})).json;
    assert.equal(schedule.paused,true);
    const firstPath=runtime+'/handoff-v1.txt', secondPath=runtime+'/handoff-v2.txt';
    writeFileSync(firstPath,first);
    writeFileSync(secondPath,second);
    const file=cliJson(curator,['files','upload',firstPath,'--link-to','workflow_run:'+saved.id,'--json']);
    assert.equal(cliJson(curator,['files','replace',file.id,secondPath,'--json']).id,file.id);
    writeFileSync(fixturePath,JSON.stringify({reader,curator,child,parent,schedule:schedule.id,file:file.id,
      originalExecution:saved.id,historicalReport:saved.result_markdown}),{mode:0o600});
    mark('populated source','Source data includes two file versions, an approved call chain, its historical report and a paused schedule.',
      {file:file.id,workflow:parent.id,child:child.id,schedule:schedule.id,execution:saved.id});
  } else {
    const fixture=JSON.parse(readFileSync(fixturePath,'utf8'));
    if(stage==='after-backup') {
      const f=runtime+'/handoff-v3.txt';
      writeFileSync(f,later);
      assert.equal(cliJson(fixture.curator,['files','replace',fixture.file,f,'--json']).id,fixture.file);
      await consume(fixture,later,3);
    } else if(stage==='target') {
      browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-proxy-server']});
      const page=await cockpit(browser,fixture.reader);
      await page.goto(base+'/cockpit/runs/'+fixture.originalExecution);
      await page.getByTestId('run-detail-result').getByText(fixture.historicalReport,{exact:true}).waitFor();
      await page.screenshot({path:evidence+'/restored-run.png',animations:'disabled'});
      await consume(fixture,second,2);
      const boundary=(Math.floor(Date.now()/60000)+1)*60000;
      await new Promise(resolve=>setTimeout(resolve,boundary-Date.now()+3000));
      const row=(await request('/v1/schedules?workflow_id='+fixture.parent.id,{key:fixture.reader,expected:200})).json.schedules.find(v=>v.id===fixture.schedule);
      const history=(await request('/v1/workflows/'+fixture.parent.id+'/schedule-occurrences',{key:fixture.reader,expected:200})).json;
      assert.equal(row.paused,true);
      assert.equal((history.items??history.occurrences).length,0);
      mark('restored paused schedule crosses due boundary','Pause survives restore and generates no scheduled occurrence after a minute boundary.',
        {due:new Date(boundary).toISOString(),readAt:new Date().toISOString(),paused:row.paused,occurrences:0});
    } else if(stage==='source-final') await consume(fixture,later,3);
    else throw new Error('Unknown recovery stage');
  }
  observed.result='passed';
} catch(error) {
  observed.result='failed';
  observed.error=String(error.message).replaceAll(/[a-f0-9-]{36}/g,':id').slice(0,900);
  process.exitCode=1;
} finally {
  await browser?.close();
  writeFileSync(evidence+'/'+stage+'.json',JSON.stringify(observed,null,2)+'\n');
}
