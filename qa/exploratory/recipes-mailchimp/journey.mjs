import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_MAILCHIMP_SOURCE: source } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const release=JSON.parse(readFileSync(source,'utf8')).find(row=>row.slug==='mailchimp');
const report={release:PIN.tag,started:new Date().toISOString(),cases:[],wire:[]};
let key,browser,current,session,connector;
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  if (current) current.http.push({ method, route: path, expected: status, actual: result.status, code: result.data?.code });
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip=page.getByTestId('setup-skip');
  const nav=page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.waitFor();
  return { page, csrf };
}

const token=randomUUID();
const authorization='Basic '+Buffer.from('fixture:'+token).toString('base64');
const audiences=[{id:'A-EU',name:'Spring Launch EU'},{id:'A-US',name:'Spring Launch US'}];
const members={'A-EU':[{id:'M-1',email_address:'one@example.test',status:'subscribed'}],
  'A-US':[{id:'M-2',email_address:'two@example.test',status:'subscribed'}]};
const tags={'A-EU':[{id:41,name:'Wholesale'},{id:42,name:'Web sign-up'}],
  'A-US':[{id:43,name:'Wholesale US'}]};
const campaigns=[{id:'C-APR',settings:{title:'April Briefing'}},{id:'C-APR-T',settings:{title:'April Briefing Test'}}];
const results={'C-APR':{id:'C-APR',emails_sent:320,opens:{unique_opens:81},clicks:{unique_clicks:21}},
  'C-APR-T':{id:'C-APR-T',emails_sent:3,opens:{unique_opens:1},clicks:{unique_clicks:0}}};
