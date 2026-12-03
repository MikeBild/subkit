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
const raw=readFileSync(env.QA_GA4_TEMPLATES);
const template=JSON.parse(raw).find(item=>item.slug==='google-analytics');
const output=env.QA_FIRST_OUTPUT;
const report={release:env.QA_RELEASE_TAG,catalog_sha256:createHash('sha256').update(raw).digest('hex'),cases:[],http:[],ledger:[]};
const token=randomUUID();
const dates={start_date:'2026-11-10',end_date:'2026-11-16'};
const properties={
  '123456789':{pagePath:[['/overview',91],['/search',18]],sessionSource:[['newsletter',54],['(direct)',29]]},
  '987654321':{pagePath:[['/pricing',74],['/setup',31]],sessionSource:[['partner',38],['google',12]]},
};
const goalSpecs=[
  {recipe:'top-pages',property:'987654321',dimension:'pagePath',metric:'screenPageViews',result:'pages',label:'path',units:'views',
   decision:'Prioritize the highest-viewed page on the selected property for the next content review.'},
  {recipe:'traffic-sources',property:'123456789',dimension:'sessionSource',metric:'sessions',result:'sources',label:'source',units:'sessions',
   decision:'Identify the leading acquisition source for the selected property and its lead over the runner-up.'},
];
const byDimension=Object.fromEntries(goalSpecs.map(spec=>[spec.dimension,spec]));
const save=()=>writeFileSync(join(output,'observations.json'),JSON.stringify(report,null,2)+'\n');
let admin, member, browser, reviewer, memberPage, connector;
const json=(res,status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
const receiver=createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/ledger')return json(res,200,report.ledger);
  const match=/^\/v1beta\/properties\/(\d+):runReport$/.exec(req.url);
  if(req.method==='GET'&&req.url==='/v1beta/properties/0/metadata')return json(res,200,{name:'properties/0/metadata'});
  let text='';
  for await(const chunk of req) text+=chunk;
  let body;
  try{body=JSON.parse(text);}catch{body=null;}
  const spec=byDimension[body?.dimensions?.[0]?.name];
  const property=match?.[1];
  const authorized=req.headers.authorization==='Bearer '+token;
  const correct=Boolean(spec&&properties[property]&&req.method==='POST'&&
    String(req.headers['content-type']).startsWith('application/json')&&
    body.dateRanges?.length===1&&body.dateRanges[0].startDate===dates.start_date&&body.dateRanges[0].endDate===dates.end_date&&
    body.metrics?.length===1&&body.metrics[0].name===spec.metric&&body.dimensions.length===1&&
    body.orderBys?.length===1&&body.orderBys[0].desc===true&&
    body.orderBys[0].metric?.metricName===spec.metric&&[10,'10'].includes(body.limit));
  const status=!authorized?401:!correct?400:200;
  const payload=status===200?{
    dimensionHeaders:[{name:spec.dimension}],metricHeaders:[{name:spec.metric,type:'TYPE_INTEGER'}],
    rows:properties[property][spec.dimension].map(([name,count])=>({dimensionValues:[{value:name}],metricValues:[{value:String(count)}]})),
    rowCount:properties[property][spec.dimension].length,
    metadata:{currencyCode:'USD',timeZone:'Etc/UTC'},kind:'analyticsData#runReport',
  }:{error:{code:status,status:status===401?'UNAUTHENTICATED':'INVALID_ARGUMENT',message:status===401?'Synthetic GA4 fixture bearer missing or invalid':'Synthetic GA4 fixture request mismatch'}};
  report.ledger.push({method:req.method,path:req.url,content_type:req.headers['content-type']??null,authorized,authorization_present:Boolean(req.headers.authorization),contract_matches:correct,body,status,response:payload});
  return json(res,status,payload);
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+receiver.address().port;

async function api(path,{method='GET',body,status=200,key=member}={}){
  const response=await fetch(new URL(path,base),{method,headers:{...(key&&{authorization:'Bearer '+key}),
    ...(body!==undefined&&{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>null);
  report.http.push({method,path,status:response.status,code:data?.code??null});
  assert.equal(response.status,status,method+' '+path+' '+(data?.code??''));
  return data;
}
async function signIn(key){
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  page.setDefaultTimeout(12000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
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
    const meta = { id: 'ga4-fixture-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic Analytics report operation finished.';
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


async function oneShot(draft,definition,input,receipt){
  const marker='ga4-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+definition.slug,args:input,modelEvents:[]};
  const page=memberPage;
  await page.goto(base.origin+'/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill('Run the selected synthetic Analytics report. Reference '+marker);
  await page.getByTestId('chat-composer-submit').click();
  const allow=page.getByRole('button',{name:'Run once',exact:true}).first();
  await allow.waitFor({timeout:15000});
  await shot(page,definition.slug+'-run-once');
  receipt.before_one_shot=report.ledger.length;
  const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
    /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
  receipt.one_shot_http=decision.status();
  assert.equal(decision.status(),200);
  for(let i=0;i<100;i++){
    const list=await api('/v1/executions?workflow_id='+draft.workflow_id);
    const run=(list.items??list).find(v=>['failed','succeeded'].includes(v.status)&&v.hold_writes!==true);
    if(run){receipt.model_events=invocation.modelEvents; return {execution_id:run.execution_id??run.id};}
    await sleep(250);
  }
  throw new Error('No genuine execution after Cockpit Run once');
}
async function attempt(spec,variant,stock,input,row){
  const definition=structuredClone(stock);
  definition.slug='qa-ga4-'+spec.recipe+'-'+variant;
  if(variant==='bound'){
    const step=definition.steps[0];
    step.path=step.url.replace('${connector.google-analytics.base_url}','');
    delete step.url;
    step.connector_id=connector.id;
    step.boundary={variables:{'input.property_id':{class:'identifier'}},max_body_bytes:4096,max_calls:1};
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
  const invoked=grant&&granted.id?await api('/v1/executions',{method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,input,
    execution_authority_id:granted.id}}):await oneShot(draft,definition,input,receipt);
  if(receipt.before_one_shot!==undefined)assert.equal(receipt.before_one_shot,offset);
  assert.ok(invoked.execution_id,'saved workflow invocation returned an execution ID');
  const executionPath='/v1/executions/'+invoked.execution_id;
  let execution;
  for(let i=0;i<30;i++){
    execution=await api(executionPath);
    if(['succeeded','failed','aborted','timed_out'].includes(execution.status)) break;
    await sleep(300);
  }
  assert.equal(execution.workflow_version_id,draft.version_id);
  assert.deepEqual(execution.input,input);
  const steps=(await api(executionPath+'/steps')).items.map(({step_key,status,output_preview,error})=>({step_key,status,output_preview,error}));
  receipt.execution={id:execution.id,status:execution.status,outcome:execution.outcome};
  receipt.steps=steps;
  receipt.receiver=(await ledger()).slice(offset);
  const expected={[spec.result]:properties[input.property_id][spec.dimension].map(([name,count])=>({[spec.label]:name,[spec.units]:count}))};
  receipt.expected=expected;
  receipt.expected_decision={leading:expected[spec.result][0][spec.label],
    lead_count:expected[spec.result][0][spec.units]-expected[spec.result][1][spec.units],units:spec.units};
  receipt.actual=steps.find(step=>step.step_key==='result')?.output_preview??null;
  if(execution.status==='succeeded'&&receipt.receiver.length===1&&receipt.receiver[0].status===200&&
    receipt.receiver[0].path==='/v1beta/properties/'+input.property_id+':runReport'){
    assert.deepEqual(receipt.actual,expected);
    receipt.status='passed';
  }else if(execution.outcome?.kind==='held'||execution.hold_writes===true){
    receipt.status='held';
  }else if(execution.status==='failed'){
    receipt.status='failed';
  }
  await memberPage.goto(base.origin+'/cockpit/runs/'+execution.id);
  const timeline=memberPage.getByTestId('run-detail-steps');
  await timeline.waitFor();
  if(receipt.status==='passed'){
    await memberPage.getByTestId('run-detail-step-1').click();
    const technical=memberPage.getByTestId('run-step-technical');
    await technical.getByText('Technical details',{exact:true}).first().click();
    const rendered=await technical.getByTestId('run-step-output').innerText();
    receipt.visible_result=expected[spec.result].every(item=>rendered.includes(String(item[spec.label]))&&rendered.includes(String(item[spec.units])));
    receipt.visible_text=rendered;
  }
  await shot(memberPage,spec.recipe+'-'+variant+'-execution');
  save();
  return receipt;
}

try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',key:null,body:{token:env.QA_FIRST_BOOTSTRAP,
    admin_email:'ga4-owner@example.test',tenant_name:'Synthetic Analytics Workspace',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  const analyst=await api('/v1/identity/users',{method:'POST',status:201,key:admin,body:{
    email:'ga4-analyst@example.test',display_name:'Synthetic Analytics Member',role:'member',invite:{}}});
  const redeemed=await api('/v1/identity/invites/redeem',{method:'POST',key:null,body:{token:analyst.invite.plaintext_token}});
  member=redeemed.api_key;
  const browserKey=async id=>(await api('/v1/identity/api-keys',{method:'POST',status:201,key:admin,body:{
    owner_kind:'user',owner_id:id,name:'Disposable GA4 reviewer session',expires_at:new Date(Date.now()+45*60000).toISOString()}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',key:admin,body:{value:'permissive'}});
  for(let i=0;i<15;i++){
    report.egress=(await api('/v1/settings/egress.mode',{key:admin})).value;
    if(report.egress==='permissive')break;
    await sleep(600);
  }
  assert.equal(report.egress,'permissive');
  connector=await api('/v1/connectors',{method:'POST',status:201,key:admin,body:{name:'Owned GA4 Data API fixture',slug:'google-analytics',
    driver:'http',environment:'dev',auth_type:'bearer',base_url:origin,template_slug:'google-analytics',template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,key:admin,body:{mode:'bearer',token}});
  const saved=await api('/v1/connectors/'+connector.id,{key:admin});
  assert.equal(saved.base_url.replace(/\/$/,''),origin);
  report.saved_binding={id:saved.id,slug:saved.slug,template_slug:saved.template_slug,environment:saved.environment,base:'loopback'};
  await configureModel(boot.tenant_id);
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  reviewer=await signIn(await browserKey(boot.user_id));
  memberPage=await signIn(await browserKey(analyst.id));
  for(const spec of goalSpecs){
    const row={id:'ga4-analyst-'+spec.recipe,expected:spec.decision,status:'inconclusive',measurements:[]};
    report.cases.push(row);
    try{
      const released=await api('/v1/connector-templates/google-analytics/recipes/'+spec.recipe);
      const tagged=template.recipes.find(recipe=>recipe.slug===spec.recipe);
      assert.deepEqual(released.workflow,tagged.workflow);
      row.catalog_parity=true;
      const input={property_id:spec.property,...dates};
      const stock=await attempt(spec,'stock',released.workflow,input,row);
      if(stock.status==='passed'){
        row.status=stock.visible_result?'passed':'inconclusive';
      }else{
        row.status=stock.status==='failed'?'failed':'inconclusive';
        await attempt(spec,'bound',released.workflow,input,row);
      }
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
