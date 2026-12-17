import {openRunAudit,verifyAuditEvent} from './run-audit.mjs';
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,SUBKIT_API_KEY:key,QA_RUNTIME:runtime,QA_RELEASE_TAG:release}=process.env;
const evidence=runtime+'/evidence';
const wire=[];
const report={release,goal:'audit-reopen-actor-window-failed-prod-run',observations:[],wire};
let stage='initialize',browser;
class Client {
  constructor(persona, key) { this.persona = persona; this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const response = await fetch(base + '/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
        ...(this.protocol ? { 'MCP-Protocol-Version': this.protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(25000),
    });
    this.session ||= response.headers.get('mcp-session-id');
    const log = { persona: this.persona, method, http: response.status, id, tool: params?.name, arguments: params?.arguments };
    wire.push(log);
    assert.equal(response.status, notification ? 202 : 200);
    if (notification) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop();
          for (const message of messages) {
            const rows = message.split(/\r?\n/).filter(row => row.startsWith('data:'));
            if (!rows.length) continue;
            const candidate = JSON.parse(rows.map(row => row.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await response.json();
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    if (method === 'tools/call') log.response = envelope.result;
    return envelope.result;
  }
  async initialize() {
    const initial = await this.rpc('initialize', {
      protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'subkit-qa-incident-review', version: '1.0.0' },
    });
    this.protocol = initial.protocolVersion;
    await this.rpc('notifications/initialized', undefined, true);
    return initial;
  }
  async refresh() {
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    return tools;
  }
  async call(name, args) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', { name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    if (result.structuredContent) return result.structuredContent;
    const text = result.content.find(item => item.type === 'text').text;
    return JSON.parse(text);
  }
}

async function http(path,{method='GET',body,status=200,page,csrf,environment,auth=key}={}){
  const options={method,headers:{...(page?{'x-subkit-csrf':csrf??''}:auth?{authorization:'Bearer '+auth}:{}),
    ...(environment&&{'x-subkit-environment':environment}),...(body!==undefined&&{'content-type':'application/json'})},...(body!==undefined&&{body:JSON.stringify(body)})};
  const result=page?await page.evaluate(async({path,options})=>{
    const r=await fetch(path,options);
    return {status:r.status,data:await r.json().catch(()=>null)};
  },{path,options}):await fetch(base+path,{...options,signal:AbortSignal.timeout(15000)})
    .then(async r=>({status:r.status,data:await r.json().catch(()=>null)}));
  assert.equal(result.status,status,method+' '+path+' '+(result.data?.code??''));
  return result.data;
}
async function login(){
  const page=await browser.newPage({locale:'en-US'});
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const {csrf_token:csrf}=await http('/v1/cockpit/bootstrap',{page});
  assert.ok(csrf);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:4000}).then(()=>true,()=>false))await skip.click();
  return {page,csrf};
}
const note=(data)=>report.observations.push({stage,...data});
const name='Synthetic dispatch incident';
const screenshot=(page,file)=>page.screenshot({path:evidence+'/'+file,mask:[page.locator('input'),page.getByText(/qa\.example/i)]});
async function operator(){
  const user=await http('/v1/identity/users',{method:'POST',status:201,body:{
    email:'dispatch-operator@qa.example',display_name:'Synthetic dispatch operator',role:'admin',invite:{},
  }});
  await http('/v1/identity/invites/redeem',{method:'POST',auth:null,body:{token:user.invite.plaintext_token}});
  const issued=await http('/v1/identity/api-keys',{method:'POST',status:201,body:{
    owner_kind:'user',owner_id:user.id,name:'Synthetic incident origin',expires_at:new Date(Date.now()+20*60_000).toISOString(),
  }});
  return {id:user.id,key:issued.plaintext_key};
}
function cli(...args){
  return execFileSync(process.env.SUBKIT_CLI,args,{
    env:{...process.env,HOME:runtime+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_COLOR:'1',NO_UPDATE_CHECK:'1'},
    stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:25000,
  });
}
const compact=({id,action,actor_id,resource_id,execution_id,correlation_id,result,ts})=>
  ({id,action,actor_id,resource_id,execution_id,correlation_id,result,ts});
