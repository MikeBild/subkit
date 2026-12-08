import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';

const out=process.argv[2];
const {QA_BASE,QA_CHAT_ENGINE_CONTAINER,SUBKIT_BOOTSTRAP_KEY}=process.env;
const start=new Date().toISOString();
const source='https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/when-subkit-asks.en.md#L66-L76';
const draftContract=process.argv[3]==='chat-draft-save-contract';
const draftSource='https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/first-workflow.en.md#L41-L48';
const report={id:draftContract?'chat-first-draft-saved-automatically-before-final-run':'chat-typed-yes-keeps-action-card-open-without-saving',start,status:'inconclusive',http:[],source:draftContract?draftSource:source,
  validUntil:draftContract?null:'14.11.1',
  expected:draftContract?'A completed draft is saved automatically as an inactive version, and no draft-save card waits for a click.':'Typing yes is recorded as an ordinary message. No approval or save occurs, and the same card stays open. Only the separate Decline button resolves it as declined.'};
let browser;
let stage='establish a real actionable card using the built-in mock';
function receipt(method,route,status,json) {
  report.http.push({time:new Date().toISOString(),method,route,status,reason:json?.code??null});
}
async function request(key,method,route,body) {
  const res=await fetch(new URL(route,QA_BASE),{
    method,signal:AbortSignal.timeout(12000),
    headers:{...(key&&{authorization:'Bearer '+key}),...(body&&{'content-type':'application/json'})},
    body:body&&JSON.stringify(body),
  });
  const json=await res.json().catch(()=>null);
  receipt(method,route,res.status,json);
  return {status:res.status,json};
}
async function api(key,method,route,body,status=200) {
  const result=await request(key,method,route,body);
  assert.equal(result.status,status,method+' '+route+' '+(result.json?.code??''));
  return result.json;
}
async function member(admin,name) {
  const person=await api(admin,'POST','/v1/identity/users',{
    email:name+'@example.test',display_name:name,role:'member',invite:{},
  },201);
  await api(null,'POST','/v1/identity/invites/redeem',{token:person.invite.plaintext_token});
  const create=async label=>(await api(admin,'POST','/v1/identity/api-keys',{
    owner_kind:'user',owner_id:person.id,name:label,
  },201)).plaintext_key;
  return {key:await create(name+' operator'),independent:await create(name+' independent')};
}
async function signIn(key) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.goto(QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(key);
  const form=input.locator('xpath=ancestor::form');
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  receipt('POST','/v1/identity/login/start',response.status());
  assert.equal(response.status(),302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:3500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}
function assertEngineLog() {
  assert.match(QA_CHAT_ENGINE_CONTAINER,/^[0-9a-f]{64}$/);
  const logs=execFileSync('docker',['logs','--timestamps','--since',start,QA_CHAT_ENGINE_CONTAINER],{
    encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','ignore'],
  });
  const paths=new Set(report.http.map(row=>row.route));
  const selected=[];
  const counts=new Map();
  for(const line of logs.split('\n')) {
    const split=line.indexOf(' ');
    const timestamp=line.slice(0,split);
    if(split<0||!Number.isFinite(Date.parse(timestamp))||Date.parse(timestamp)<Date.parse(start)) continue;
    let row;
    try {row=JSON.parse(line.slice(split+1));} catch {continue;}
    if(row.module==='conversation_persistence' && row.conversation_id===report.conversationId &&
      ['commit_gate.auto_bypass','commit_gate.denied'].includes(row.action)) {
      selected.push({timestamp,route:null,status:null,execution_id:null,
        conversation_id:row.conversation_id,action:row.action});
    }
    if(row.module!=='http'||row.action!=='request.completed'||!paths.has(row.path)
      ||!Number.isInteger(row.status)||!['GET','PUT','POST','DELETE'].includes(row.method)) continue;
    const key=JSON.stringify([row.method,row.path,row.status]);
    counts.set(key,(counts.get(key)??0)+1);
    selected.push({timestamp,method:row.method,route:row.path,status:row.status,execution_id:null});
  }
  writeFileSync(join(out,'engine-operations.jsonl'),selected.map(row=>JSON.stringify(row)).join('\n')+'\n');
  for(const row of report.http) {
    const key=JSON.stringify([row.method,row.route,row.status]);
    assert.ok((counts.get(key)??0)>0,'Missing native Engine receipt '+key);
    counts.set(key,counts.get(key)-1);
  }
  report.engineLog={assertedReceipts:report.http.length,
    matchingGateEvents:selected.filter(row=>row.conversation_id===report.conversationId && row.action).map(row=>row.action),executionIds:[],explanation:'The journey exercises a chat turn and does not trigger a workflow execution.'};
}

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const controls=page=>page.getByTestId(/^chat-(message-[0-9]+-)?approval$/).filter({visible:true}).first();
const input=page=>page.getByTestId('chat-composer-input');
const pending=detail=>detail.resume_summary?.pending_approval??null;
async function poll(read,accept,timeout=18000) {
  const end=Date.now()+timeout;
  do {
    const value=await read();
    if(accept(value)) return value;
    await delay(450);
  } while(Date.now()<end);
  return null;
}
async function clickAndObserve(page,action,match) {
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST' && match(new URL(r.url()).pathname),{timeout:25000}),
    action(),
  ]);
  const type=response.headers()['content-type']||'';
  const json=type.includes('application/json')?await response.json().catch(()=>null):null;
  receipt('POST',new URL(response.url()).pathname,response.status(),json);
  const finished=await response.finished();
  assert.equal(finished,null,'Engine response stream did not close cleanly');
  return {route:new URL(response.url()).pathname,status:response.status(),code:json?.code??null};
}
async function setAskFirst(page,key,readKey) {
  await page.getByTestId('nav-settings').filter({visible:true}).first().click();
  await page.getByTestId('settings-area-nav-rules').filter({visible:true}).first().click();
  const setting='/v1/identity/me/setup';
  const toggle=page.getByTestId('settings-rules-ask-first-switch');
  await toggle.waitFor();
  assert.equal((await api(key,'GET',setting)).ask_before_writing,false);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname===setting),
    toggle.click(),
  ]);
  const saved=await response.json();
  receipt('PUT',setting,response.status(),saved);
  assert.equal(response.status(),200);
  assert.equal((await api(readKey,'GET',setting)).ask_before_writing,true);
  report.askFirst=true;
}
async function workflows(key) {
  const list=await api(key,'GET','/v1/workflows');
  const items=Array.isArray(list)?list:list.items??list.workflows;
  assert.ok(Array.isArray(items));
  return items.map(({id,slug})=>({id,slug})).sort((a,b)=>a.id.localeCompare(b.id));
}

