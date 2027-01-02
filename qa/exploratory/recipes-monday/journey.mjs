import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { errorText, explainUnreached, installRecipe, nextModelCall, withFixedVariables } from './recipe-harness.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const {QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_MONDAY_SOURCE: source} = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const shipped=JSON.parse(readFileSync(source,'utf8')).find(row=>row.slug==='monday');
const report={release:process.env.QA_RELEASE_TAG,started:new Date().toISOString(),cases:[]};
let key,current,browser,session,model,invocation;
let stage='workspace-setup';
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const started = performance.now();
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
  if (current) current.http.push({ method, route: path, expected: status, actual: result.status, elapsedMs: Math.round(performance.now() - started), code: result.data?.code });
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
    const user = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content);
    const next = nextModelCall(body, invocation);
    const call = next && { index: 0, id: next.id, type: 'function',
      function: { name: next.name, arguments: JSON.stringify(next.args) } };
    if (next) invocation.requested.push(next.name);
    if (invocation && user?.includes(invocation.marker)) {
      const names = (body.tools ?? []).map(tool => tool.function.name);
      const answer = body.messages.at(-1);
      invocation.modelEvents.push({ tools: names.length, offered: names.includes(invocation.tool),
        run_workflow_offered: names.includes('run_workflow'), requested: next?.name ?? null,
        ...(answer?.role === 'tool' ? { tool_result: JSON.stringify(answer.content).slice(0, 600) } : {}) });
    }
    const meta = { id: 'monday-control-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic Monday operation finished.';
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
    if (readFileSync('engine.private.log', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) break;
    await pause(250);
  }
  const member = await api('/v1/identity/users', { method: 'POST', status: 201, body: {
    email: 'board-coordinator@example.test', display_name: 'Synthetic board coordinator', role: 'member', invite: {},
  } });
  const priorKey = key;
  key = undefined;
  try {
    key = (await api('/v1/identity/invites/redeem', { method: 'POST', body: { token: member.invite.plaintext_token } })).api_key;
    const memberSession = await signIn();
    session = memberSession;
  } finally { key = priorKey; }

}
const boards=[
  {id:'101',name:'North dispatch',state:'active',columns:[{id:'status',title:'Status',type:'status'}]},
  {id:'102',name:'North dispatch archive',state:'archived',columns:[{id:'status',title:'Status',type:'status'}]},
];
const items=[
  {id:'401',board:'101',name:'North handoff',status:'Queued'},
  {id:'402',board:'102',name:'North handoff',status:'Keep'},
];
const journal=[];
const token=randomUUID();
const actorControl=process.env.QA_MONDAY_ACTOR_CONTROL==='1';
const snapshot=()=>structuredClone(items);
const fixture=createServer(async (req,res)=>{
  const send=(status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
  if(req.url==='/oracle' && req.method==='GET') return send(200,{boards,items,journal});
  if(req.url==='/positive' && req.method==='POST') {
    let raw='';
    for await(const chunk of req) raw+=chunk;
    const body=JSON.parse(raw);
    if(body.actor!=='admin' && body.actor!=='member') return send(400,{error:'Unexpected fixture actor'});
    journal.push({positive_write:body.actor});
    return send(200,{committed:body.actor});
  }
  if(req.url!=='/v2' || req.method!=='POST') return send(404,{error:'Unknown route'});
  if(req.headers.authorization!=='Bearer '+token) {
    journal.push({authorization:'rejected'});
    return send(401,{error:'Synthetic credential required'});
  }
  try {
    let raw='';
    for await(const chunk of req) raw+=chunk;
    const {query,variables:v={}}=JSON.parse(raw);
    journal.push({query,variables:v});
    let data;
    if(query==='{ __typename }') data={__typename:'Query'};
    else if(query.includes('boards(limit:100)')) data={boards:boards.map(({columns,...b})=>b)};
    else if(query.includes('boards(ids:$id)') && Array.isArray(v.id)) data={boards:boards.filter(b=>v.id.includes(b.id)).map(b=>({...b,items_page:{items:items.filter(i=>i.board===b.id).map(({id,name})=>({id,name}))}}))};
    else if(query.includes('create_item') && String(v.b)==='101' && v.g==='handoff' && ['Friday shipment','Friday shipment admin','Friday shipment member'].includes(v.n)) {
      const item={id:v.n.endsWith('member')?'502':'501',board:String(v.b),group:v.g,name:v.n,status:'Queued'};
      if(items.some(i=>i.id===item.id)) return send(200,{errors:[{message:'Duplicate fixture item'}]});
      items.push(item); data={create_item:{id:item.id,name:item.name}};
    } else if(query.includes('change_column_value') && String(v.b)==='101' && String(v.i)==='401' && v.c==='status') {
      const label=JSON.parse(v.v).label;
      if(label!=='Ready') return send(200,{errors:[{message:'Expected status label'}]});
      items.find(i=>i.id===String(v.i)).status=label; data={change_column_value:{id:String(v.i)}};
    } else return send(200,{errors:[{message:'Unexpected GraphQL operation or variables'}]});
    return send(200,{data});
  } catch { return send(400,{error:'Invalid GraphQL request'}); }
});
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+fixture.address().port;
const readback=async()=>await (await fetch(origin+'/oracle')).json();
function find(value,key) {
  if(!value || typeof value!=='object') return undefined;
  if(Object.hasOwn(value,key)) return value[key];
  return Object.values(value).map(child=>find(child,key)).find(x=>x!==undefined);
}
const callsSince=async before=>(await readback()).journal.slice(before.journal.length).filter(call=>call.query!=='{ __typename }');
async function measure(slug,input,variant,connector,actor) {
  const row={slug,variant,input,provider_calls:[]};
  current.attempts.push(row);
  const before=await readback();
  try {
    row.stage='catalog';
    const served=variant==='positive' ? null : await api('/v1/connector-templates/monday/recipes/'+slug);
    if(served) assert.deepEqual(served.workflow,shipped.recipes.find(r=>r.slug===slug).workflow);
    row.stage='bind';
    const installed=served ? installRecipe(served,'monday',connector) : {name:'Synthetic positive dispatch',
      steps:[{id:'commit',kind:'request',connector_id:connector,method:'POST',path:'/positive',body:{actor}}]};
    const definition=variant==='configured' ? withFixedVariables(installed,input) : installed;
    definition.slug='qa-monday-'+slug+'-'+variant+(actor?'-'+actor:'');
    row.definition=definition;
    row.stage='save';
    const actorSession=actor?session:{};
    if(actor) {
      const {principal,permissions}=await api('/v1/cockpit/bootstrap',actorSession);
      row.actor={role:principal.role_name,id:principal.id,connector_id:connector,environment:'dev',
        can_write_workflows:permissions.includes('workflow:write')};
      assert.equal(principal.role_name,actor);
    }
    const draft=await api('/v1/workflows/drafts',{...actorSession,method:'POST',status:201,body:{definition}});
    const path='/v1/workflows/'+draft.workflow_id;
    const previewPath=path+'/versions/'+draft.version_id+'/authority-preview?environment=dev';
    row.stage='review';
    const reviewed=await api(previewPath,actorSession);
    if(actor) row.version={workflow_id:draft.workflow_id,version_id:draft.version_id,digest:reviewed.digest,environment:'dev'};
    row.review={digest:reviewed.digest,issues:reviewed.manifest?.issues};
    row.stage='activate';
    const activation=await api(path+'/activate-draft',{...current.admin,method:'POST',body:{
      workflow_version_id:draft.version_id,expected_manifest_digest:reviewed.digest,execution_environment:'dev',expected_current_version_id:null,
    }});
    if(actor) {
      row.activation=activation;
      assert.equal(activation.workflow_version_id,draft.version_id);
      assert.equal(activation.activated,true);
    }
    row.stage='chat';
    const marker='board-'+randomUUID().slice(0,8);
    invocation={marker,tool:'wf_'+definition.slug,args:input,requested:[],modelEvents:[]};
    const page=session.page;
    await page.goto(base+'/cockpit/chat/new');
    await page.getByTestId('chat-composer-input').fill('Run this synthetic board operation. Reference '+marker);
    await page.getByTestId('chat-composer-submit').click();
    const approval=page.getByRole('button',{name:/^(Allow once|Run once)$/}).first();
    row.stage='approval';
    const hasApproval=await approval.waitFor({timeout:15000}).then(()=>true,()=>false);
    row.calls_before_approval=slug==='list-boards' ? [] : (await callsSince(before));
    if(hasApproval) {
      await page.screenshot({path:join(evidence,definition.slug+'-approval.png')});
      if(actor) {
        const fresh=await api(previewPath,actorSession);
        row.preview_before_run_once={checked_at:new Date().toISOString(),digest:fresh.digest,
          manifest:fresh.manifest,request_refusals:fresh.request_refusals,
          eligible_for_repeated_runs:fresh.eligible_for_repeated_runs};
        assert.equal(fresh.digest,reviewed.digest);
        const pending=await api('/v1/executions?workflow_id='+draft.workflow_id,actorSession);
        row.prepared_runs=(pending.items??pending).map(run=>({id:run.execution_id??run.id,
          status:run.status,held:run.hold_writes,outcome:run.outcome}));
        row.prepared_steps=await Promise.all(row.prepared_runs.map(async run=>{
          const steps=await api('/v1/executions/'+run.id+'/steps',actorSession);
          return {id:run.id,steps:steps.items??steps};
        }));
        assert.deepEqual((await readback()).journal,before.journal);
      }
      const [decision]=await Promise.all([page.waitForResponse(response=>response.request().method()==='POST'&&/\/cards\/[^/]+\/act$/.test(new URL(response.url()).pathname)),approval.click()]);
      row.approval_http=decision.status();
      if(actor) row.approved_at=new Date().toISOString();
    }
    row.stage='run';
    for(let count=0;count<45;count++) {
      const list=await api('/v1/executions?workflow_id='+draft.workflow_id,actorSession);
      const terminal=(list.items??list).filter(v=>['succeeded','failed','timed_out'].includes(v.status));
      row.execution_index=terminal.map(v=>({id:v.execution_id??v.id,source:v.request_source,held:v.hold_writes,status:v.status}));
      const run=terminal.find(v=>!hasApproval||v.hold_writes!==true);
      if(run) {
        const path='/v1/executions/'+(run.execution_id??run.id);
        const [detail,steps]=await Promise.all([api(path,actorSession),api(path+'/steps',actorSession)]);
        row.execution={id:run.execution_id??run.id,status:detail.status,outcome:detail.outcome,steps:steps.items??steps};
        if(actor) {
          row.execution.identity={workflow_id:detail.workflow_id,version_id:detail.workflow_version_id,
            source:detail.request_source,environment:detail.execution_environment};
          assert.equal(detail.workflow_version_id,draft.version_id);
          assert.equal(detail.execution_environment,'dev');
          assert.equal(detail.request_source,'chat');
        }
        break;
      }
      await pause(300);
    }
    row.model_events=invocation.modelEvents;
    if (!row.execution || !hasApproval) row.cockpit_status=(await page.getByTestId('chat-workspace').innerText()).slice(-1200);
    assert.ok(row.execution,'Missing terminal run receipt');
    await page.screenshot({path:join(evidence,definition.slug+'-result.png')});
    if(!hasApproval && slug!=='list-boards') {
      row.stage='approval';
      row.calls_before_approval=await callsSince(before);
      throw new Error('No approval card appeared for this write');
    }
  } catch(error) {row.error=errorText(error);}
  const after=await readback();
  row.provider_calls=after.journal.slice(before.journal.length).filter(call=>call.query!=='{ __typename }');
  row.provider_readback={before:before.items,after:after.items};
  return {row,before,after,step:row.execution?.steps?.[0]};
}
const planned={
  'monday-route-handoff-to-active-board':'The output distinguishes the active dispatch board 101 from the similarly named archived board 102.',
  'monday-create-handoff-work-item':'Exactly one Friday shipment appears in board 101, group handoff, with the returned ID.',
  'monday-advance-only-selected-item-status':'Only item 401 changes to Ready; archived sibling and new handoff stay unchanged.',
};
if(!actorControl) report.cases=Object.entries(planned).map(([id,expected])=>({id,expected,status:'pending'}));
async function check(id,slug,input,oracle,connector,admin) {
  current=Object.assign(report.cases.find(row=>row.id===id),{attempts:[],http:[],admin});
  stage=id;
  try {
    const stock=await measure(slug,input,'stock',connector);
    let result=oracle(stock);
    stock.row.business_result=result;
    current.status=result;
    if(stock.row.calls_before_approval?.length) Object.assign(current,{stopped_at:'approval',error:'The write reached the provider before an approval'});
    else if(result!=='passed' && stock.row.error) Object.assign(current,{stopped_at:stock.row.stage,error:stock.row.error});
    if(result!=='passed') {
      const configured=await measure(slug,input,'configured',connector);
      configured.row.business_result=oracle(configured);
    }
  } catch(error) {
    if(current.status==='pending') current.status='inconclusive';
    const at=current.attempts.at(-1);
    Object.assign(current,{stopped_at:at ? at.variant+':'+at.stage : 'fixture',error:errorText(error)});
  } finally {
    delete current.admin;
    current=undefined;
    writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  }
}
function verdict(m,matched) {
  if (m.row.calls_before_approval?.length) return 'failed';
  if (!m.row.execution || (m.row.approval_http!==200 && m.row.slug!=='list-boards')) return 'inconclusive';
  return m.row.execution.outcome?.kind==='succeeded' && matched ? 'passed' : 'failed';
}
try {
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),admin_email:'board-admin@example.test',tenant_name:'Synthetic Monday QA',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  key=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic board operator'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  stage='sign-in';
  session=await signIn();
  stage='connector-setup';
  const connector=await api('/v1/connectors',{method:'POST',status:201,body:{name:'Synthetic Monday',slug:'monday',template_slug:'monday',driver:'graphql',auth_type:'bearer',environment:'dev',base_url:origin+'/v2'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token}});
  const adminSession=session;
  stage='model-and-member-setup';
  await configureModel(boot.tenant_id);
  const memberSession=session;
  if(actorControl) {
    const positive=await api('/v1/connectors',{method:'POST',status:201,body:{
      name:'Synthetic dispatch control',slug:'monday-positive',driver:'http',auth_type:'none',environment:'dev',base_url:origin,
    }});
    report.connectors=await Promise.all([connector,positive].map(async ({id})=>{
      const saved=await api('/v1/connectors/'+id,adminSession);
      return {id,environment:saved.environment,driver:saved.driver};
    }));
    assert.ok(report.connectors.every(connection=>connection.environment==='dev'));
    for(const [actor, actorSession] of [['admin',adminSession],['member',memberSession]]) {
      session=actorSession;
      current={id:'configured-create-item-'+actor,expected:'One item is written after same-actor dev activation and Run once.',attempts:[],http:[],admin:actorSession};
      report.cases.push(current);
      const configured=await measure('create-item',{board_id:101,group_id:'handoff',item_name:'Friday shipment '+actor},'configured',connector.id,actor);
      current.status=!configured.row.error && configured.row.approval_http===200 && configured.row.execution?.outcome?.kind==='succeeded' &&
        configured.row.provider_calls.length===1 && configured.after.items.length===configured.before.items.length+1 ? 'passed':'inconclusive';
      const control=await measure('create-item',{},'positive',positive.id,actor);
      current.positive=!control.row.error && control.row.approval_http===200 && control.row.execution?.outcome?.kind==='succeeded' &&
        isDeepStrictEqual(control.row.provider_calls,[{positive_write:actor}]) ? 'passed':'inconclusive';
      delete current.admin;
      current=undefined;
    }
  } else {
    await check('monday-route-handoff-to-active-board','list-boards',{},m=>{
      const result=find(m.step?.output_preview,'boards');
      return verdict(m,isDeepStrictEqual(result,m.after.boards.map(({columns,...b})=>b))&&m.row.provider_calls.length===1);
    },connector.id,adminSession);
    await check('monday-create-handoff-work-item','create-item',{board_id:101,group_id:'handoff',item_name:'Friday shipment'},m=>{
      const created=m.after.items.filter(i=>!m.before.items.some(b=>b.id===i.id));
      return verdict(m,created.length===1&&created[0].board==='101'&&created[0].group==='handoff'&&find(m.step?.output_preview,'create_item')?.id===created[0].id&&m.row.provider_calls.length===1);
    },connector.id,adminSession);
    await check('monday-advance-only-selected-item-status','update-item-column',{board_id:101,item_id:401,column_id:'status',value:'{"label":"Ready"}'},m=>{
      const expected=m.before.items.map(i=>i.id==='401'?{...i,status:'Ready'}:i);
      return verdict(m,isDeepStrictEqual(m.after.items,expected)&&m.row.provider_calls.length===1&&find(m.step?.output_preview,'change_column_value')?.id==='401');
    },connector.id,adminSession);
  }
  if(report.cases.some(c=>c.status!=='passed' || (actorControl && c.positive!=='passed'))) process.exitCode=1;
} catch(error) {
  Object.assign(report,{stage,error:errorText(error)});
  explainUnreached(report.cases,report);
  process.exitCode=1;
}
finally {
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  model?.close();
  fixture.close();
}