const snapshot=()=>structuredClone({audiences,members,tags,campaigns,results});
const server=createServer(async(req,res)=>{
  const reply=(code,data)=>res.writeHead(code,{'content-type':'application/json'}).end(JSON.stringify(data));
  const url=new URL(req.url,'http://127.0.0.1');
  if(req.method==='GET'&&url.pathname==='/book') return reply(200,snapshot());
  let raw='';
  for await(const chunk of req) raw+=chunk;
  const input=raw?JSON.parse(raw):null;
  const checked=req.headers.authorization===authorization;
  const path=url.pathname.replace(/^\/3\.0/,'');
  const [,list,resource]=/^\/lists\/([^/]+)\/(members|tag-search)$/.exec(path)??[];
  let body;
  if(checked&&url.pathname.startsWith('/3.0/')){
    if(req.method==='GET'&&path==='/lists') body={lists:audiences};
    if(req.method==='GET'&&path==='/campaigns') body={campaigns};
    if(req.method==='GET'&&path==='/ping') body={health_status:"Everything's Chimpy!"};
    if(req.method==='GET'&&path.startsWith('/reports/')) body=results[path.split('/').at(-1)];
    if(req.method==='GET'&&list&&resource==='members'&&members[list]) body={members:members[list]};
    if(req.method==='GET'&&list&&resource==='tag-search'&&tags[list]) body={tags:tags[list]};
    if(req.method==='POST'&&list&&resource==='members'&&members[list]&&
      input?.status==='subscribed'&&['new-eu@example.test','stock-eu@example.test'].includes(input.email_address)&&!members[list].some(r=>r.email_address===input.email_address)){
      body={id:input.email_address==='stock-eu@example.test'?'M-4':'M-3',...input,list_id:list};
      members[list].push(body);
    }
  }
  const status=body?200:checked?404:401;
  report.wire.push(structuredClone({method:req.method,path,query:Object.fromEntries(url.searchParams),input,status,body,authenticated:checked}));
  reply(status,body??{type:'fixture-error',title:'Unsupported fixture request'});
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const readBook=async()=>(await fetch(origin+'/book')).json();

async function recipe(slug,input,configure=false){
  const product=await api('/v1/connector-templates/mailchimp/recipes/'+slug);
  assert.deepEqual(product.workflow,release.recipes.find(r=>r.slug===slug).workflow);
  const {url,...raw}=product.workflow.steps[0];
  const prefix='${connector.mailchimp.base_url}';
  assert.ok(url.startsWith(prefix+'/'));
  let path=url.slice(prefix.length);
  if(configure) path=path.replace(/\$\{input\.(\w+)\}/g,(_,name)=>input[name]);
  const step={...raw,path,connector_id:connector.id,
    ...(configure&&{boundary:{variables:{},max_calls:1,max_body_bytes:raw.method==='GET'?0:2048}})};
  const definition={...product.workflow,slug:'qa-mailchimp-'+slug+'-'+randomUUID().slice(0,8),steps:[step]};
  const row={slug,input,variant:configure?'configured':'stock',published:product.workflow,definition};
  current.recipes.push(row);
  const start=report.wire.length;
  try{
    const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    const wf='/v1/workflows/'+draft.workflow_id;
    const review=await api(wf+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
    row.review={workflow:draft.workflow_id,version:draft.version_id,digest:review.digest,refusals:review.request_refusals};
    const approval={workflow_version_id:draft.version_id,expected_manifest_digest:review.digest,execution_environment:'dev'};
    let authority;
    if(raw.method!=='GET'||configure) {
      authority=await api(wf+'/execution-authorities',{...session,method:'POST',status:201,body:{
        ...approval,...review.suggested_bounds,max_runs:1,activation:{expected_current_version_id:null},
      }});
    } else await api(wf+'/activate-draft',{...session,method:'POST',body:{...approval,expected_current_version_id:null}});
    assert.equal(report.wire.length,start);
    const run=await api('/v1/executions',{method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,input,idempotency_key:definition.slug,
      ...(authority&&{execution_authority_id:authority.id})}});
    const url='/v1/executions/'+run.execution_id;
    const detail=await api(url);
    const steps=await api(url+'/steps');
    const saved=(steps.items??steps)[0];
    row.run={id:run.execution_id,status:run.status,held:Boolean(saved?.held),outcome:detail.outcome,
      output:run.output,saved:saved?.output_preview,error:saved?.error};
    assert.equal(row.run.held,false);
    assert.equal(run.status,'succeeded');
    assert.equal(saved.status,'succeeded');
    assert.equal(report.wire.length,start+1);
    assert.equal(report.wire[start].authenticated,true);
    row.status='passed';
    return row;
  } catch(error){
    row.error=String(error.message).split('\n')[0];
    row.refusal=current.http.at(-1)?.code;
    row.status=row.run?.held?'held':row.refusal==='authority_effect_unbound'?'blocked':'inconclusive';
    throw error;
  } finally {row.wire=report.wire.slice(start);}
}
async function standard(slug,input={}){
  try{return await recipe(slug,input);}
  catch(error){
    const row=current.recipes.at(-1);
    if(!['held','blocked'].includes(row.status)||row.wire.length) throw error;
    return recipe(slug,input,true);
  }
}
function expected(row,project,value){
  assert.deepEqual(project(row.run.output),value);
  assert.deepEqual(project(row.run.saved),value);
  row.verifiedExpected=value;
}
async function goal(id,expectation,exercise){
  current={id,expected:expectation,recipes:[],http:[]};
  report.cases.push(current);
  try{
    await exercise();
    current.status=current.recipes.some(r=>r.variant==='stock'&&r.status!=='passed')?'blocked':'passed';
    if(current.status==='blocked')current.configuredControl='passed';
  }catch(error){current.status='inconclusive';current.error=String(error.message).split('\n').slice(0,5).join('\n');process.exitCode=1;}
  finally{current=undefined;}
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'marketer@example.test',tenant_name:'Synthetic Marketing QA',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  key=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic marketer'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  session=await signIn();
  connector=await api('/v1/connectors',{method:'POST',status:201,body:{name:'Synthetic Mailchimp',slug:'qa-mailchimp-provider',
    driver:'http',environment:'dev',auth_type:'basic',base_url:origin+'/3.0',template_slug:'mailchimp',template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'basic',username:'fixture',password:token}});
  report.seed=await readBook();
  await goal('mailchimp-marketer-select-audience-and-segment-tags','Find the EU audience among similar names and distinguish its two tags from the US audience.',async()=>{
    expected(await standard('list-audiences'),x=>x.lists.find(r=>r.name==='Spring Launch EU').id,'A-EU');
    expected(await standard('list-tags',{list_id:'A-EU'}),x=>x.tags.map(r=>r.name),['Wholesale','Web sign-up']);
    assert.deepEqual(await readBook(),report.seed);
  });
  await goal('mailchimp-subscriber-joins-intended-audience','Subscribe one synthetic address to EU and independently re-read EU and unchanged US membership.',async()=>{
    const before=await readBook();
    const row=await standard('add-member',{list_id:'A-EU',email_address:'new-eu@example.test'});
    expected(row,x=>[x.id,x.status,x.list_id],['M-3','subscribed','A-EU']);
    expected(await standard('list-members',{list_id:'A-EU'}),x=>x.members.map(r=>r.id),['M-1','M-3']);
    const after=await readBook();
    assert.deepEqual(after.members['A-US'],before.members['A-US']);
    assert.deepEqual(after.members['A-EU'],[...before.members['A-EU'],{id:'M-3',email_address:'new-eu@example.test',status:'subscribed',list_id:'A-EU'}]);
    current.book={before:before.members,after:after.members};
  });
  await goal('mailchimp-read-intended-campaign-engagement','Identify the real campaign among near names and reopen exact already-seeded engagement metrics.',async()=>{
    const before=await readBook();
    expected(await standard('list-campaigns'),x=>x.campaigns.find(r=>r.settings.title==='April Briefing').id,'C-APR');
    expected(await standard('campaign-report',{campaign_id:'C-APR'}),x=>[x.id,x.emails_sent,x.opens.unique_opens,x.clicks.unique_clicks],['C-APR',320,81,21]);
    assert.deepEqual(await readBook(),before);
  });
  for(const goal of report.cases){
    const run=goal.recipes.findLast(r=>r.status==='passed')?.run;
    if(!run)continue;
    const page=session.page;
    await page.goto(base+'/cockpit/runs/'+run.id);
    await page.getByTestId('run-detail-step-0').click({timeout:10000});
    const technical=page.getByTestId('run-step-technical');
    await technical.getByText('Technical details',{exact:true}).first().click();
    const output=technical.getByTestId('run-step-output');
    await output.waitFor({timeout:7000});
    goal.cockpit={execution:run.id,text:await output.innerText()};
    await output.screenshot({path:join(evidence,goal.id+'.png'),animations:'disabled'});
  }
  try { await stockOneShot(boot.tenant_id); }
  catch(error){
    const page=session.page;
    report.oneShotDiagnostic={error:String(error.message).split('\n')[0],
      visible:(await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(-3000)};
  }
  assert.ok(report.wire.every(r=>!r.path.endsWith('/actions/send')));
}catch(error){report.fixtureError=String(error.message).split('\n').slice(0,5).join('\n');process.exitCode=1;}
finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}

async function stockOneShot(tenant){
  const cohort=report.cases.find(row=>row.id==='mailchimp-subscriber-joins-intended-audience');
  if(cohort?.configuredControl!=='passed')return;
  current=cohort;
  const input={list_id:'A-EU',email_address:'stock-eu@example.test'};
  try { await recipe('add-member',input); throw new Error('Expected saved finite-grant control to refuse'); }
  catch(error){if(current.recipes.at(-1).status!=='blocked')throw error;}
  const row=current.recipes.at(-1);
  const {workflow,version,digest}=row.review;
  await api('/v1/workflows/'+workflow+'/activate-draft',{...session,method:'POST',body:{
    workflow_version_id:version,expected_manifest_digest:digest,execution_environment:'dev',expected_current_version_id:null,
  }});
  const modelKey=randomUUID();
  const marker='qa-stock-'+randomUUID().slice(0,8);
  const name='wf_'+row.definition.slug;
  const model=createServer(async(req,res)=>{
    if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers.authorization!=='Bearer '+modelKey){
      res.writeHead(404).end();return;
    }
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const data=JSON.parse(raw);
    const last=data.messages.findLastIndex(m=>m.role==='user'&&JSON.stringify(m.content).includes(marker));
    const hasCalled=last>=0&&data.messages.slice(last+1).some(m=>m.tool_calls?.some(c=>c.function.name===name));
    const call=last>=0&&!hasCalled&&data.tools?.some(t=>t.function.name===name)?{
      index:0,id:'call_'+marker,type:'function',function:{name,arguments:JSON.stringify(input)},
    }:null;
    report.model??=[];
    report.model.push({markerSeen:last>=0,offered:Boolean(data.tools?.some(t=>t.function.name===name)),requested:Boolean(call)});
    const meta={id:'qa-mailchimp-model',created:1,model:data.model};
    const usage={prompt_tokens:20,completion_tokens:10,total_tokens:30};
    const text='Synthetic subscriber request finished.';
    if(!data.stream){
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({...meta,usage,object:'chat.completion',
        choices:[{index:0,finish_reason:call?'tool_calls':'stop',message:{role:'assistant',content:call?null:text,...(call&&{tool_calls:[call]})}}]}));
      return;
    }
    res.writeHead(200,{'content-type':'text/event-stream'});
    const frame=(choices,extra)=>res.write('data: '+JSON.stringify({...meta,object:'chat.completion.chunk',choices,...extra})+'\n\n');
    frame([{index:0,delta:{role:'assistant',...(call?{tool_calls:[call]}:{content:text})},finish_reason:null}]);
    frame([{index:0,delta:{},finish_reason:call?'tool_calls':'stop'}]);frame([],{usage});res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
  try{
    const set=(path,value,scoped=false)=>api('/v1/settings/'+path+(scoped?'?tenant='+tenant:''),{method:'PUT',body:{value}});
    await set('llm.providers.openai.base_url','http://127.0.0.1:'+model.address().port+'/v1');
    await set('llm.providers.openai.api_key',modelKey);
    await set('llm.provider','openai');
    await set('llm.model','gpt-4.1-mini',true);
    await set('llm.provider','openai',true);
    await set('llm.api_key',modelKey,true);
    const revision=(await api('/v1/settings')).active_revision;
    for(let n=0;n<50;n++){
      if(readFileSync('engine.private.log','utf8').split('\n').some(line=>{
        try{const r=JSON.parse(line);return r.action==='revision.applied'&&r.revision===revision;}catch{return false;}
      }))break;
      await delay(250);
    }
    const page=session.page;
    const prior=await readBook();
    const index=report.wire.length;
    await page.goto(base+'/cockpit/chat/new');
    await page.getByTestId('chat-composer-input').fill('Run the saved Mailchimp add-member workflow for the synthetic EU audience. '+marker);
    await page.getByTestId('chat-composer-submit').click();
    const allow=page.getByRole('button',{name:/^(Run once|Allow once)$/}).first();
    await allow.waitFor({timeout:18000});
    assert.deepEqual(await readBook(),prior);
    await page.screenshot({path:join(evidence,'add-member-stock-approval.png'),animations:'disabled'});
    const [decide]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&/\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
    assert.equal(decide.status(),200);
    const one={slug:'add-member',variant:'stock',input,decisionStatus:decide.status(),before:prior.members};
    cohort.recipes.push(one);
    for(let i=0;i<50;i++){
      const list=await api('/v1/executions?workflow_id='+workflow);
      const run=(list.items??list).find(r=>r.request_source==='chat'&&r.hold_writes!==true&&['succeeded','failed'].includes(r.status));
      if(run){
        const execution=run.execution_id??run.id;
        const steps=await api('/v1/executions/'+execution+'/steps');
        one.run={id:execution,status:run.status,saved:(steps.items??steps)[0].output_preview,error:(steps.items??steps)[0].error};
        break;
      }
      await delay(300);
    }
    one.after=(await readBook()).members;
    one.wire=report.wire.slice(index);
    assert.equal(one.run?.status,'succeeded');
    const exact={id:'M-4',email_address:'stock-eu@example.test',status:'subscribed',list_id:'A-EU'};
    assert.deepEqual(one.run.saved,exact);
    assert.deepEqual(one.after['A-EU'],[...one.before['A-EU'],exact]);
    assert.deepEqual(one.after['A-US'],one.before['A-US']);
    assert.equal(one.wire.length,1);
    one.status='passed';
    cohort.status='passed';
  }finally{await new Promise(resolve=>model.close(resolve));current=undefined;}
}