try {
  assert.equal(new URL(QA_BASE).hostname,'127.0.0.1');
  const boot=await api(null,'POST','/v1/bootstrap/complete',{
    token:SUBKIT_BOOTSTRAP_KEY,admin_email:'chat-owner@example.test',tenant_name:'Chat approval QA',
    llm_provider:'mock',llm_api_key:'mock',
  });
  const person=await member(boot.api_key,'chat-approval-member');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  const page=await signIn(person.key);
  if(!draftContract) await setAskFirst(page,person.key,person.independent);
  else {
    const setup=await api(person.independent,'GET','/v1/identity/me/setup');
    assert.equal(setup.ask_before_writing,false);
    report.askFirst=false;
  }
  const baseline=await workflows(person.independent);
  await page.goto(new URL('/cockpit/chat/new',QA_BASE).href);
  await input(page).fill('Create a sample workflow to list users for an offline demonstration.');
  const opened=await clickAndObserve(page,()=>page.getByTestId('chat-composer-submit').click(),
    path=>path==='/v1/conversations');
  assert.equal(opened.status,200);
  await page.waitForURL(/\/cockpit\/chat\/[0-9a-f-]{36}$/);
  const id=new URL(page.url()).pathname.split('/').at(-1);
  report.conversationId=id;
  const route='/v1/conversations/'+id;
  const detail=()=>api(person.independent,'GET',route);
  if(draftContract) {
    stage='read the actual workflow inventory before any save action';
    const outcome=await poll(async()=>{
      const [saved,conversation]=await Promise.all([workflows(person.independent),detail()]);
      const created=saved.filter(row=>!baseline.some(previous=>previous.id===row.id));
      return {created,conversation};
    },value=>value.created.length>0 || pending(value.conversation)?.prompt?.kind==='save_workflow_draft');
    assert.ok(outcome,'The built-in mock did not prepare an independently observable workflow or approval');
    report.draft={baseline,added:outcome.created,approval:pending(outcome.conversation)?.id??null,
      engineConversationStatus:outcome.conversation.conversation.status};
    if(outcome.created.length>0) {
      assert.equal(outcome.created.length,1);
      const added=outcome.created[0];
      const saved=await api(person.independent,'GET','/v1/workflows/'+added.id);
      const workflow=saved.workflow??saved;
      assert.equal(workflow.id,added.id);
      report.draft.persisted={id:workflow.id,name:workflow.name,slug:workflow.slug,lifecycle:workflow.lifecycle??null};
      assert.equal(report.draft.approval,null);
      assert.equal(await controls(page).isVisible(),false);
      const reopened=await signIn(person.independent);
      await reopened.getByTestId('nav-workflows').filter({visible:true}).first().click();
      await reopened.getByText(workflow.name,{exact:true}).filter({visible:true}).first().waitFor();
      await reopened.screenshot({path:join(out,'workflow-listed-without-save-click.png'),animations:'disabled',
        mask:[reopened.getByText(/@example\.test/).filter({visible:true})],maskColor:'#4b5563'});
      report.status='passed';
    } else {
      await controls(page).getByRole('button',{name:'Decline',exact:true}).waitFor();
      await page.screenshot({path:join(out,'draft-awaiting-explicit-save.png'),animations:'disabled',
        mask:[page.getByText(/@example\.test/).filter({visible:true})],maskColor:'#4b5563'});
      report.status='failed';
      process.exitCode=1;
    }
  } else {
    const before=await poll(detail,d=>pending(d)?.prompt?.kind==='save_workflow_draft');
    assert.ok(before,'Built-in mock did not open an actionable draft-save confirmation');
    const approval=pending(before);
    const card=controls(page);
    const declineButton=card.getByRole('button',{name:'Decline',exact:true});
    await declineButton.waitFor();
    report.before={approvalId:approval.id,kind:approval.prompt.kind,expiresAt:approval.expires_at,
      workflowInventory:await workflows(person.independent)};
    assert.deepEqual(report.before.workflowInventory,baseline);
    report.declineEnabled=await poll(()=>declineButton.isEnabled(),Boolean,12000);
    if(!report.declineEnabled) {
      await page.screenshot({path:join(out,'chat-decline-control-still-disabled.png'),animations:'disabled',
        mask:[page.getByText(/@example\.test/).filter({visible:true})],maskColor:'#4b5563'});
      report.beforeAfterWait={approvalId:pending(await detail())?.id??null};
    }
    assert.equal(report.declineEnabled,true,'Decline never became actionable after the completed turn');

    stage='type yes and compare the persisted transcript and approval';
    await input(page).fill('yes');
    report.typed=await clickAndObserve(page,()=>page.getByTestId('chat-composer-submit').click(),
      path=>path.startsWith(route+'/'));
    const after=await detail();
    const typedMessage=after.messages.filter(m=>m.role==='user').flatMap(m=>m.parts||[])
      .filter(p=>p.type==='text'&&p.text==='yes');
    report.afterType={ordinaryYes:typedMessage.length,approvalId:pending(after)?.id??null,
      workflowInventory:await workflows(person.independent)};
    await page.screenshot({path:join(out,'chat-after-typed-yes.png'),animations:'disabled',
      mask:[page.getByText(/@example\.test/).filter({visible:true})],maskColor:'#4b5563'});
    const stayed=report.afterType.approvalId===approval.id;
    const unchanged=JSON.stringify(report.before.workflowInventory)===JSON.stringify(report.afterType.workflowInventory);
    const typedContract=report.typed.route===route+'/messages'&&report.typed.status===200&&typedMessage.length===1&&stayed&&unchanged;

    if(stayed) {
      stage='use the actual Decline button and verify it resolved the same card';
      const target=card.getByRole('button',{name:'Decline',exact:true});
      await target.waitFor();
      report.decline=await clickAndObserve(page,()=>target.click(),path=>path.startsWith(route+'/elicitations/')&&path.endsWith('/respond'));
      const declined=await poll(detail,d=>pending(d)?.id!==approval.id);
      report.afterDecline={approvalId:pending(declined??{})?.id??null,
        workflowInventory:await workflows(person.independent),closed:!!declined};
      assert.equal(report.decline.status,200);
      assert.equal(report.afterDecline.closed,true);
      assert.deepEqual(report.afterDecline.workflowInventory,report.before.workflowInventory);
    }
    report.status=typedContract?'passed':'failed';
    if(!typedContract) process.exitCode=1;
  }
} catch(error) {
  report.stage=stage;
  report.diagnostic=String(error.message).split('\n').slice(0,8).join('\n');
  report.status=stage==='establish a real actionable card using the built-in mock'?'blocked':'inconclusive';
  process.exitCode=1;
} finally {
  try {assertEngineLog();} catch(error) {
    report.engineLogError=String(error.message).split('\n')[0];
    report.status='inconclusive';
    process.exitCode=1;
  }
  await browser?.close();
  report.finished=new Date().toISOString();
  writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
}