try{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  stage='provision-same-display-name-dev-and-prod';
  const origin=await operator();
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  const session=await login();
  const page=session.page;
  async function prepare(env){
    const definition={name,slug:'qa-dispatch-'+env,
      input_schema:{type:'object',properties:{incident:{type:'string'}},required:['incident']},
      steps:[{id:'dispatch',kind:'transform',language:'javascript',expression:"throw new Error(input.input.incident);"}]};
    const draft=await http('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    const path='/v1/workflows/'+draft.workflow_id;
    const preview=await http(path+'/versions/'+draft.version_id+'/authority-preview?environment='+env);
    const grant=await http(path+'/execution-authorities',{...session,method:'POST',status:201,body:{
      workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:env,
      valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
      max_runs:2,activation:{expected_current_version_id:null},
    }});
    return {id:draft.workflow_id,version:draft.version_id,authority:grant.id,env};
  }
  const prod=await prepare('prod');
  const dev=await prepare('dev');
  async function failure(workflow,actor,incident){
    const started=await http('/v1/executions',{method:'POST',auth:actor,environment:workflow.env,body:{
      source:'saved',workflow_id:workflow.id,execution_authority_id:workflow.authority,input:{incident},
    }});
    const row=await http('/v1/executions/'+started.execution_id);
    note({fixture:{run:row.id,workflow:row.workflow_id,environment:row.execution_environment,status:row.status,incident}});
    assert.equal(row.status,'failed');
    assert.equal(row.execution_environment,workflow.env);
    return row;
  }
  const old=await failure(prod,origin.key,'OLD-DISPATCH-COUNT');
  await delay(1200);
  const since=new Date().toISOString();
  const other=await failure(dev,key,'DEV-DRY-RUN-COUNT');
  const target=await failure(prod,origin.key,'PROD-LEDGER-MISMATCH');
  await delay(500);
  const until=new Date().toISOString();
  const runId=target.id;
  stage='find-exact-failed-prod-run-in-cockpit';
  const filters=new URLSearchParams({runs:'all',runs_workflow:prod.id,runs_status:'failed',runs_from:since,runs_to:until});
  await page.goto(base+'/cockpit/?'+filters);
  const runs=page.getByTestId('resource-runs').or(page.getByTestId('workflow-history'));
  const links=runs.locator('a[href*="/runs/"]:visible');
  await runs.locator('a[href$="/runs/'+runId+'"]').first().waitFor({timeout:10000});
  const listed=await links.evaluateAll(anchors=>[...new Set(anchors.map(a=>new URL(a.href).pathname.split('/').at(-1)))]);
  note({listed,excluded:[old.id,other.id],target:runId,window:{since,until},productionWorkflow:prod.id});
  assert.deepEqual(listed,[runId]);
  await screenshot(page,'filtered-run-history.png');
  await runs.locator('a[href$="/runs/'+runId+'"]').first().click();
  await page.waitForURL(url=>url.pathname.endsWith('/runs/'+runId));
  const outcome=page.getByTestId('run-detail-outcome').filter({visible:true}).first();
  await outcome.waitFor({timeout:10000});
  assert.match(await outcome.innerText(),/dispatch/);
  const detail=JSON.parse(cli('executions','get',runId,'--json'));
  const steps=(await http('/v1/executions/'+runId+'/steps')).items;
  note({cli:{id:detail.id,environment:detail.execution_environment,status:detail.status},steps});
  assert.equal(detail.id,runId);
  assert.equal(detail.execution_environment,'prod');
  assert.ok(JSON.stringify(steps).includes('PROD-LEDGER-MISMATCH'));
  await screenshot(page,'failed-run.png');

  stage='inspect-audit-and-export-actor-window';
  const query=new URLSearchParams({actor_id:origin.id,ts_from:since,ts_to:until,action:'execution.started'});
  const audit=(await http('/v1/audit-log?'+query)).items.map(compact);
  note({audit,actor:origin.id});
  assert.equal(audit.length,1);
  assert.equal(audit[0].actor_id,origin.id);
  assert.ok([audit[0].execution_id,audit[0].resource_id].includes(runId));
  const runAuditUrl=await openRunAudit(page,base,runId);
  note({runAuditLink:runAuditUrl.pathname+runAuditUrl.search});
  const mark=phase=>{stage=phase;note({phase});};
  mark('open-selected-event');
  query.set('entry',audit[0].id);
  await page.goto(base+'/cockpit/audit?'+query);
  const openedEvent=page.getByTestId('audit-timeline-event').filter({
    has:page.getByTestId('audit-timeline-entry-open').and(page.locator('[aria-expanded="true"]'))
  });
  await openedEvent.waitFor({state:"visible",timeout:10000});
  assert.equal(await openedEvent.count(),1);
  const technicalToggle=openedEvent.getByTestId('audit-detail-technical-toggle');
  assert.equal(await technicalToggle.getAttribute('aria-expanded'),'false');
  assert.equal(await openedEvent.getByText(runId,{exact:true}).count(),0);
  assert.ok(!(await openedEvent.ariaSnapshot()).split('\n').filter(line=>!line.trim().startsWith('- /url:')).join('\n').includes(runId));
  await technicalToggle.click();
  await openedEvent.getByText(runId,{exact:true}).first().waitFor({timeout:10000});
  assert.equal(await technicalToggle.getAttribute('aria-expanded'),'true');
  await page.getByText('Synthetic dispatch operator',{exact:true}).first().waitFor({timeout:10000});
  mark('verify-selected-event');
  await verifyAuditEvent(openedEvent,{eventId:audit[0].id,runId,actorId:origin.id,
    actor:'Synthetic dispatch operator',workflow:name},mark);
  mark('check-event-count');
  const eventRows=await page.getByTestId('audit-timeline-entry-open').count();
  assert.equal(eventRows,1);
  await screenshot(page,'actor-window-audit.png');
  mark('export-actor-window');
  const exported=evidence+'/audit-export.ndjson';
  cli('audit','export','--actor='+origin.id,'--action=execution.started','--since='+since,'--to='+until,'--output='+exported);
  const entries=readFileSync(exported,'utf8').split('\n').filter(Boolean).map(JSON.parse);
  assert.deepEqual(entries.map(compact),audit);
  mark('reopen-exported-event');
  const reopened=JSON.parse(cli('audit','show',audit[0].id));
  assert.deepEqual(compact(reopened),audit[0]);
  note({exportRows:entries.length,reopened:compact(reopened),visibleAuditRows:eventRows});

  mark('mcp-independent-run-readback');
  const client=new Client('incident-reviewer',key);
  const initialized=await client.initialize();
  await client.refresh();
  const mcp=await client.call('get_execution',{id:runId});
  assert.equal(mcp.execution.id,runId);
  assert.equal(mcp.execution.workflow_id,prod.id);
  assert.equal(mcp.execution.status,'failed');
  note({server:initialized.serverInfo,execution:mcp.execution});
  report.result='passed';
}catch(error){
  report.result='incomplete';
  report.interruption={stage,error:String(error.message).split('\n').slice(0,9).join('\n')};
  const page=browser?.contexts()[0]?.pages()[0];
  if(page){
    report.interruption.visible=(await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(-3800);
    await screenshot(page,'interruption.png').catch(()=>{});
  }
  process.exitCode=1;
}finally{
  await browser?.close();
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
