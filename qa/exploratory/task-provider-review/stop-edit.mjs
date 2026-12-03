import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {base,boot,planner,browser,test,api,pause,shot,waitRun,brief,start,signIn,goal} from './harness.mjs';
try{
 const page=await signIn(await browser.newContext({locale:'en-US'}),planner);
    const fixture=new URL(process.env.QA_OPENAI_URL).origin;
    const connector=(await api('/v1/connectors',boot.api_key,'POST',{
      name:'Synthetic checkpoint',slug:'qa-stop-checkpoint',driver:'http',environment:'dev',auth_type:'none',base_url:fixture,
    },201)).data;
    const draft=(await api('/v1/workflows/drafts',boot.api_key,'POST',{definition:{
      name:'Read synthetic checkpoint',slug:'qa-stop-checkpoint',
      input_schema:{type:'object',properties:{label:{type:'string'}},required:['label']},
      steps:[{id:'checkpoint',kind:'request',method:'GET',path:'/qa-stop-checkpoint',
        query:{label:'${input.label}'},connector_id:connector.id}],
    }},201)).data;
    const workflow='/v1/workflows/'+draft.workflow_id;
    const preview=(await api(workflow+'/versions/'+draft.version_id+'/authority-preview?environment=dev',boot.api_key)).data;
    const adminKey=(await api('/v1/identity/api-keys',boot.api_key,'POST',{
      owner_kind:'user',owner_id:boot.user_id,name:'Workflow activation',
    },201)).data.plaintext_key;
    const admin=await signIn(await browser.newContext(),{id:boot.user_id,key:adminKey,role:'admin'});
    const activation=await admin.evaluate(async ({workflow,draft,digest})=>{
      const session=await fetch('/v1/cockpit/bootstrap').then(r=>r.json());
      const r=await fetch(workflow+'/activate-draft',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
        body:JSON.stringify({workflow_version_id:draft.version_id,expected_current_version_id:null,expected_manifest_digest:digest,execution_environment:'dev'})});
      return {status:r.status,code:(await r.json()).code};
    },{workflow,draft,digest:preview.digest});
    assert.equal(activation.status,200);
 const receipts=()=>fetch(fixture+'/qa-receiver').then(r=>r.json());
 const taskAudit=async taskId=>(await api('/v1/audit-log?task_id='+taskId,boot.api_key)).data.items
   .map(({action,actor_id,resource_id})=>({action,actor_id,resource_id}));
 async function settle(id,predicate){
   for(let i=0;i<90;i++){
     const {data}=await api('/v1/task-runs/'+id,planner.key);
     if(predicate(data))return data;
     await pause(400);
   }
   throw Error('Expected run state did not settle');
 }
 async function startOwned(label,scheduled=false){
   const name='QA STOP CHECKPOINT '+label;
   const goalText=name+' | Read the requested stock checkpoint and report its verified count';
   const task=(await api('/v1/tasks',planner.key,'POST',{
     name,goal:goalText,done_when:'One named checkpoint reports its count.',
     plan:{title:name,goal:goalText,cancelled:false,completion_step_id:null,steps:[{
       id:'checkpoint',label:'Read authorized checkpoint',criterion:{kind:'assessment',description:'Verified checkpoint count',result:null},
       depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null}]},
     bindings:{workflow_ids:[draft.workflow_id],connector_ids:[],skill_slugs:[],web_search:false},
     environment:'dev',max_turns:20,run_deadline_minutes:30,
     ...(scheduled?{schedule_cron:'0 0 1 1 *',schedule_timezone:'UTC'}:{}),
   },201)).data;
   const path='/v1/tasks/'+task.id;
   await page.goto(base.origin+'/cockpit/tasks/'+task.id);
   if(scheduled){
     await test(page,'task-strip-allow').click();
     const [grant]=await Promise.all([
       page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/grants'),
       test(page,'task-grant-confirm').click(),
     ]);
     assert.equal(grant.status(),201);
   }
   await start(page,path);
   const run=await waitRun(path);
   assert.equal(run.state,'waiting');
   return {task,path,run};
 }
 async function conversation(run){
   await page.getByRole('tab',{name:'Runs',exact:true}).click();
   await test(page,'task-runs').getByText(/by hand/i).first().click();
   await test(page,'task-run-open').click();
   await page.waitForURL(url=>url.pathname.endsWith('/'+run.conversation_id));
 }
 async function reply(message){
   await test(page,'chat-composer-input').fill(message);
   await test(page,'chat-composer-submit').and(page.getByRole('button',{name:'Send message',exact:true})).click();
 }
 const slowRequests=scenario=>JSON.parse(readFileSync('evidence/provider.json','utf8'))
   .filter(event=>event.tool==='slow-round'&&event.streaming&&event.scenario===scenario).length;
 async function slow(run,scenario){
   await conversation(run);
   const count=slowRequests(scenario);
   await reply('Begin slow round. Wait for my stock checkpoint.');
   const control=test(page,'chat-composer-submit');
   await control.and(page.getByRole('button',{name:'Stop',exact:true})).waitFor();
   for(let attempt=0;attempt<36&&slowRequests(scenario)===count;attempt++)await pause(250);
   assert.equal(slowRequests(scenario),count+1);
   return control;
 }
 async function review(task,label){
   await page.goto(base.origin+'/cockpit/tasks/'+task.id);
   const panel=test(page,'task-review-section-results');
   await panel.getByText(new RegExp('CHECKPOINT '+label)).waitFor();
   return panel.innerText();
 }
 if(!process.env.QA_STOP_ONLY||process.env.QA_STOP_ONLY==='composer')await goal('composer-stop-resumes-the-same-run',async row=>{
   const {task,path,run}=await startOwned('round interruption');
   const before=await receipts();
   const control=await slow(run,'round interruption');
   await shot(page,'composer-stop');
   const [cancelled]=await Promise.all([
     page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/conversations/'+run.conversation_id+'/cancel'),
     control.click(),
   ]);
   row.cancelHttp=cancelled.status();
   assert.ok(cancelled.ok());
   await pause(1800);
   const interrupted=(await api('/v1/task-runs/'+run.id,planner.key)).data;
   const convoPath='/v1/conversations/'+run.conversation_id;
   row.interrupted={...brief(interrupted),conversation:(await api(convoPath,planner.key)).data.conversation?.status};
   assert.equal(interrupted.conversation_id,run.conversation_id);
   assert.deepEqual(await receipts(),before);
   await shot(page,'composer-after-interruption');
   const [continued]=await Promise.all([
     page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===convoPath+'/messages'),
     reply('Resume checkpoint alpha.'),
   ]);
   row.resumeHttp=continued.status();
   let ready=interrupted;
   for(let attempt=0;attempt<35;attempt++){
     ready=(await api('/v1/task-runs/'+run.id,planner.key)).data;
     if(ready.state==='result_ready'||(await receipts()).some(x=>x.label==='alpha'))break;
     await pause(500);
   }
   row.resumed={...brief(ready),journal:await receipts()};
   assert.equal(ready.conversation_id,run.conversation_id);
   assert.equal((await api(path+'/runs',planner.key)).data.total,1);
   if(interrupted.state==='failed'&&interrupted.failure_code==='conversation_closed'){
     row.status='failed';
   }else{
     assert.equal(interrupted.state,'waiting');
     ready=await settle(run.id,x=>x.state==='result_ready');
     row.resumed={...brief(ready),review:await review(task,'alpha'),journal:await receipts()};
     assert.deepEqual(row.resumed.journal,[...before,{label:'alpha',status:200}]);
     assert.equal(row.resumed.review.match(/CHECKPOINT alpha/g)?.length,1);
   }
   row.audit=await taskAudit(task.id);
   await shot(page,'composer-resumed-result');
 });
 if(!process.env.QA_STOP_ONLY||process.env.QA_STOP_ONLY==='top')await goal('top-stop-retains-run-history',async row=>{
   const {task,path,run}=await startOwned('terminal stop');
   const before=await receipts();
   await slow(run,'terminal stop');
   await test(page,'chat-task-run-abort').click();
   await shot(page,'top-stop-confirmation');
   const [stop]=await Promise.all([
     page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/task-runs/'+run.id+'/abort'),
     page.getByRole('button',{name:'Stop run',exact:true}).click(),
   ]);
   assert.equal(stop.status(),200);
   await pause(16000);
   const current=(await api('/v1/task-runs/'+run.id,planner.key)).data;
   const history=(await api(path+'/runs',planner.key)).data;
   row.terminal={...brief(current),total:history.total,journalBefore:before,journalAfter:await receipts()};
   assert.equal(current.state,'aborted');
   assert.equal(current.conversation_id,run.conversation_id);
   assert.equal(history.items[0].id,run.id);
   assert.equal(history.total,1);
   assert.deepEqual(row.terminal.journalAfter,before);
   row.audit=await taskAudit(task.id);
   await shot(page,'top-stop-retained');
 });
 if(!process.env.QA_STOP_ONLY||process.env.QA_STOP_ONLY==='edit')await goal('cosmetic-edit-preserves-grant-plan-edit-replaces-run',async row=>{
   const {task,path,run}=await startOwned('standing permission',true);
   const observe=async()=>{
     const current=(await api(path,planner.key)).data;
     const active=(await api('/v1/task-runs/'+run.id,planner.key)).data;
     return {name:current.name,goal:current.goal,revision:current.revision,fingerprint:current.fingerprint,
       grant:current.grant_live,run:brief(active)};
   };
   async function edit(field,value,name){
     await test(page,'task-menu').click();
     await test(page,'task-menu-edit').click();
     if(field==='#task-form-name')await test(page,'task-form-more-toggle').click();
     await page.locator(field).fill(value);
     await shot(page,name);
     const [saved]=await Promise.all([
       page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===path),
       page.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click(),
     ]);
     assert.equal(saved.status(),200);
     await page.getByRole('dialog').waitFor({state:'hidden'});
   }
   row.before=await observe();
   assert.equal(row.before.grant,true);
   await edit('#task-form-name','QA STOP CHECKPOINT renamed','cosmetic-edit');
   row.cosmetic=await observe();
   assert.equal(row.cosmetic.grant,true);
   assert.equal(row.cosmetic.fingerprint,row.before.fingerprint);
   assert.deepEqual(row.cosmetic.run,row.before.run);
   await edit('#task-form-goal','QA STOP CHECKPOINT revised goal | Read the corrected stock checkpoint','material-edit');
   row.material=await observe();
   assert.equal(row.material.grant,false);
   assert.notEqual(row.material.fingerprint,row.before.fingerprint);
   assert.equal(row.material.run.state,'aborted');
   const before=await receipts();
   await start(page,path);
   const replacement=await waitRun(path,run.id);
   assert.notEqual(replacement.id,run.id);
   await conversation(replacement);
   await reply('Run revised checkpoint beta.');
   const ready=await settle(replacement.id,x=>x.state==='result_ready');
   row.replacement={...brief(ready),review:await review(task,'beta'),before,journal:await receipts()};
   assert.deepEqual(row.replacement.journal,[...before,{label:'beta',status:200}]);
   assert.equal((await api('/v1/task-runs/'+run.id,planner.key)).data.state,'aborted');
   row.audit=await taskAudit(task.id);
   await shot(page,'material-replacement-result');
 });
}finally{
 await browser.close();
}
