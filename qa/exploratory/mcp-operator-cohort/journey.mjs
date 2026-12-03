import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {Client} from '../mcp-member-task/client.mjs';

const {QA_BASE:base,QA_FIRST_OUTPUT:out}=process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const report={release:process.env.QA_RELEASE_TAG,engine:process.env.QA_FIRST_ENGINE_SHA,
  cli:process.env.QA_FIRST_CLI_SHA,machine:process.env.QA_FIRST_MACHINE_SHA,wire:[],http:[],cases:[]};
let key,browser,page,activeCase;
async function api(path,{method='GET',body,status=200,credential=key}={}){
  const response=await fetch(base+path,{method,headers:{...(credential&&{authorization:'Bearer '+credential}),
    ...(body!==undefined&&{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),
    signal:AbortSignal.timeout(15000)});
  const value=await response.json();
  report.http.push({method,path,status:response.status,code:value.code});
  assert.equal(response.status,status,method+' '+path+' '+(value.code??''));
  return value;
}
const save=()=>writeFileSync(out+'/observations.json',JSON.stringify(report,null,2)+'\n');
async function mcp(client,tool,args){
  const value=await client.call(tool,args);
  if(value.ok!==true) activeCase.toolError={tool,result:value};
  assert.equal(value.ok,true,JSON.stringify(value));
  return value.data;
}
async function approve(client,tool,args){
  const pending=await client.call(tool,args);
  if(pending.status!=='needs_confirm'){
    if(pending.ok!==true) activeCase.toolError={tool,result:pending};
    assert.equal(pending.ok,true,JSON.stringify(pending));
    return pending.data;
  }
  activeCase.approval='needs_confirm';
  const url=new URL(pending.approval_url,base);
  assert.equal(url.origin,base);
  await page.goto(url.href);
  await page.getByRole('button',{name:'Allow once',exact:true}).click();
  await page.getByRole('heading',{name:'Allowed once',exact:true}).waitFor();
  activeCase.approval='Allow once clicked and confirmed in Cockpit';
  return mcp(client,'confirm_tool_call',{tool,confirm_id:pending.tool_call_id});
}
async function goal(id,expected,run){
  const row={id,expected,status:'inconclusive'};
  activeCase=row;
  report.cases.push(row);
  try{await run(row);row.status='passed';}
  catch(error){row.diagnostic=String(error.message).replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,2000);process.exitCode=1;}
  finally{save();}
}
const shot=name=>page.screenshot({path:out+'/'+name+'.png',mask:[page.locator('input[type=password],input[name=api_key]')]});
async function signIn(credential){
  const current=await browser.newPage({locale:'en-US',viewport:{width:1440,height:950}});
  await current.goto(base);
  await current.getByTestId('auth-provider-api-key').click();
  const field=current.locator('input[name=api_key]').filter({visible:true}).first();
  await field.fill(credential);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await current.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=current.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:3500}).then(()=>true,()=>false)) await skip.click();
  return current;
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{
    token:process.env.QA_FIRST_BOOTSTRAP,admin_email:'mcp-operator@example.test',tenant_name:'Synthetic Operations QA',
    llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const makeKey=async(name,scopes)=>(await api('/v1/identity/api-keys',{method:'POST',status:201,
    body:{owner_kind:'user',owner_id:boot.user_id,name,scopes}})).plaintext_key;
  const browserKey=await makeKey('Browser',['*']);
  key=browserKey;
  const readKey=await makeKey('MCP Read',['*']);
  const adminKey=await makeKey('MCP Administration',['*','mcp:authoring','mcp:admin']);
  await api('/v1/settings/server.public_base_url',{method:'PUT',body:{value:base}});
  const admin=new Client(base,'operator-admin',adminKey,report.wire);
  const reader=new Client(base,'operator-read',readKey,report.wire);
  report.sessions=[];
  for(const client of [admin,reader]){
    const init=await client.initialize();
    const tools=await client.refresh();
    report.sessions.push({persona:client.persona,protocol:init.protocolVersion,server:init.serverInfo,
      identity:(await client.call('whoami',{})).data?.actor_id,
      tools:tools.map(({name,inputSchema})=>({name,inputSchema}))});
  }
  assert.ok(admin.session && reader.session && admin.session!==reader.session);
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  page=await signIn(browserKey);

  await goal('mcp-curator-rename-exact-guide-with-content-and-sibling-retained',
    'Rename only the selected handbook. Preserve its content, history and similarly named sibling.',async row=>{
    const seed=(name,content)=>api('/v1/knowledge-sources/inline',{method:'POST',status:201,body:{name,content}});
    const a=await seed('North dispatch draft','# North dispatch\n\nQueue Blue checks at 08:00.');
    const b=await seed('North dispatch appendix','# Appendix\n\nQueue Green checks at 09:00.');
    const path=id=>'/v1/knowledge-sources/'+id;
    const snapshot=async id=>({source:await api(path(id)),content:await api(path(id)+'/content'),history:await api(path(id)+'/history')});
    row.before={target:await snapshot(a.id),sibling:await snapshot(b.id)};
    const title='North dispatch handbook';
    await approve(admin,'update_knowledge_source',{id:a.id,name:title});
    const reopened=await mcp(reader,'get_knowledge_source',{id:a.id});
    row.after={target:await snapshot(a.id),sibling:await snapshot(b.id),mcp:reopened};
    assert.equal(row.after.target.source.name,title);
    assert.ok(JSON.stringify(reopened).includes(title));
    assert.deepEqual(row.after.target.content,row.before.target.content);
    assert.deepEqual(row.after.target.history,row.before.target.history);
    assert.deepEqual(row.after.sibling,row.before.sibling);
    await page.goto(base+'/cockpit/knowledge/'+a.id);
    await page.getByText(title,{exact:true}).first().waitFor();
    await shot('renamed-knowledge-source');
  });

  await goal('mcp-planner-tighten-existing-task-time-budget-without-starting',
    'Tighten the selected existing task time budget before dispatch. Preserve its criterion and sibling and leave both tasks unstarted.',async row=>{
    const create=name=>{
      const goal='Review the dispatch manifest.',done_when='Report the total.';
      return api('/v1/tasks',{method:'POST',status:201,body:{name,goal,done_when,environment:'dev',max_turns:8,run_deadline_minutes:20,
        bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false},
        plan:{title:name,goal,cancelled:false,completion_step_id:null,steps:[{id:'review',label:'Review manifest',
          criterion:{kind:'assessment',description:done_when,result:null},depends_on:[],evidence_ids:[],
          note:null,progress:'open',next_action:null}]}}});
    };
    const a=await create('Dispatch review North'),b=await create('Dispatch review South');
    const path=id=>'/v1/tasks/'+id;
    const snapshot=async id=>({task:await api(path(id)),runs:(await api(path(id)+'/runs')).total});
    row.before={target:await snapshot(a.id),sibling:await snapshot(b.id)};
    const before=await mcp(reader,'get_task',{id:a.id});
    const newDeadline=12;
    row.change=await approve(admin,'save_task',{task_id:a.id,expected_revision:before.task?.revision??before.revision,run_deadline_minutes:newDeadline});
    row.after={target:await snapshot(a.id),sibling:await snapshot(b.id),mcp:await mcp(reader,'get_task',{id:a.id})};
    assert.equal(row.after.target.task.run_deadline_minutes,newDeadline);
    assert.equal(row.after.target.task.done_when,row.before.target.task.done_when);
    assert.equal(row.after.target.task.max_turns,row.before.target.task.max_turns);
    assert.ok(row.after.target.task.revision>row.before.target.task.revision);
    assert.equal((row.after.mcp.task??row.after.mcp).run_deadline_minutes,newDeadline);
    assert.equal(row.after.target.runs,0);
    assert.deepEqual(row.after.sibling,row.before.sibling);
    await page.goto(base+'/cockpit/tasks/'+a.id);
    await page.getByTestId('detail-tasks').waitFor();
    await shot('revised-task');
  });

  await goal('mcp-maintainer-isolate-failed-run-and-identify-version-step',
    'Filter failed runs to the intended workflow and trace the exact failure version and step despite a neighboring workflow.',async row=>{
    async function create(name,slug,step){
      const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{name,slug,
        steps:[{id:step,kind:'transform',language:'javascript',expression:"throw new Error('Synthetic dispatch fault');"}]}}});
      const path='/v1/workflows/'+draft.workflow_id;
      const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
      const status=await page.evaluate(async ({path,draft,digest})=>{
        const session=await fetch('/v1/cockpit/bootstrap').then(r=>r.json());
        return (await fetch(path+'/activate-draft',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
          body:JSON.stringify({workflow_version_id:draft.version_id,expected_current_version_id:null,
            expected_manifest_digest:digest,execution_environment:'dev'})})).status;
      },{path,draft,digest:preview.digest});
      assert.equal(status,200);
      return {...draft,slug,step};
    }
    const a=await create('North dispatch check','qa-north-dispatch','north_check');
    const b=await create('South dispatch check','qa-south-dispatch','south_check');
    for(const fixture of [a,b]){
      const result=await reader.call('run_workflow',{workflow:fixture.slug,input:{}});
      assert.equal(result.error_code,'transform_error');
      assert.equal(result.details?.status,'failed');
      assert.equal(result.details.failure_step_key,fixture.step);
      fixture.execution_id=result.details.execution_id;
    }
    async function locate(fixture){
      for(let n=0;n<30;n++){
        const result=await mcp(reader,'list_executions',{workflow_id:fixture.workflow_id,status:'failed'});
        if(result.items.length){assert.equal(result.total,1);return result.items[0];}
        await delay(500);
      }
      assert.fail('Failed fixture execution never appeared');
    }
    const target=await locate(a),sibling=await locate(b);
    assert.notEqual(target.id,sibling.id);
    assert.equal(target.id,a.execution_id);
    assert.equal(sibling.id,b.execution_id);
    const diagnosis=await mcp(reader,'get_execution',{id:target.id});
    const http=await api('/v1/executions/'+target.id);
    const steps=(await api('/v1/executions/'+target.id+'/steps')).items;
    row.readback={target,sibling,diagnosis,http,steps};
    assert.equal(diagnosis.execution.workflow_version_id,a.version_id);
    assert.equal(diagnosis.outcome.failed_step.step_key,a.step);
    assert.equal(diagnosis.outcome.error_code,http.outcome.error_code);
    assert.equal(diagnosis.execution.workflow_version_id,http.workflow_version_id);
    assert.equal(steps.find(step=>step.status==='failed').step_key,a.step);
    await page.goto(base+'/cockpit/runs/'+target.id);
    await page.getByTestId('run-detail-steps').waitFor();
    await page.getByTestId('run-detail-step-0').click();
    await shot('failed-run-step');
  });
}catch(error){report.error=String(error.message).replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,2000);process.exitCode=1;}
finally{save();await browser?.close();}
