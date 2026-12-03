import assert from 'node:assert/strict';
import {base,boot,planner,browser,test,api,save,pause,shot,waitRun,brief,start,signIn,goal} from './harness.mjs';
async function task(page,label,hasResult,options={}) {
  const goal='QA '+label+' | 1. Read lines A=2 and B=3. 2. Add them. 3. Return the labeled total.';
  const expected=hasResult?'The visible result contains QA_TOTAL=5 and calculation 2+3.':'The result contains a verified labeled total.';
  const name='Round budget '+label;
  const created=(await api('/v1/tasks',planner.key,'POST',{name,goal,done_when:expected,
    plan:{title:name,goal,steps:[{id:'review-ledger',label:'Review the inventory ledger',
      criterion:{kind:'assessment',description:expected,result:null},depends_on:[],evidence_ids:[],
      note:null,progress:'open',next_action:null}],cancelled:false,completion_step_id:null},
    bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false},environment:'dev',
    max_turns:1,run_deadline_minutes:60,...options},201)).data;
  const path='/v1/tasks/'+created.id;
  assert.equal((await api(path,planner.key)).data.max_turns,1);
  await page.goto(base.origin+'/cockpit/tasks/'+created.id);
  await test(page,'detail-tasks').waitFor();
  return path;
}
try {
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
  const page=await signIn(context,planner);

  await goal('review-newer-scheduled-run-preserves-older',async row=>{
    const due=new Date(Math.ceil((Date.now()+65000)/60000)*60000);
    row.due_at=due.toISOString();
    const cron=due.getUTCMinutes()+' '+due.getUTCHours()+' * * *';
    const path=await task(page,'daily with result',true,{schedule_cron:cron,schedule_timezone:'UTC'});
    const schedule=(await api(path,planner.key)).data;
    assert.equal(schedule.schedule_cron,cron);
    assert.equal(schedule.schedule_timezone,'UTC');
    await test(page,'task-strip-allow').click();
    const [granted]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/grants'),
      test(page,'task-grant-confirm').click(),
    ]);
    row.grant_http=granted.status();
    assert.equal(granted.status(),201);
    row.start_http=await start(page,path);
    const prior=await waitRun(path);
    row.prior=brief(prior);
    assert.equal(prior.trigger,'manual');
    assert.equal(prior.state,'result_ready');
    assert.ok(Date.now()<due.getTime(),'manual result reached review before the due time');
    await test(page,'task-review-section').waitFor();
    await shot(page,'daily-unresolved-before-due');
    save();
    const next=await waitRun(path,prior.id,230000);
    row.next=brief(next);
    assert.equal(next.trigger,'cron');
    assert.equal(next.state,'result_ready');
    const old=(await api('/v1/task-runs/'+prior.id,planner.key)).data;
    row.prior_after_due=brief(old.run??old);
    assert.equal(row.prior_after_due.state,'result_ready');
    const history=(await api(path+'/schedule-occurrences',planner.key)).data;
    row.occurrence=history.items.find(item=>item.task_run_id===next.id);
    assert.ok(row.occurrence,'Native schedule receipt links the next task run');
    await page.reload();
    const section=test(page,'task-review-section');
    await section.waitFor();
    const original=(await api('/v1/conversations/'+prior.conversation_id,planner.key)).data;
    const oldEvidence=original.playbook?.plan??original.messages;
    await shot(page,'newer-review-before-confirmation');
    const [decision]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/complete')),
      section.getByRole('button',{name:'Looks good',exact:true}).click(),
    ]);
    row.decision={http:decision.status(),path:new URL(decision.url()).pathname};
    assert.equal(row.decision.path,'/v1/task-runs/'+next.id+'/complete');
    assert.equal(row.decision.http,200);
    const oldAfter=(await api('/v1/task-runs/'+prior.id,planner.key)).data;
    const nextAfter=(await api('/v1/task-runs/'+next.id,planner.key)).data;
    row.after={old:brief(oldAfter),newer:brief(nextAfter),confirmedBy:nextAfter.completed_by};
    assert.equal(oldAfter.state,'result_ready');
    assert.equal(nextAfter.state,'completed');
    assert.equal(nextAfter.completed_by,planner.id);
    const reopened=(await api('/v1/conversations/'+prior.conversation_id,planner.key)).data;
    assert.deepEqual(reopened.playbook?.plan??reopened.messages,oldEvidence);
    row.olderEvidenceUnchanged=true;
    const audit=(await api('/v1/audit-log?task_id='+path.split('/').at(-1),boot.api_key)).data.items;
    row.audit=audit.filter(event=>event.action.startsWith('task_run.')).map(({action,actor_id,resource_id,metadata})=>
      ({action,actor_id,resource_id,run:metadata?.task_run_id}));
    await shot(page,'newer-confirmed');
  });
} finally {
  await browser.close();
}
