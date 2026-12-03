import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const {QA_BASE: base, QA_FIRST_OUTPUT: evidence} = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const report={release:process.env.QA_RELEASE_TAG,started:new Date().toISOString(),cases:[]};
let key,browser,session,model,invocation;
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
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(15000);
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
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return { page, csrf };
}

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
    const meta = { id: 'crm-control-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic CRM operation finished.';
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
    { method: 'PUT', body: { value } });
  await set('llm.providers.openai.base_url', 'http://127.0.0.1:' + model.address().port + '/v1');
  await set('llm.providers.openai.api_key', modelCredential);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', true);
  await set('llm.provider', 'openai', true);
  await set('llm.api_key', modelCredential, true);
  const revision = (await api('/v1/settings')).active_revision;
  for (let i = 0; i < 35; i++) {
    if (readFileSync('engine.log', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) break;
    await pause(250);
  }
  const page = session.page;
  const member = await api('/v1/identity/users', { method: 'POST', status: 201, body: {
    email: 'crm-operator@example.test', display_name: 'Synthetic CRM operator', role: 'member', invite: {},
  } });
  const priorKey = key;
  key = undefined;
  try {
    key = (await api('/v1/identity/invites/redeem', { method: 'POST', body: { token: member.invite.plaintext_token } })).api_key;
    const memberSession = await signIn();
    await page.close();
    session = memberSession;
  } finally { key = priorKey; }

}
const pinned=JSON.parse(readFileSync(new URL('./stock-v12.1.6.json',import.meta.url)));
const recipes=new Map();
const observations=[];
const contacts=[
  {id:'701',properties:{email:'elodie.est@example.invalid',firstname:'Élodie',lastname:'Núñez'}},
  {id:'702',properties:{email:'elodie.ouest@example.invalid',firstname:'Élodie',lastname:'Núñez'}},
];
const pipelines=[
  {id:'east-sales',label:'Ventes',stages:[{id:'east-review',label:'À valider'}]},
  {id:'west-sales',label:'Ventes',stages:[{id:'west-review',label:'À valider'}]},
];
const owners=[
  {id:'801',firstName:'Márta',lastName:'Kovács',email:'marta.est@example.invalid',archived:false},
  {id:'802',firstName:'Márta',lastName:'Kovács',email:'marta.ouest@example.invalid',archived:false},
];
report.recipes=[];
report.attempts=[];
report.fixture={mode:'owned loopback CRM contract fixture, authentication out of scope',contacts:structuredClone(contacts),pipelines,owners};
function snapshot(){writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify({...report,observations},null,2)+'\n');}
const fixture=createServer(async(req,res)=>{
  const send=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method==='GET'&&path==='/_observe') return send(200,{contacts,pipelines,owners});
  let raw='';
  for await(const chunk of req) raw+=chunk;
  let body;
  try{body=raw?JSON.parse(raw):null;}catch{return send(400,{message:'Invalid JSON'});}
  const reply=(status,data)=>{
    observations.push({source:'engine',method:req.method,path,request:body,status,response:data});
    return send(status,data);
  };
  if(req.method==='POST'&&path==='/crm/v3/objects/contacts/search'){
    const filter=body?.filterGroups?.[0]?.filters?.[0];
    if(filter?.propertyName!=='email'||filter.operator!=='EQ'||typeof filter.value!=='string')
      return reply(400,{category:'VALIDATION_ERROR',message:'Expected email equality filter'});
    const results=contacts.filter(row=>row.properties.email===filter.value);
    return reply(200,{total:results.length,results});
  }
  if(req.method==='POST'&&path==='/crm/v3/objects/contacts'){
    const p=body?.properties;
    if(!p?.email || Object.values(p).some(v=>typeof v!=='string'||v.includes('${')))
      return reply(400,{category:'VALIDATION_ERROR',message:'Expected resolved contact properties'});
    if(contacts.some(c=>c.properties.email===p.email)) return reply(409,{category:'CONFLICT'});
    const created={id:String(701+contacts.length),properties:{...p}};
    contacts.push(created);
    return reply(201,created);
  }
  if(req.method==='GET'&&path.startsWith('/crm/v3/objects/contacts/')){
    const contact=contacts.find(c=>c.id===path.split('/').at(-1));
    return contact?reply(200,contact):reply(404,{category:'OBJECT_NOT_FOUND'});
  }
  if(req.method==='GET'&&path==='/crm/v3/pipelines/deals') return reply(200,{results:pipelines});
  if(req.method==='GET'&&path==='/crm/v3/owners') return reply(200,{results:owners});
  return reply(404,{message:'Unimplemented fixture operation'});
});
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+fixture.address().port;
const observe=async()=> (await fetch(origin+'/_observe')).json();
async function publish(slug,variant,connector,admin){
  const original=recipes.get(slug);
  const def=structuredClone(original);
  def.slug='qa-hubspot-'+variant+'-'+slug;
  const step=def.steps[0];
  if(variant==='configured'){
    step.path=step.url.slice('${connector.hubspot.base_url}'.length);
    delete step.url;
    step.connector_id=connector;
    step.boundary={variables:{},max_body_bytes:4096,max_calls:1};
    if(slug==='create-contact') delete step.body.properties.lastname;
  }
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:def}});
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  await api(path+'/activate-draft',{...admin,method:'POST',body:{workflow_version_id:draft.version_id,
    expected_manifest_digest:preview.digest,execution_environment:'dev',expected_current_version_id:null}});
  return {slug:def.slug,id:draft.workflow_id,version:draft.version_id,definition:def,
    preview_issues:preview.manifest.issues};
}
let number=0;
async function invoke(workflow,args,assertion){
  const offset=observations.length;
  const seq=++number;
  const marker='crm-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+workflow.slug,args,modelEvents:[]};
  const page=session.page;
  const receipt={workflow:workflow.slug,assertion,input:args};
  report.attempts.push(receipt);
  try{
    const earlier=await api('/v1/executions?workflow_id='+workflow.id);
    const ids=new Set((earlier.items??earlier).map(v=>v.execution_id??v.id));
    await page.goto(base+'/cockpit/chat/new');
    await page.getByTestId('chat-composer-input').fill('Use '+workflow.definition.name+' to '+assertion+'. Inputs: '+JSON.stringify(args)+'. Reference '+marker);
    await page.getByTestId('chat-composer-submit').click();
    const allow=page.getByRole('button',{name:'Run once',exact:true}).first();
    if(await allow.waitFor({timeout:5000}).then(()=>true,()=>false)){
      assert.equal(observations.slice(offset).filter(x=>x.source==='engine').length,0,'Provider called before approval');
      await page.screenshot({path:join(evidence,`run-${seq}-approval.png`)});
      const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&/\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
      receipt.approval_http=decision.status();
      assert.equal(receipt.approval_http,200);
    }
    for(let n=0;n<40;n++){
      const list=await api('/v1/executions?workflow_id='+workflow.id);
      const row=(list.items??list).find(v=>!ids.has(v.execution_id??v.id)&&
        ['failed','succeeded','timed_out','aborted'].includes(v.status)&&(workflow.definition.steps[0].method==='GET'||v.hold_writes!==true));
      if(row){
        const path='/v1/executions/'+(row.execution_id??row.id);
        const [detail,steps]=await Promise.all([api(path),api(path+'/steps')]);
        receipt.execution={id:detail.id,status:detail.status,outcome:detail.outcome,caller:detail.caller,steps:steps.items??steps};
        assert.equal(detail.workflow_version_id,workflow.version);
        await page.goto(base+'/cockpit/runs/'+detail.id);
        await page.getByTestId('run-detail-steps').waitFor();
        receipt.cockpit=(await page.getByTestId('run-detail-steps').innerText()).slice(0,750);
        await page.screenshot({path:join(evidence,`run-${seq}-result.png`)});
        await page.getByTestId('run-detail-step-0').click();
        await page.getByTestId('run-step-technical-toggle').click();
        const stepSummary=page.getByTestId(detail.outcome?.kind==='succeeded'?'run-step-output':'run-step-error');
        if(await stepSummary.isVisible()) {
          await stepSummary.scrollIntoViewIfNeeded();
          receipt.cockpit_step=(await stepSummary.innerText()).slice(0,4500);
          await page.screenshot({path:join(evidence,`run-${seq}-step.png`),animations:'disabled'});
        }
        break;
      }
      await pause(250);
    }
  }catch(error){receipt.error=String(error.message).split('\n')[0];}
  receipt.calls=observations.slice(offset).filter(x=>x.source==='engine');
  receipt.model=invocation.modelEvents;
  snapshot();
  return receipt;
}

