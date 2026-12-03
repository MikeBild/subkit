import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {base,boot,planner,browser,test,api,pause,shot,brief,start,signIn,goal} from './harness.mjs';
try {
 const page=await signIn(await browser.newContext({locale:'en-US'}),planner);
 await goal('task-recovers-after-provider-throttle',async row=>{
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

 const readSink=()=>fetch(fixture+'/qa-receiver').then(r=>r.json());
 const taskName='QA PROVIDER RECOVERY';
 const task=(await api('/v1/tasks',planner.key,'POST',{
   name:taskName,goal:taskName+' | Read both checkpoints and record seven from each.',
   done_when:'Both independently observed checkpoints are listed in the review.',
   plan:{title:taskName,goal:taskName,cancelled:false,completion_step_id:null,steps:[{
     id:'checkpoint',label:'Read both Test checkpoints',criterion:{kind:'assessment',description:'Verify the independent results',result:null},
     depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null}]},
   bindings:{workflow_ids:[draft.workflow_id],connector_ids:[],skill_slugs:[],web_search:false},
   environment:'dev',max_turns:20,run_deadline_minutes:18,
 },201)).data;
 const path='/v1/tasks/'+task.id;
 await page.goto(base.origin+'/cockpit/tasks/'+task.id);
 await start(page,path);
 let before;
 for(let attempt=0;attempt<85;attempt++){
   before=(await api(path+'/runs',planner.key)).data.items[0];
   if(before?.state==='sleeping'||before?.state==='failed'||before?.state==='waiting')break;
   await pause(700);
 }
 const providerJournal=()=>JSON.parse(readFileSync('evidence/provider.json','utf8'));
 row.outage={...brief(before),sleepReason:before.sleep_reason,nextCheckAt:before.next_check_at,observedAt:new Date().toISOString(),
   receiver:await readSink(),providerLimits:providerJournal().filter(x=>x.tool==='provider-429').length};
 await shot(page,'provider-outage');
 assert.deepEqual(row.outage.receiver,[{label:'before-outage',status:200}]);
 assert.ok(row.outage.providerLimits>0);
 assert.equal(before.state,'sleeping');
 assert.equal(before.sleep_reason,'provider_throttled');
 const runPath='/v1/task-runs/'+before.id;
 writeFileSync('provider-restored','ready');
 row.restoredAt=new Date().toISOString();
 let resumed;
 for(let attempt=0;attempt<260;attempt++){
   resumed=(await api(runPath,planner.key)).data;
   if(resumed.state==='result_ready'||resumed.state==='failed')break;
   await pause(700);
 }
 row.resumed={...brief(resumed),receiver:await readSink(),at:new Date().toISOString()};
 assert.equal(resumed.state,'result_ready');
 assert.equal(resumed.conversation_id,before.conversation_id);
 assert.deepEqual(row.resumed.receiver,[{label:'before-outage',status:200},{label:'after-restoration',status:200}]);
 const executions=(await api('/v1/executions?workflow_id='+draft.workflow_id,planner.key)).data.items;
 row.executions=executions.map(({id,status,input})=>({id,status,input}));
 assert.equal(executions.filter(x=>x.status==='succeeded').length,2);
 const reviewer=await signIn(await browser.newContext({locale:'en-US'}),planner);
 await reviewer.goto(base.origin+'/cockpit/tasks/'+task.id);
 const review=test(reviewer,'task-review-section-results');
 await review.getByText(/RECOVERY VERIFIED/).waitFor();
 row.visibleResult=await review.innerText();
 await shot(reviewer,'provider-restored-review');
 const [confirmed]=await Promise.all([
   reviewer.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===runPath+'/complete'),
   test(reviewer,'task-review-section-accept').click(),
 ]);
 assert.equal(confirmed.status(),200);
 const final=(await api(runPath,planner.key)).data;
 row.final={...brief(final),completedBy:final.completed_by,total:(await api(path+'/runs',planner.key)).data.total};
 assert.equal(final.state,'completed');
 assert.equal(final.completed_by,planner.id);
 assert.equal(row.final.total,1);
 row.audit=(await api('/v1/audit-log?task_id='+task.id,boot.api_key)).data.items
   .map(({action,resource_id,actor_id})=>({action,resource_id,actor_id}));
 });
}finally{
 await browser.close();
}
