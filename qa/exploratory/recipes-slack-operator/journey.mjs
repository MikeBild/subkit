import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const env=process.env;
const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
const base=new URL(env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const raw=readFileSync(env.QA_SLACK_TEMPLATES);
const template=JSON.parse(raw).find(item=>item.slug==='slack');
const output=env.QA_FIRST_OUTPUT;
const report={release:env.QA_RELEASE_TAG,catalog_sha256:createHash('sha256').update(raw).digest('hex'),cases:[],http:[],ledger:[]};
const token=randomUUID();
const target='CQA_INCIDENT',other='CQA_INCIDENTS',user='UQA_TEAMMATE';
const seeded=[{id:target,name:'incident-response',messages:[{ts:'1795482000.001001',text:'Target channel opening note'}],members:[]},
  {id:other,name:'incidents-response',messages:[{ts:'1795482000.001002',text:'Neighbor channel only'}],members:[]}];
let channels=structuredClone(seeded);
const save=()=>writeFileSync(join(output,'observations.json'),JSON.stringify(report,null,2)+'\n');
let admin,member,browser,reviewer,memberPage,connector;
const reply=(res,status,payload)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(payload));
const receiver=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/ledger')return reply(res,200,report.ledger);
 const authorized=req.headers.authorization==='Bearer '+token;
 if(url.pathname==='/_qa/state'&&authorized)return reply(res,200,channels);
 let raw='';
 for await(const chunk of req)raw+=chunk;
 let body=null;
 try{if(raw)body=JSON.parse(raw);}catch{}
 const query=Object.fromEntries(url.searchParams), path=url.pathname;
 const entry={path,method:req.method,query,body,authorization_present:Boolean(req.headers.authorization),authorized,at:Date.now(),
   route_kind:path==='/'?'connector-probe':'recipe-or-unexpected'};
 report.ledger.push(entry);
 let result;
 const channel=channels.find(c=>c.id===(body?.channel??query.channel));
 if(authorized){
  if(path==='/conversations.history'&&req.method==='GET'&&channel&&query.limit==='100')
    result={ok:true,messages:channel.messages.slice().reverse(),has_more:false,response_metadata:{next_cursor:''}};
  if(path==='/chat.postMessage'&&req.method==='POST'&&channel&&typeof body.text==='string'){
    const post={ts:'1795482000.'+String(100000+channel.messages.length),text:body.text};
    channel.messages.push(post);result={ok:true,channel:channel.id,...post,message:post};
  }
  if(path==='/chat.update'&&req.method==='POST'&&channel&&typeof body.text==='string'){
    const post=channel.messages.find(m=>m.ts===body.ts);
    if(post){post.text=body.text;result={ok:true,channel:channel.id,...post,message:post};}
  }
  if(path==='/conversations.create'&&req.method==='POST'&&body?.name==='qa-incident-handoff'&&!channels.some(c=>c.name===body.name)){
    const row={id:'CQA_NEW_HANDOFF',name:body.name,messages:[],members:[]};
    channels.push(row);result={ok:true,channel:{id:row.id,name:row.name,is_channel:true}};
  }
  if(path==='/conversations.invite'&&req.method==='POST'&&channel?.id==='CQA_NEW_HANDOFF'&&body.users===user){
    if(!channel.members.includes(user))channel.members.push(user);
    result={ok:true,channel:{id:channel.id,name:channel.name}};
  }
 }
 entry.status=200;
 entry.slack_ok=Boolean(result);
 entry.result=structuredClone(result??{ok:false,error:authorized?'invalid_arguments':'not_authed'});
 return reply(res,entry.status,entry.result);
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+receiver.address().port;
const state=()=>fetch(origin+'/_qa/state',{headers:{authorization:'Bearer '+token}}).then(r=>r.json());
const goals=[
 {id:'recipe-slack-revise-same-announcement',expected:'Post, wait, then edit the same incident message and leave the similarly named channel alone.',recipes:['post-then-pause-then-edit']},
 {id:'slack-operator-onboard-exact-new-channel',expected:'Create the incident handoff channel and invite the selected teammate to its returned stable ID.',recipes:['create-channel','invite-user']},
 {id:'slack-operator-read-history-of-exact-channel',expected:'Read the intended incident channel history without returning a similarly named channel’s messages.',recipes:['channel-history']},
];
const inputs={
 'post-then-pause-then-edit':{channel:target,initial_text:'Incident open',final_text:'Incident mitigated'},
 'create-channel':{name:'qa-incident-handoff'},'invite-user':{channel:'CQA_NEW_HANDOFF',users:user},
 'channel-history':{channel:target},
};
async function api(path,{method='GET',body,status=200,key=member}={}){
  const response=await fetch(new URL(path,base),{method,headers:{...(key&&{authorization:'Bearer '+key}),
    ...(body!==undefined&&{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>null);
  report.http.push({method,path,status:response.status,code:data?.code??null});
  assert.equal(response.status,status,method+' '+path+' '+(data?.code??''));
  return data;
}
async function signIn(key){
  const context=await browser.newContext({locale:'en-US',viewport:{width:1440,height:960}});
  await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base.href);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(key);
  const [login]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav=page.getByTestId('nav-workflows').filter({visible:true}),skip=page.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.first().waitFor();
  return page;
}
async function shot(page,name){
  await page.screenshot({path:join(output,name+'.png'),animations:'disabled',
    mask:[page.getByText(/@example\.test/).filter({visible:true})]});
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let model,invocation;
async function configureModel(tenant) {
  const modelCredential = randomUUID();
  model = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' ||
      req.headers.authorization !== 'Bearer ' + modelCredential) {
      res.writeHead(404).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const toolName = invocation?.tool ?? 'call_connector';
    const prior = body.messages.some(message => message.tool_calls?.some(call => call.function.name === toolName));
    const user = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content);
    const allowed = body.tools?.some(tool => tool.function.name === toolName);
    const call = invocation && user?.includes(invocation.marker) && !prior && allowed ? {
      index: 0, id: 'call_' + invocation.marker, type: 'function',
      function: { name: toolName, arguments: JSON.stringify(invocation.args) },
    } : null;
    if (invocation && user?.includes(invocation.marker)) invocation.modelEvents.push({ offered: allowed, requested: Boolean(call), prior });
    const meta = { id: 'slack-fixture-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic Slack operation finished.';
    const finish = call ? 'tool_calls' : 'stop';
    const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...meta, usage,
        object: 'chat.completion', choices: [{ index: 0, finish_reason: finish,
          message: { role: 'assistant', content, ...(call && { tool_calls: [call] }) } }] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frame = (choices, extra) => res.write('data: ' + JSON.stringify({ ...meta,
      object: 'chat.completion.chunk', choices, ...extra }) + '\n\n');
    frame([{ index: 0, delta: { role: 'assistant', ...(call ? { tool_calls: [call] } : { content }) }, finish_reason: null }]);
    frame([{ index: 0, delta: {}, finish_reason: finish }]);
    frame([], { usage });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const set = (path, value, workspace = false) => api('/v1/settings/' + path + (workspace ? '?tenant=' + tenant : ''),
    { method: 'PUT', key:admin, body: { value } });
  await set('llm.providers.openai.base_url', 'http://127.0.0.1:' + model.address().port + '/v1');
  await set('llm.providers.openai.api_key', modelCredential);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', true);
  await set('llm.provider', 'openai', true);
  await set('llm.api_key', modelCredential, true);
  const revision = (await api('/v1/settings',{key:admin})).active_revision;
  for (let i = 0; i < 35; i++) {
    if (readFileSync('engine.log', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) break;
    await sleep(250);
  }
}


async function cockpitRun(draft,definition,input,receipt,offset){
  const marker='slack-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+definition.slug,args:input,modelEvents:[]};
  receipt.model_events=invocation.modelEvents;
  await memberPage.goto(base.origin+'/cockpit/chat/new');
  await memberPage.getByTestId('chat-composer-input').fill('Run the selected synthetic Slack operation. Reference '+marker);
  await memberPage.getByTestId('chat-composer-submit').click();
  const allow=memberPage.getByRole('button',{name:'Run once',exact:true}).first();
  const writes=definition.steps.some(step=>step.kind==='request'&&step.method!=='GET');
  const list=async()=>{
    const rows=await api('/v1/executions?workflow_id='+draft.workflow_id);
    return (rows.items??rows).find(v=>['failed','succeeded'].includes(v.status)&&v.outcome?.kind!=='held'&&(!writes||v.hold_writes!==true));
  };
  for(let i=0;i<100;i++){
    if(await allow.isVisible()&&!receipt.one_shot_http){
      assert.equal(report.ledger.length,offset);
      await shot(memberPage,definition.slug+'-run-once');
      const [decision]=await Promise.all([memberPage.waitForResponse(r=>r.request().method()==='POST'&&
        /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
      receipt.one_shot_http=decision.status();
      assert.equal(decision.status(),200);
    }
    const run=await list();
    if(run){receipt.model_events=invocation.modelEvents;return {execution_id:run.execution_id??run.id};}
    await sleep(250);
  }
  throw new Error('No real Cockpit execution for selected recipe');
}
async function attempt(spec,variant,stock,input,row){
  const definition=structuredClone(stock);
  definition.slug='qa-slack-'+spec.recipe+'-'+variant;
  if(variant==='bound'){
    for(const step of definition.steps.filter(item=>item.kind==='request')){
      step.path=step.url.replace('${connector.slack.base_url}','');
      delete step.url;
      step.connector_id=connector.id;
      step.boundary={variables:step.id==='hist'?{'input.channel':{class:'identifier'}}:{},max_body_bytes:step.body?4096:0,max_calls:2};
    }
  }
  const receipt={recipe:spec.recipe,recipe_id:'slack/'+spec.recipe,variant,input,status:'inconclusive',definition};
  row.measurements.push(receipt);
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
  receipt.installed={workflow:draft.workflow_id,version:draft.version_id};
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',{key:admin});
  receipt.preview={eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues,digest:preview.digest};
  await reviewer.goto(base.origin+'/cockpit/workflows/'+draft.workflow_id+'#workflow-automation');
  await reviewer.getByTestId('workflow-automation').getByRole('button',{name:/approve/i}).first().click();
  const grant=preview.eligible_for_repeated_runs===true;
  const button=reviewer.getByTestId(grant?'authority-grant-confirm':'authority-activate-only').filter({visible:true}).first();
  await button.waitFor();
  await shot(reviewer,spec.recipe+'-'+variant+'-review');
  const endpoint=grant?'/execution-authorities':'/activate-draft';
  const [approval]=await Promise.all([reviewer.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+endpoint),button.click()]);
  receipt.review_http=approval.status();
  assert.ok(approval.ok(),'Cockpit review HTTP '+approval.status());
  const granted=await approval.json();
  assert.equal((await api(path)).current_version_id,draft.version_id);
  const ledger=async()=>await (await fetch(origin+'/ledger')).json();
  const offset=(await ledger()).length;
  const invoked=await cockpitRun(draft,definition,input,receipt,offset);
  assert.ok(invoked.execution_id,'saved workflow invocation returned an execution ID');
  const executionPath='/v1/executions/'+invoked.execution_id;
  let execution;
  for(let i=0;i<30;i++){
    execution=await api(executionPath);
    if(['succeeded','failed','aborted','timed_out'].includes(execution.status)) break;
    await sleep(300);
  }
  assert.equal(execution.workflow_version_id,draft.version_id);
  receipt.persisted_input=execution.input;
  assert.deepEqual(execution.input??{},input);
  const steps=(await api(executionPath+'/steps')).items.map(({step_key,status,output_preview,error})=>({step_key,status,output_preview,error}));
  receipt.execution={id:execution.id,status:execution.status,hold_writes:execution.hold_writes,outcome:execution.outcome};
  receipt.steps=steps;
  const requests=(await ledger()).slice(offset);
  receipt.receiver=requests.filter(event=>event.route_kind!=='connector-probe');
  receipt.connector_probes=requests.filter(event=>event.route_kind==='connector-probe');
  const step=steps.filter(s=>s.output_preview!==null&&s.output_preview!==undefined).at(-1);
  const observed=step?.output_preview;
  receipt.actual=observed?.data??observed?.body??observed??null;
  if(execution.status==='failed'||receipt.receiver.some(event=>!event.slack_ok))receipt.status='failed';
  else if(execution.outcome?.kind==='held'&&!receipt.receiver.length)receipt.status='held';
  else if(execution.status==='succeeded'&&receipt.receiver.length&&receipt.receiver.every(e=>e.status===200&&e.slack_ok))
    receipt.status='passed';
  const reopened = await memberPage.context().newPage();
  try {
    await reopened.goto(base.origin+'/cockpit/runs/'+execution.id);
    await reopened.getByTestId('run-detail-steps').waitFor();
    if(receipt.status==='passed'){
      receipt.visible_timeline=await reopened.getByTestId('run-detail-steps').innerText();
      if(spec.recipe==='channel-history'){
        await reopened.getByTestId('run-detail-step-0').click();
        const details=reopened.getByTestId('run-step-technical');
        await details.getByText('Technical details',{exact:true}).first().click();
        receipt.visible_history=await details.getByTestId('run-step-output').innerText();
        assert.match(receipt.visible_history,/Target channel opening note/);
        assert.doesNotMatch(receipt.visible_history,/Neighbor channel only/);
      }
    }
    await shot(reopened,spec.recipe+'-'+variant+'-execution');
  } finally {
    await reopened.close();
  }
  save();
  return receipt;
}

try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',key:null,body:{token:env.QA_FIRST_BOOTSTRAP,
    admin_email:'slack-owner@example.test',tenant_name:'Synthetic Slack Workspace',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  const analyst=await api('/v1/identity/users',{method:'POST',status:201,key:admin,body:{
    email:'slack-operator@example.test',display_name:'Synthetic Slack Operator',role:'member',invite:{}}});
  const redeemed=await api('/v1/identity/invites/redeem',{method:'POST',key:null,body:{token:analyst.invite.plaintext_token}});
  member=redeemed.api_key;
  const browserKey=async id=>(await api('/v1/identity/api-keys',{method:'POST',status:201,key:admin,body:{
    owner_kind:'user',owner_id:id,name:'Disposable Slack reviewer session',expires_at:new Date(Date.now()+45*60000).toISOString()}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',key:admin,body:{value:'permissive'}});
  for(let i=0;i<15;i++){
    report.egress=(await api('/v1/settings/egress.mode',{key:admin})).value;
    if(report.egress==='permissive')break;
    await sleep(600);
  }
  assert.equal(report.egress,'permissive');
  connector=await api('/v1/connectors',{method:'POST',status:201,key:admin,body:{name:'Owned Slack API fixture',slug:'slack',
    driver:'http',environment:'dev',auth_type:'bearer',base_url:origin,template_slug:'slack',template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,key:admin,body:{mode:'bearer',token}});
  const saved=await api('/v1/connectors/'+connector.id,{key:admin});
  assert.equal(saved.base_url.replace(/\/$/,''),origin);
  report.saved_binding={id:saved.id,slug:saved.slug,template_slug:saved.template_slug,environment:saved.environment,base:'loopback'};
  await configureModel(boot.tenant_id);
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  reviewer=await signIn(await browserKey(boot.user_id));
  memberPage=await signIn(await browserKey(analyst.id));
  for(const goal of goals){
    const row={id:goal.id,expected:goal.expected,status:'inconclusive',measurements:[],controls:{}};
    report.cases.push(row);
    for(const variant of ['stock','bound']){
      channels=structuredClone(seeded);
      const before=await state();
      try{
        for(const recipe of goal.recipes){
          const live=await api('/v1/connector-templates/slack/recipes/'+recipe);
          assert.equal(live.slug,recipe);
          assert.deepEqual(live.workflow,template.recipes.find(r=>r.slug===recipe).workflow);
          const create=row.measurements.find(m=>m.recipe==='create-channel'&&m.variant===variant);
          const input=recipe==='invite-user'&&create?.status==='passed'?{...inputs[recipe],channel:create.actual.channel.id}:inputs[recipe];
          await attempt({recipe},variant,live.workflow,input,row);
        }
        const matching=row.measurements.filter(m=>m.variant===variant);
        const after=await state();
        row.controls[variant]={before,after};
        if(matching.some(m=>m.status==='failed')){
          if(variant==='stock')row.status='failed';
          continue;
        }
        assert.ok(matching.every(m=>m.status==='passed'));
        assert.deepEqual(after.find(c=>c.id===other),before.find(c=>c.id===other));
        if(goal.recipes[0]==='post-then-pause-then-edit'){
          const [post,edit]=matching[0].receiver;
          assert.equal(post.path,'/chat.postMessage'); assert.equal(edit.path,'/chat.update');
          assert.equal(edit.body.ts,post.result.ts);assert.ok(edit.at-post.at>=2900);
          assert.deepEqual(after.find(c=>c.id===target).messages.slice(-1),[{ts:post.result.ts,text:'Incident mitigated'}]);
        }else if(goal.recipes[0]==='create-channel'){
          assert.deepEqual(after.find(c=>c.id==='CQA_NEW_HANDOFF').members,[user]);
          assert.equal(matching[1].receiver[0].body.channel,matching[0].actual.channel.id);
        }else{
          const expected=before.find(c=>c.id===target).messages.slice().reverse();
          assert.deepEqual(Array.isArray(matching[0].actual)?matching[0].actual:matching[0].actual.messages,expected);
          assert.equal(matching[0].receiver[0].query.channel,target);
        }
        row.controls[variant].verified=true;
        if(variant==='stock')row.status='passed';
      }catch(error){
        row.controls[variant]={...(row.controls[variant]??{}),error:String(error.message).split('\n')[0].replaceAll(token,'[redacted]').replace(/https?:\/\/\S+/g,'[loopback]').slice(0,240)};
      }
      save();
    }
  }
}catch(error){
  report.blocker=String(error.message).split('\n')[0].replaceAll(token,'[redacted]').replace(/https?:\/\/\S+/g,'[loopback]').slice(0,240);
  process.exitCode=1;
}finally{
  await browser?.close();
  if(model?.listening)await new Promise(resolve=>model.close(resolve));
  receiver.closeAllConnections();
  await new Promise(resolve=>receiver.close(resolve));
  report.finished=new Date().toISOString();
  save();
}
