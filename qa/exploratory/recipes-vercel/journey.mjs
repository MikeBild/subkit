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
const raw=readFileSync(env.QA_VERCEL_TEMPLATES);
const template=JSON.parse(raw).find(item=>item.slug==='vercel');
const output=env.QA_FIRST_OUTPUT;
const report={release:env.QA_RELEASE_TAG,catalog_sha256:createHash('sha256').update(raw).digest('hex'),cases:[],http:[],ledger:[]};
const token=randomUUID();
const project={id:'prj_web_primary',name:'storefront',accountId:'team_qa_primary',framework:'nextjs'};
const otherTeam={id:'prj_web_otherteam',name:'storefront',accountId:'team_qa_other',framework:'nextjs'};
const healthy={uid:'dpl_prod_ready',name:'storefront',projectId:project.id,url:'storefront-ready.vercel.app',target:'production',state:'READY',readyState:'READY',created:1795500000000};
const preview={...healthy,uid:'dpl_preview_new',url:'storefront-preview.vercel.app',target:null,created:1795500200000};
const failed={...healthy,uid:'dpl_prod_failed',url:'storefront-failed.vercel.app',state:'ERROR',readyState:'ERROR',created:1795500100000};
const detail={...failed,id:failed.uid,errorCode:'BUILD_FAILED',errorMessage:'Synthetic build failed: missing generated manifest'};
const page=()=>({pagination:{count:0,next:null,prev:null}});
const recipes={
  'list-projects': {path:'/v10/projects',query:{},input:{},payload:{projects:[project,{id:'prj_web_similar',name:'storefront-preview',accountId:project.accountId}],...page()},visible:[project.id,project.name]},
  'list-deployments': {path:'/v7/deployments',query:{projectId:project.id},input:{project_id:project.id},payload:{deployments:[preview,failed,healthy],...page()},visible:[preview.uid,failed.uid,healthy.uid,'production','ERROR','READY']},
  'get-deployment': {path:'/v13/deployments/'+failed.uid,query:{},input:{deployment_id_or_url:failed.uid},payload:detail,visible:[failed.uid,'ERROR',detail.errorCode,detail.errorMessage]},
};
for(const [slug,spec] of Object.entries(recipes)){
  spec.recipe=slug;
  if(spec.payload.pagination)spec.payload.pagination.count=(spec.payload.projects??spec.payload.deployments).length;
}
const goalSpecs=[
  {id:'vercel-operator-select-latest-healthy-production',steps:['list-projects','list-deployments'],
   goal:'Choose the named project and identify its latest healthy production deployment despite newer preview and failed production deployments.'},
  {id:'vercel-operator-investigate-failed-deployment-by-id',steps:['get-deployment'],
   goal:'Open the stable deployment ID and verify the persisted failure status and reason in a fresh Cockpit view.'},
];
const save=()=>writeFileSync(join(output,'observations.json'),JSON.stringify(report,null,2)+'\n');
let admin,member,browser,reviewer,memberPage,connector;
const otherToken=randomUUID();
const json=(res,status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
const receiver=createServer((req,res)=>{
  if(req.method==='GET'&&req.url==='/ledger')return json(res,200,report.ledger);
  const url=new URL(req.url,'http://127.0.0.1');
  const spec=Object.values(recipes).find(row=>row.path===url.pathname);
  const query=Object.fromEntries(url.searchParams);
  const primary=req.headers.authorization==='Bearer '+token;
  const alternate=req.headers.authorization==='Bearer '+otherToken;
  const scoped=primary||alternate;
  const matches=Boolean(spec&&req.method==='GET'&&JSON.stringify(query)===JSON.stringify(spec.query));
  const status=!scoped?401:!matches?400:alternate&&spec.recipe!=='list-projects'?404:200;
  const payload=status===200?(alternate?{projects:[otherTeam],pagination:{count:1,next:null,prev:null}}:spec.payload)
    :{error:{code:status===401?'unauthorized':status===404?'not_found':'bad_request',message:'Synthetic Vercel fixture refusal'}};
  report.ledger.push({method:req.method,path:url.pathname,query,route_kind:url.pathname==='/'?'connector-probe':'recipe-or-unexpected',authorization_present:Boolean(req.headers.authorization),
    credential_scope:primary?'primary-team':alternate?'other-team':null,matches,status,response:payload});
  return json(res,status,payload);
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+receiver.address().port;
const alternate=await fetch(origin+'/v10/projects',{headers:{authorization:'Bearer '+otherToken}});
assert.equal(alternate.status,200);
assert.deepEqual((await alternate.json()).projects,[otherTeam]);
report.fixture_scope={selected_team:project.accountId,alternate_team:otherTeam.accountId,overlap:project.name};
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
    const meta = { id: 'vercel-fixture-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic deployment lookup finished.';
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
  const marker='vercel-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+definition.slug,args:input,modelEvents:[]};
  receipt.model_events=invocation.modelEvents;
  await memberPage.goto(base.origin+'/cockpit/chat/new');
  await memberPage.getByTestId('chat-composer-input').fill('Run the selected synthetic deployment lookup. Reference '+marker);
  await memberPage.getByTestId('chat-composer-submit').click();
  const allow=memberPage.getByRole('button',{name:'Run once',exact:true}).first();
  const list=async()=>{
    const rows=await api('/v1/executions?workflow_id='+draft.workflow_id);
    return (rows.items??rows).find(v=>['failed','succeeded'].includes(v.status));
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
  definition.slug='qa-vercel-'+spec.recipe+'-'+variant;
  if(variant==='bound'){
    const step=definition.steps[0];
    step.path=step.url.replace('${connector.vercel.base_url}','');
    delete step.url;
    step.connector_id=connector.id;
    step.boundary={variables:spec.recipe==='get-deployment'?{'input.deployment_id_or_url':{class:'identifier'}}:{},max_body_bytes:0,max_calls:1};
  }
  const receipt={recipe:spec.recipe,variant,input,status:'inconclusive',definition};
  row.measurements.push(receipt);
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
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
  receipt.expected=spec.payload;
  const output=steps[0]?.output_preview;
  receipt.actual=output?.data??output?.body??output;
  if(execution.status==='succeeded'&&receipt.receiver.length===1&&receipt.receiver[0].status===200){
    assert.deepEqual(receipt.actual,spec.payload);
    receipt.status='passed';
  }else if(receipt.receiver.length===0&&execution.outcome?.kind==='held'){
    receipt.status='held';
  }else if(execution.status==='failed'){
    receipt.status='failed';
  }
  const reopened = await memberPage.context().newPage();
  try {
    await reopened.goto(base.origin+'/cockpit/runs/'+execution.id);
    await reopened.getByTestId('run-detail-steps').waitFor();
    if(receipt.status==='passed'){
      await reopened.getByTestId('run-detail-step-0').click();
      const technical=reopened.getByTestId('run-step-technical');
      await technical.getByText('Technical details',{exact:true}).first().click();
      receipt.visible_text=await technical.getByTestId('run-step-output').innerText();
      receipt.visible_result=spec.visible.every(text=>receipt.visible_text.includes(text));
      assert.ok(receipt.visible_result,'Fresh Cockpit run contains expected deployment fields');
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
    admin_email:'vercel-owner@example.test',tenant_name:'Synthetic Deployments Workspace',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  const analyst=await api('/v1/identity/users',{method:'POST',status:201,key:admin,body:{
    email:'vercel-operator@example.test',display_name:'Synthetic Deployment Operator',role:'member',invite:{}}});
  const redeemed=await api('/v1/identity/invites/redeem',{method:'POST',key:null,body:{token:analyst.invite.plaintext_token}});
  member=redeemed.api_key;
  const browserKey=async id=>(await api('/v1/identity/api-keys',{method:'POST',status:201,key:admin,body:{
    owner_kind:'user',owner_id:id,name:'Disposable Vercel reviewer session',expires_at:new Date(Date.now()+45*60000).toISOString()}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',key:admin,body:{value:'permissive'}});
  for(let i=0;i<15;i++){
    report.egress=(await api('/v1/settings/egress.mode',{key:admin})).value;
    if(report.egress==='permissive')break;
    await sleep(600);
  }
  assert.equal(report.egress,'permissive');
  connector=await api('/v1/connectors',{method:'POST',status:201,key:admin,body:{name:'Owned Vercel API fixture',slug:'vercel',
    driver:'http',environment:'dev',auth_type:'bearer',base_url:origin,template_slug:'vercel',template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,key:admin,body:{mode:'bearer',token}});
  const saved=await api('/v1/connectors/'+connector.id,{key:admin});
  assert.equal(saved.base_url.replace(/\/$/,''),origin);
  report.saved_binding={id:saved.id,slug:saved.slug,template_slug:saved.template_slug,environment:saved.environment,base:'loopback'};
  await configureModel(boot.tenant_id);
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  reviewer=await signIn(await browserKey(boot.user_id));
  memberPage=await signIn(await browserKey(analyst.id));
  for(const goal of goalSpecs){
    const row={id:goal.id,expected:goal.goal,status:'inconclusive',measurements:[]};
    report.cases.push(row);
    try {
      for(const slug of goal.steps){
        const spec=recipes[slug];
        const published=await api('/v1/connector-templates/vercel/recipes/'+slug);
        assert.deepEqual(published.workflow,template.recipes.find(r=>r.slug===slug).workflow);
        for (const kind of ['stock','bound']) {
          const projectList=row.measurements.find(m=>m.recipe==='list-projects'&&m.variant===kind&&m.status==='passed');
          const selected=projectList?.actual.projects.find(p=>p.name==='storefront');
          const input=slug==='list-deployments'&&selected?{project_id:selected.id}:spec.input;
          await attempt(spec,kind,published.workflow,input,row);
        }
      }
      const variant=(step,kind)=>row.measurements.find(m=>m.recipe===step&&m.variant===kind);
      for(const kind of ['stock','bound']){
        if(!goal.steps.every(slug=>variant(slug,kind)?.status==='passed'&&variant(slug,kind)?.visible_result))continue;
        const selected=goal.steps.length===2 ? variant('list-projects',kind).actual.projects.find(p=>p.name==='storefront') : null;
        if(selected){
          assert.equal(selected.id,project.id);
          const rows=variant('list-deployments',kind).actual.deployments;
          const chosen=rows.filter(d=>d.projectId===selected.id&&d.target==='production'&&d.readyState==='READY')
            .sort((a,b)=>b.created-a.created)[0];
          assert.equal(chosen.uid,healthy.uid);
          row[kind+'_decision']={project:selected.id,healthy_production:chosen.uid,newer:[rows[0].uid,rows[1].uid]};
        }else{
          const reopened=variant('get-deployment',kind).actual;
          assert.equal(reopened.id,failed.uid);
          assert.equal(reopened.readyState,'ERROR');
          assert.equal(reopened.errorMessage,detail.errorMessage);
          row[kind+'_decision']={id:reopened.id,status:reopened.readyState,reason:reopened.errorMessage};
        }
      }
      row.status=row.stock_decision?'passed':row.bound_decision&&row.measurements.some(m=>m.variant==='stock'&&m.status==='failed')?'failed':'inconclusive';
    }catch(error){row.error=String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,250);}
    save();
  }
}catch(error){
  report.blocker=String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,250);
  process.exitCode=1;
}finally{
  await browser?.close();
  if(model?.listening)await new Promise(resolve=>model.close(resolve));
  await new Promise(resolve=>receiver.close(resolve));
  report.finished=new Date().toISOString();
  save();
}
