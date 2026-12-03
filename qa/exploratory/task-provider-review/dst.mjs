import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {base,boot,planner,browser,test,api,shot,signIn,goal} from './harness.mjs';

const workspaceZone='Europe/London';
const scheduleZone='Europe/Berlin';
const dateLabel=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
const dates=[
  {name:'spring-before', local:'03/27/2027, 03:30', anchor:'2027-03-27T00:00:00Z', next:'2027-03-27T02:30:00.000Z'},
  {name:'spring-after',local:'03/28/2027, 03:30',anchor:'2027-03-28T00:00:00Z',next:'2027-03-28T01:30:00.000Z'},
  {name:'fall-before',local:'10/30/2027, 03:30',anchor:'2027-10-30T00:00:00Z',next:'2027-10-30T01:30:00.000Z'},
  {name:'fall-after',local:'10/31/2027, 03:30',anchor:'2027-10-31T00:00:00Z',next:'2027-10-31T02:30:00.000Z'},
];
function facts(task){
  return {id:task.id,cron:task.schedule_cron,zone:task.schedule_timezone,
    once:task.schedule_run_at,next:task.next_start_at};
}
function cliGet(id){
 const out=spawnSync(process.env.QA_FIRST_CLI,['tasks','get',id,'--json'],{encoding:'utf8',timeout:15000,
   env:{PATH:process.env.PATH,HOME:process.env.QA_FIRST_CLI_HOME,SUBKIT_ENGINE_URL:base.origin,
     SUBKIT_API_KEY:planner.key,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}});
 assert.equal(out.status,0,'Released tasks get failed');
 return facts(JSON.parse(out.stdout));
}
async function zone(page){
 const id='task-schedule-zone';
 await test(page,id).click();
 await test(page,id+'-search').fill('Berlin');
 await page.locator('[data-testid="'+id+'-option"][data-zone="'+scheduleZone+'"]').click();
}
async function openDraft(page, label, mode){
 await page.goto(base.origin+'/cockpit/tasks');
 await test(page,'tasks-new').click();
 await page.locator('#task-form-goal').fill('Review synthetic time '+label);
 await page.locator('#task-form-done-when').fill('Report one isolated fixture time.');
 await test(page,'task-form-more-toggle').click();
 await test(page,'task-schedule-option-'+mode).click();
 await zone(page);
}
async function saveTask(page){
 const [response]=await Promise.all([
   page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/tasks'),
   page.getByRole('dialog').locator('button[type=submit]').click(),
 ]);
 assert.equal(response.status(),201);
 const data=await response.json();
 return {id:data.id,posted:facts(response.request().postDataJSON())};
}
function expectedInstant(date){
 return dateLabel.format(new Date(date.next));
}
try{
 const updated=await api('/v1/identity/workspace',boot.api_key,'PATCH',{timezone:workspaceZone});
 assert.equal(updated.data.timezone,workspaceZone);
 const primary=await signIn(await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}}),planner);
 const workspace=await primary.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap').then(r=>r.json())).tenant.timezone);
 assert.equal(workspace,workspaceZone);
 await goal('persist-unambiguous-once-times-across-dst',async row=>{
   row.workspaceZone=workspace;row.scheduleZone=scheduleZone;row.displayZone='UTC';row.samples=[];
   for(const date of dates){
     const sample={...date};
     row.samples.push(sample);
     await openDraft(primary,date.name,'once');
     const input=test(primary,'task-schedule-run-at');
     await input.fill(date.local);
     await input.press('Tab');
     sample.preview=await test(primary,'task-schedule-preview').innerText();
     sample.expectedPreview=expectedInstant(date);
     await shot(primary,'once-'+date.name);
     const task=await saveTask(primary);
     sample.posted=task.posted;
     sample.api=facts((await api('/v1/tasks/'+task.id,planner.key)).data);
     sample.cli=cliGet(task.id);
     sample.runs=(await api('/v1/tasks/'+task.id+'/runs',planner.key)).data.total;
     assert.equal(sample.preview.includes(sample.expectedPreview),true, sample.preview);
     assert.equal(sample.posted.zone,scheduleZone);
     assert.equal(sample.posted.once,date.next);
     assert.equal(sample.api.once,date.next);
     assert.equal(sample.api.next,date.next);
     assert.equal(sample.api.zone,scheduleZone);
     assert.equal(sample.cli.once,date.next);
     assert.equal(sample.cli.zone,scheduleZone);
     assert.equal(sample.runs,0);
     await primary.goto(base.origin+'/cockpit/tasks/'+task.id);
     await test(primary,'task-menu').click();
     await test(primary,'task-menu-edit').click();
     await test(primary,'task-form-more-toggle').click();
     sample.reopened={value:await test(primary,'task-schedule-run-at').inputValue(),
       preview:await test(primary,'task-schedule-preview').innerText()};
     assert.match(sample.reopened.value,/0?3:30/);
     assert.ok(sample.reopened.preview.includes(sample.expectedPreview));
     await primary.keyboard.press('Escape');
     await primary.getByRole('dialog').waitFor({state:'hidden'});
   }
 });
 await goal('preview-repeating-local-time-across-dst',async row=>{
   row.workspaceZone=workspace;row.scheduleZone=scheduleZone;row.clockBoundary='Browser Date only';row.samples=[];
   for(const date of dates){
     const page=await primary.context().newPage();
     try{
       await page.clock.setFixedTime(new Date(date.anchor));
       await openDraft(page,'daily '+date.name,'daily');
       await page.locator('#task-schedule-time').fill('03:30');
       const rendered=await test(page,'task-schedule-preview').innerText();
       row.samples.push({anchor:date.anchor,expectedUtc:date.next,expectedDisplay:expectedInstant(date),rendered});
       await shot(page,'daily-'+date.name);
       assert.ok(rendered.includes(expectedInstant(date)),rendered);
     }finally{ await page.close(); }
   }
   // Persist using the real browser and Engine clocks.
   await openDraft(primary,'daily persisted','daily');
   await primary.locator('#task-schedule-time').fill('03:30');
   const saved=await saveTask(primary);
   row.persisted=facts((await api('/v1/tasks/'+saved.id,planner.key)).data);
   row.cli=cliGet(saved.id);
   row.runs=(await api('/v1/tasks/'+saved.id+'/runs',planner.key)).data.total;
   assert.equal(row.persisted.cron,'30 3 * * *');
   assert.equal(row.persisted.zone,scheduleZone);
   assert.equal(row.cli.cron,row.persisted.cron);
   assert.equal(row.cli.zone,scheduleZone);
   assert.equal(row.runs,0);
   const local=new Intl.DateTimeFormat('en-GB',{timeZone:scheduleZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
   assert.equal(local.format(new Date(row.persisted.next)),'03:30');
 });
 const ambiguous=[];
 for(const [label,local] of [['gap','03/28/2027, 02:30'],['fold','10/31/2027, 02:30']]){
   await openDraft(primary,'observational '+label,'once');
   const field=test(primary,'task-schedule-run-at');
   await field.fill(local);
   await field.press('Tab');
   const preview=test(primary,'task-schedule-preview');
   const dialog=primary.getByRole('dialog');
   ambiguous.push({label,local,field:await field.inputValue(),
     preview:await preview.isVisible()?await preview.innerText():null,
     saveEnabled:await dialog.locator('button[type=submit]').isEnabled()});
   await shot(primary,'unsaved-'+label);
   await primary.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
 }
 writeFileSync('evidence/dst-ambiguous.json',JSON.stringify({asserted:false,ambiguous},null,2)+'\n');
}finally{ await browser.close(); }