function records(value, predicate){
  if(!value||typeof value!=='object') return [];
  return (predicate(value)?[value]:[]).concat(Object.values(value).flatMap(v=>records(v,predicate)));
}
async function goal(id,credit,action){
  const row={id,credit,status:'blocked'};
  report.cases.push(row);
  try{await action(row);row.status='passed';}
  catch(error){row.error=String(error.message).split('\n')[0];}
  snapshot();
  return row.status;
}
function successful(run,status){
  assert.equal(run.execution?.outcome?.kind,'succeeded',JSON.stringify(run.execution?.outcome));
  assert.equal(run.calls.length,1);
  assert.equal(run.calls[0].status,status);
  if(run.calls[0].method==='POST') assert.equal(run.approval_http,200);
  return run.calls[0].response;
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:process.env.QA_FIRST_BOOTSTRAP,
    admin_email:'crm-admin@example.test',tenant_name:'Synthetic HubSpot operations',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  key=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{
    owner_kind:'user',owner_id:boot.user_id,name:'Synthetic CRM owner'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  session=await signIn();
  const connector=await api('/v1/connectors',{method:'POST',status:201,body:{
    name:'Synthetic HubSpot CRM',slug:'hubspot',template_slug:'hubspot',template_source:'builtin',
    driver:'http',auth_type:'none',environment:'dev',base_url:origin,
  }});
  await configureModel(boot.tenant_id);
  const admin=await signIn();
  for(const item of pinned){
    const {slug,version,workflow}=await api('/v1/connector-templates/hubspot/recipes/'+item.slug);
    assert.deepEqual({slug,version,workflow},item);
    recipes.set(slug,workflow);
    report.recipes.push(item);
  }
  const stock=slug=>publish(slug,'stock',connector.id,admin);
  await goal('hubspot-sales-find-existing-homonym-by-exact-email','candidate',async row=>{
    row.before=await observe();
    const workflow=await stock('search-contacts-by-email');
    const email='elodie.ouest@example.invalid';
    const run=await invoke(workflow,{email},'find exact pre-existing customer');
    row.run=run.execution?.id;
    const result=successful(run,200);
    assert.deepEqual(run.calls[0].request,{filterGroups:[{filters:[{propertyName:'email',operator:'EQ',value:email}]}],limit:10});
    assert.deepEqual(result.results,[row.before.contacts[1]]);
    assert.deepEqual(records(run.execution.steps,node=>node.properties?.email),[row.before.contacts[1]]);
    assert.ok(run.cockpit_step?.includes(email));
    assert.ok(!run.cockpit_step.includes('elodie.est@example.invalid'));
    row.after=await observe();
    assert.deepEqual(row.after,row.before);
  });
  await goal('hubspot-unicode-optional-contact-control','existing goal control',async row=>{
    const input={email:'new-customer@example.invalid',firstname:'Zoë 東京'};
    row.before=await observe();
    const workflow=await stock('create-contact');
    const run=await invoke(workflow,input,'create Unicode contact with omitted lastname');
    row.stockRun=run.execution?.id;
    row.stockOutcome=run.execution?.outcome?.kind;
    let actual=run;
    if(run.execution?.outcome?.kind!=='succeeded'){
      assert.deepEqual(await observe(),row.before);
      actual=await invoke(await publish('create-contact','configured',connector.id,admin),input,'configured optional omission control');
    }
    const result=successful(actual,201);
    row.actualRun=actual.execution?.id;
    const reopen=await invoke(await stock('get-contact'),{contact_id:result.id},'reopen created contact by ID');
    row.reopenRun=reopen.execution?.id;
    const fetched=successful(reopen,200);
    const fresh=await observe();
    assert.deepEqual(fetched,result);
    assert.ok(reopen.cockpit_step?.includes(input.firstname));
    assert.equal(result.properties.firstname,input.firstname);
    assert.equal(result.properties.email,input.email);
    assert.ok(!result.properties.lastname);
    assert.deepEqual(fresh.contacts.slice(0,-1),row.before.contacts);
    assert.deepEqual(fresh.contacts.at(-1),result);
    row.after=fresh;
    row.variant=actual===run?'stock':'configured';
  });
  await goal('hubspot-pipeline-owner-label-overlap-control','read-only control',async row=>{
    row.before=await observe();
    const p=await invoke(await stock('list-pipelines'),{},'find correct pipeline ID among matching labels');
    const o=await invoke(await stock('list-owners'),{},'find correct owner ID among matching names');
    row.runs=[p.execution?.id,o.execution?.id];
    assert.deepEqual(successful(p,200).results,row.before.pipelines);
    assert.deepEqual(successful(o,200).results,row.before.owners);
    assert.ok(records(p.execution.steps,node=>node.id==='west-sales').length);
    assert.ok(records(o.execution.steps,node=>node.id==='802'&&node.email==='marta.ouest@example.invalid').length);
    assert.ok(p.cockpit_step?.includes('west-review'));
    assert.ok(o.cockpit_step?.includes('marta.ouest@example.invalid'));
    row.selection={pipeline:'west-sales',stage:'west-review',owner:'802'};
    row.after=await observe();
    assert.deepEqual(row.after,row.before);
  });
  if(report.cases.some(row=>row.status!=='passed'||(row.stockOutcome&&row.stockOutcome!=='succeeded'))) process.exitCode=1;
}catch(error){report.error=String(error.message).split('\n')[0];process.exitCode=1;}
finally{report.finished=new Date().toISOString();snapshot();await browser?.close();model?.close();fixture.close();}
