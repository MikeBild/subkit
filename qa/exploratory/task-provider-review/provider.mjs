import assert from 'node:assert/strict';
import {base,boot,planner,browser,test,api,pause,shot,waitRun,brief,start,signIn,goal} from './harness.mjs';
try {
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
  const page=await signIn(context,planner);

  await goal('review-provider-rejection-and-correct-input', async row=>{
    const fixture=new URL(process.env.QA_OPENAI_URL).origin;
    const connector=(await api('/v1/connectors',boot.api_key,'POST',{
      name:'Synthetic SKU validation',slug:'qa-sku-review',driver:'http',environment:'dev',auth_type:'none',base_url:fixture,
    },201)).data;
    const draft=(await api('/v1/workflows/drafts',boot.api_key,'POST',{definition:{
      name:'Validate SKU for review',slug:'qa-sku-review',
      input_schema:{type:'object',properties:{sku:{type:'string'}},required:['sku']},
      steps:[{id:'inspect-record',kind:'transform',language:'javascript',expression:'return { record: "SYN-71" };'},{id:'validate-sku',kind:'request',method:'GET',path:'/qa-sku-validation',
        query:{sku:'${input.sku}'},connector_id:connector.id}],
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
    row.activation=activation;
    assert.equal(activation.status,200);
    const created=(await api('/v1/tasks',planner.key,'POST',{
      name:'QA STOCK REVIEW',goal:'QA STOCK REVIEW | validate the supplied SKU and explain rejected or accepted validation in the review',
      done_when:'Show the provider validation outcome and affected field.',
      plan:{title:'QA STOCK REVIEW',goal:'QA STOCK REVIEW',cancelled:false,completion_step_id:null,
        steps:[{id:'inspect-record',label:'Read synthetic record SYN-71',criterion:{kind:'assessment',description:'Identify the test record',result:null},depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null},{id:'verify-sku',label:'Validate required field sku',criterion:{kind:'assessment',description:'Explain the provider outcome for sku',result:null},depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null}]},
      bindings:{workflow_ids:[draft.workflow_id],connector_ids:[],skill_slugs:[],web_search:false},
      environment:'dev',max_turns:15,run_deadline_minutes:20,
    },201)).data;
    const path='/v1/tasks/'+created.id;
    const provider=()=>fetch(fixture+'/qa-receiver').then(r=>r.json());
    const evidence=async()=>{
      const {data}=await api('/v1/executions?workflow_id='+draft.workflow_id,planner.key);
      return Promise.all(data.items.map(async x=>({id:x.id,status:x.status,input:x.input,
        steps:(await api('/v1/executions/'+x.id+'/steps',planner.key)).data.items
          .map(({step_key,status,error})=>({step_key,status,code:error?.code}))})));
    };
    const review=()=>test(page,'task-review-section-results');
    await page.goto(base.origin+'/cockpit/tasks/'+created.id);
    await start(page,path);
    const initial=await waitRun(path);
    const runPath='/v1/task-runs/'+initial.id;
    row.initial={...brief(initial),conversation:initial.conversation_id,journal:await provider(),executions:await evidence()};
    assert.deepEqual(row.initial.journal,[{sku:'',status:422,code:'SKU_MISSING',field:'sku'}]);
    assert.equal(initial.state,'result_ready');
    assert.equal(row.initial.executions[0].status,'failed');
    assert.equal(row.initial.executions[0].steps.find(x=>x.step_key==='inspect-record').status,'succeeded');
    assert.equal(row.initial.executions[0].steps.find(x=>x.step_key==='validate-sku').code,'http_4xx');
    await review().getByText(/SKU_MISSING/).waitFor();
    row.initial.review=await review().innerText();
    assert.match(row.initial.review,/SYN-71/);
    await shot(page,'provider-rejected-review');
    const [bounced]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===runPath+'/reject'),
      test(page,'task-review-section-reject').click(),
    ]);
    row.return={http:bounced.status(),state:(await bounced.json()).state};
    assert.equal(row.return.http,200);
    await page.getByRole('tab',{name:'Runs',exact:true}).click();
    await test(page,'task-runs').getByText(/by hand/i).first().click();
    await test(page,'task-run-open').click();
    await page.waitForURL(url=>url.pathname.endsWith('/'+initial.conversation_id));
    let idle;
    for(let attempt=0;attempt<55;attempt++){
      const state=(await api(runPath,planner.key)).data;
      if(state.state==='waiting'){idle=state;break;}
      await pause(500);
    }
    assert.ok(idle,'The task did not settle before the reviewer correction');
    row.correctionReady=brief(idle);
    await test(page,'chat-composer-input').fill('Use SKU R-204. The missing sku field must be corrected.');
    const [submitted]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/conversations/'+initial.conversation_id+'/messages'),
      test(page,'chat-composer-submit').click(),
    ]);
    row.correction={http:submitted.status()};
    assert.equal(submitted.status(),200);
    let corrected;
    for(let attempt=0;attempt<85;attempt++){
      const state=(await api(runPath,planner.key)).data;
      const journal=await provider();
      if(state.state==='result_ready'&&journal.some(x=>x.code==='SKU_VALIDATED')){
        corrected=state;
        break;
      }
      await pause(800);
    }
    row.afterCorrection={run:corrected&&brief(corrected),journal:await provider(),executions:await evidence()};
    assert.ok(corrected,'The corrected provider outcome did not reach review');
    assert.equal(corrected.conversation_id,initial.conversation_id);
    assert.ok(row.afterCorrection.executions.some(x=>x.status==='succeeded'&&x.input?.sku==='R-204'));
    assert.deepEqual(row.afterCorrection.journal,[
      {sku:'',status:422,code:'SKU_MISSING',field:'sku'},
      {sku:'R-204',status:200,code:'SKU_VALIDATED',field:'sku'},
    ]);
    await page.goto(base.origin+'/cockpit/tasks/'+created.id);
    await review().getByText(/SKU_VALIDATED/).waitFor();
    row.afterCorrection.review=await review().innerText();
    assert.notEqual(row.afterCorrection.review,row.initial.review);
    await shot(page,'provider-corrected-review');
    const [confirmed]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===runPath+'/complete'),
      test(page,'task-review-section-accept').click(),
    ]);
    assert.equal(confirmed.status(),200);
    const final=(await api(runPath,planner.key)).data;
    row.final={...brief(final),completedBy:final.completed_by,total:(await api(path+'/runs',planner.key)).data.total};
    assert.equal(final.state,'completed');
    assert.equal(final.completed_by,planner.id);
    assert.equal(row.final.total,1);
    row.audit=(await api('/v1/audit-log?task_id='+created.id,boot.api_key)).data.items
      .filter(x=>x.action.startsWith('task_run.')).map(({action,resource_id,actor_id,metadata})=>
        ({action,resource_id,actor_id,run:metadata?.task_run_id}));
    await shot(page,'provider-completed');
  });
}finally{
  await browser.close();
}
