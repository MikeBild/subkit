import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {localAgentProvider} from '../lib/create-agent-from-chat.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'finance-bootstrap@example.test',
  tenant_name: 'Synthetic finance investigation', ...localAgentProvider(process.env.QA_OPENAI_URL), llm_model: 'gpt-4.1-mini',
})).data;
import {execFileSync} from 'node:child_process';
import { PIN } from '../release-pin.mjs';
const admin=boot.api_key;
// Prices apply to the OpenAI provider, so its address points at the local fixture.
const setting=(path,value,query='')=>api('/v1/settings/'+path+query,admin,'PUT',{value});
await setting('egress.mode','permissive');
await setting('llm.providers.openai.base_url',process.env.QA_OPENAI_URL);
await setting('llm.providers.openai.api_key','synthetic-offline');
await setting('llm.provider','openai');
for(const [path,value] of [['llm.model','gpt-4.1-mini'],['llm.provider','openai'],['llm.api_key','synthetic-offline']])
  await setting(path,value,'?tenant='+boot.tenant_id);
const {active_revision:revision}=(await api('/v1/settings',admin)).data;
for(let n=0;n<40;n++){
  if(readFileSync('engine.private.log','utf8').split('\n').some(line=>{
    try{const row=JSON.parse(line);return row.action==='revision.applied'&&row.revision===revision;}catch{return false;}
  })) break;
  await new Promise(resolve=>setTimeout(resolve,250));
}
const report={release:process.env.QA_RELEASE_TAG??PIN.tag,pricing:{model:'gpt-4.1-mini',input_per_mtok:10,output_per_mtok:20,cache_read_per_mtok:2},calls:[],goals:[],browserRequests:[]};
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
async function actor(name,role){
  const email=name.toLowerCase().replaceAll(' ','-')+'@example.test';
  const user=(await api('/v1/identity/users',admin,'POST',{email,display_name:name,role,invite:{}},201)).data;
  await api('/v1/identity/invites/redeem',null,'POST',{token:user.invite.plaintext_token});
  const key=(await api('/v1/identity/api-keys',admin,'POST',{owner_kind:'user',owner_id:user.id,name},201)).data.plaintext_key;
  return {id:user.id,key,name,email};
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const loadProvider=()=>JSON.parse(readFileSync('evidence/provider.json'));
const ledger=()=>{
  assert.match(boot.tenant_id,/^[a-f0-9-]{36}$/);
  const project=process.env.QA_COMPOSE_PROJECT;
  const id=execFileSync('docker',['ps','-q','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=postgres'],{encoding:'utf8'}).trim();
  assert.match(id,/^[a-f0-9]+$/);
  return JSON.parse(execFileSync('docker',['exec','-i',id,'psql','-U','subkit','-d','subkit','-qAt','-v','ON_ERROR_STOP=1'],{
    encoding:'utf8',input:`BEGIN READ ONLY; SELECT coalesce(json_agg(t ORDER BY id),'[]') FROM (SELECT id,flow,model,prompt_tokens,completion_tokens,cache_read_tokens,result,user_id,conversation_id,execution_id,created_at FROM subkit.llm_usage WHERE tenant_id='${boot.tenant_id}') t; COMMIT;`,
  }).trim());
};
async function send(person,title,marker){
  const {data}=await api('/v1/conversations',person.key,'POST',{title},201);
  const id=data.id??data.conversation?.id;
  assert.ok(id);
  const response=await fetch(new URL('/v1/conversations/'+id+'/messages',base),{
    method:'POST',headers:{authorization:'Bearer '+person.key,'content-type':'application/json'},
    body:JSON.stringify({message:marker+' Reply briefly with no tools.'}),signal:AbortSignal.timeout(45000),
  });
  const payload=await response.text();
  let code;
  if(!response.ok){try{code=JSON.parse(payload).code;}catch{}}
  report.calls.push({title,marker,userId:person.id,conversationId:id,http:response.status,code});
  save();
  return id;
}
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});
const page=await browser.newPage({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:1000}});
page.setDefaultTimeout(12000);
const test=id=>page.getByTestId(id).filter({visible:true}).first();
const shot=name=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[page.getByText(/@example\.test/).filter({visible:true}),page.locator('input[name=api_key]')]});
const stats=async (key,query)=> (await api('/v1/stats/llm?'+new URLSearchParams({bucket:'hour',tz:'UTC',...query}),key)).data;
page.on('response',r=>{
  const url=new URL(r.url());
  if(['/v1/stats/llm','/v1/stats/operating-figures'].includes(url.pathname)) report.browserRequests.push({path:url.pathname,http:r.status(),query:Object.fromEntries(url.searchParams)});
});
async function goal(id,expected,work){
  const entry={id,expected,status:'needs_review',actual:{}};
  report.goals.push(entry);
  try{ await work(entry.actual,entry); if(entry.status==='needs_review')entry.status='passed'; }
  catch(error){
    entry.error=String(error.message).split('\n').slice(0,12).join('\n').replace(/https?:\/\/[^\s]+/g,'[url]');
    await shot(id+'-interruption').catch(()=>{});
    process.exitCode=1;
  }
  save();
}
async function noCacheWorkflow(finance, runner) {
  const key=finance.key;
  await api('/v1/settings/egress.mode',key,'PUT',{value:'permissive'});
  await api('/v1/settings/egress.provider_hosts_extra',key,'PUT',{value:['127.0.0.1']});
  const connector=(await api('/v1/connectors',key,'POST',{
    slug:'usage-loopback',name:'Synthetic usage provider',environment:'dev',driver:'http',auth_type:'none',
    base_url:new URL(process.env.QA_OPENAI_URL).origin,
    config:{probe_endpoint:{method:'GET',path:'/v1/models',expected_status:[200,200]}},
  },201)).data;
  const drafted=(await api('/v1/workflows/drafts',key,'POST',{definition:{
    name:'Packing estimate workflow',slug:'packing-estimate-workflow',input_schema:{type:'object'},
    steps:[{kind:'transform',id:'payload',language:'javascript',
      expression:'return {model:"gpt-4.1-mini",input:"QA-UNCACHED-WORKFLOW",max_output_tokens:64};'},
      {kind:'request',id:'estimate',method:'POST',connector_id:connector.id,path:'/v1/responses',
        side_effects:'write',body:'${scope.payload.data}',boundary:{variables:{},max_body_bytes:4096,max_calls:1}}],
  }},201)).data;
  const path='/v1/workflows/'+drafted.workflow_id;
  const preview=(await api(path+'/versions/'+drafted.version_id+'/authority-preview?environment=dev',key)).data;
  const grant=await page.evaluate(async ({path,request})=>{
    const csrf=(await (await fetch('/v1/cockpit/bootstrap')).json()).csrf_token;
    const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf},body:JSON.stringify(request)});
    const j=await r.json();
    return {http:r.status,id:j.id,code:j.code};
  },{path:path+'/execution-authorities',request:{
    workflow_version_id:drafted.version_id,activation:{expected_current_version_id:null},expected_manifest_digest:preview.digest,
    execution_environment:'dev',valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:1,
  }});
  assert.equal(grant.http,201,'synthetic workflow approval '+(grant.code??''));
  const started=(await api('/v1/executions',runner.key,'POST',{
     source:'saved',workflow_id:drafted.workflow_id,input:{},idempotency_key:'usage-cache-origin',execution_authority_id:grant.id,
  })).data;
  for(let n=0;n<30;n++){
    const row=(await api('/v1/executions/'+started.execution_id,key)).data;
    if(['succeeded','failed','aborted'].includes(row.status)){
      report.workflow={id:drafted.workflow_id,execution:row.id,status:row.status,initiator:runner.id};
      assert.equal(row.status,'succeeded');
      return row.id;
    }
    await delay(600);
  }
  throw Error('Synthetic workflow did not settle');
}
async function openUsage(){
  await page.goto(new URL('/cockpit/usage',base).href);
  await test('usage-tab-breakdown').click();
  await test('usage-window-24h').click();
}
try{
  const alpha=await actor('Inventory analyst','member');
  const beta=await actor('Dispatch analyst','member');
  const finance=await actor('Finance administrator','admin');
  const ratePath='/v1/settings/tokens.prices?tenant='+boot.tenant_id;
  await api(ratePath,finance.key,'PUT',{value:[report.pricing]});
  report.effectivePrice=(await api(ratePath,finance.key)).data.value;
  const from=new Date().toISOString();
  const one=await send(alpha,'Inventory count review','QA-HEAVY-CACHED');
  const two=await send(beta,'Dispatch handoff check','QA-LIGHT-NO-CACHE');
  await page.goto(base.href);
  await test('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(finance.key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=test('setup-skip');
  await skip.or(test('nav-settings')).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  const workflow=await noCacheWorkflow(finance,beta);
  const failed=await send(beta,'Packing exception review','QA-FAIL-KEY');
  for(let i=0;i<24;i++){
    report.ledger=ledger();
    if([one,two,failed].every(id=>report.ledger.some(row=>row.conversation_id===id))
      &&report.ledger.some(row=>row.execution_id===workflow))break;
    await delay(550);
  }
  report.provider=loadProvider();
  const bounds={from,to:new Date().toISOString()};
  report.stats={people:await stats(finance.key,{...bounds,group_by:'user'}),conversations:await stats(finance.key,{...bounds,group_by:'conversation'}),flow:await stats(finance.key,{...bounds,group_by:'flow'})};
  report.operatingCache=(await api('/v1/stats/operating-figures?'+new URLSearchParams(bounds),finance.key)).data.prompt_cache;
  save();
  await goal('finance-usage-majority-contributor','A contributor with at least half of the priced workspace cost appears in Worth a look. View breakdown groups by person and the matching row opens that contributor.',async out=>{
    const amount=Object.fromEntries(report.stats.people.groups.map(x=>[x.key.user,x.cost?.amount ?? 0]));
    const total=report.stats.people.cost.amount;
    const expected=report.provider.filter(x=>x.marker==='QA-HEAVY-CACHED'&&x.stream).reduce((s,x)=>s+((x.input-(x.cached??0))*10+x.output*20+(x.cached??0)*2)/1e6,0);
    assert.ok(expected>0);
    assert.ok(Math.abs(amount[alpha.id]-expected)<1e-8);
    const uncachedCost=rows=>rows.reduce((s,x)=>s+(x.input*10+x.output*20)/1e6,0);
    const betaCost=uncachedCost(report.provider.filter(x=>x.marker==='QA-LIGHT-NO-CACHE'&&x.stream));
    const workflowCost=uncachedCost(report.provider.filter(x=>x.marker==='QA-UNCACHED-WORKFLOW'));
    out.providerCost={alpha:expected,beta:betaCost,workflow:workflowCost};
    assert.ok(Math.abs(amount[beta.id]-betaCost)<1e-8);
    assert.ok(Math.abs(total-(expected+betaCost+workflowCost))<1e-8);
    assert.notEqual(alpha.id,beta.id);
    out.amount=amount;out.share=amount[alpha.id]/total;
    await openUsage();
    const hint=page.locator('[data-testid=usage-hint][data-hint=personShare]');
    await hint.waitFor();
    out.hint=await hint.innerText();
    await shot('contributor-hint');
    assert.match(out.hint,new RegExp(String(Math.round(out.share*100))+'\\s*%'));
    await hint.getByRole('button',{name:'View breakdown'}).click();
    const group=test('usage-breakdown');
    const person=group.getByText(alpha.email,{exact:true}).first();
    await person.click();
    const sheet=test('usage-person-sheet');
    await sheet.waitFor();
    out.sheet=await sheet.innerText();
    out.personId=new URL(page.url()).searchParams.get('person');
    assert.equal(out.personId,alpha.id);
    await shot('contributor-sheet');
    assert.ok(out.sheet.includes(alpha.email));
    assert.ok(out.sheet.includes('Inventory count review'));
    assert.ok(!out.sheet.includes('Dispatch handoff check'));
  });
  await goal('finance-usage-failed-call-filter','The AI calls failure control opens only the known failed conversation and its provider rejection reason; opening the row reaches the same conversation.',async out=>{
    const failureRows=report.ledger.filter(x=>x.conversation_id===failed);
    assert.ok(failureRows.some(x=>x.result==='key_rejected'));
    assert.ok(report.ledger.some(x=>x.conversation_id===two&&x.result==='success'));
    out.ledger=failureRows;out.successControl=report.ledger.filter(x=>x.conversation_id===two);
    await openUsage();
    await test('usage-failed-open').click();
    const sheet=test('usage-failed-sheet');
    const row=sheet.getByText('Packing exception review',{exact:true}).first();
    await row.waitFor();
    out.sheet=await sheet.innerText();
    await shot('failed-ai-calls');
    assert.match(out.sheet,/API key rejected/i);
    assert.doesNotMatch(out.sheet,/Inventory count review|Dispatch handoff check/);
    await row.click();
    out.sheetId=new URL(page.url()).searchParams.get('conversation');
    assert.equal(out.sheetId,failed);
    const target=test('usage-conversation-sheet');
    await target.waitFor();
    out.navigation=await target.innerText();
    await shot('failed-conversation');
    assert.match(out.navigation,/Packing exception review/);
  });
  await goal('finance-usage-cache-reporting','A provider cache receipt drives the displayed input-cache share and distinguishes no provider cache data when a separate origin exists.',async (out,entry)=>{
    const cached=report.ledger.filter(x=>x.conversation_id===one&&x.result==='success');
    const reportedZero=report.provider.filter(x=>x.marker==='QA-LIGHT-NO-CACHE'&&x.stream);
    assert.ok(cached.some(x=>x.cache_read_tokens===25000));
    assert.equal(reportedZero.length,1);
    assert.equal(reportedZero[0].cached,0);
    const chatRows=report.ledger.filter(x=>x.flow==='converse');
    const numerator=chatRows.reduce((s,x)=>s+x.cache_read_tokens,0);
    const denominator=chatRows.reduce((s,x)=>s+x.prompt_tokens,0);
    out.meter={numerator,denominator,percent:Math.round(100*numerator/denominator),providerExplicitZero:reportedZero[0].id};
    await openUsage();
    const cache=test('usage-kpi-prompt-cache');
    await cache.waitFor();
    out.tile=await cache.innerText();
    out.perFlow=await test('usage-prompt-cache').innerText().catch(()=>null);
    out.flowRows=await page.getByTestId('usage-prompt-cache-flow').evaluateAll(rows=>rows.map(row=>({
      flow:row.dataset.flow, percent:row.dataset.cachePercent??null,text:row.innerText,
    })));
    assert.ok(out.flowRows.some(row=>row.flow==='converse'&&Number(row.percent)===out.meter.percent));
    await shot('cache-share');
    const perFlow = test('usage-prompt-cache');
    await perFlow.scrollIntoViewIfNeeded();
    await perFlow.screenshot({path:'evidence/cache-per-origin.png',animations:'disabled'});
    const workflowLedger=report.ledger.filter(x=>x.execution_id===workflow);
    const workflowProvider=report.provider.filter(x=>x.marker==='QA-UNCACHED-WORKFLOW');
    out.workflow={ledger:workflowLedger,provider:workflowProvider,flowRow:out.flowRows.find(row=>row.flow==='workflow_step')};
    assert.equal(workflowProvider.length,1);
    assert.ok(workflowProvider[0].cached===null&&workflowProvider[0].input>0);
    assert.ok(workflowLedger.some(x=>x.flow==='workflow_step'&&x.prompt_tokens===workflowProvider[0].input));
    if (out.workflow.flowRow?.percent === '0' && !/No data/i.test(out.workflow.flowRow.text)) {
      entry.status = 'failed';
    } else {
      assert.match(out.workflow.flowRow?.text??'',/No data/i);
    }
  });
}catch(error){
  report.diagnostic=String(error.message).split('\n').slice(0,12).join('\n').replace(/https?:\/\/[^\s]+/g,'[url]');
  process.exitCode=1;
}finally{save();await browser.close();}
