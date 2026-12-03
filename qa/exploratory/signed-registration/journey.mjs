import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const evidence=runtime+'/evidence';
const report={release:PIN.tag,planned:3,goals:[],mail:{providerCalls:0,confirmedInboxReceipts:0,delivery:'unverified'}};
let admin, browser, stage;

async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||''));
  return {status:res.status, json};
}

async function createUser(email, role) {
  const user = (await request('/v1/identity/users', {method:'POST',expected:201,body:{email,display_name:role,role,invite:{}}})).json;
  await request('/v1/identity/invites/redeem',{method:'POST',expected:200,key:null,body:{token:user.invite.plaintext_token}});
  return user;
}

async function issueKey(user,name,scopes) {
  return (await request('/v1/identity/api-keys',{method:'POST',expected:201,body:{
    owner_kind:'user',owner_id:user,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+45*60000).toISOString(),
  }})).json.plaintext_key;
}

async function cockpit(browser, key) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}

const event='registration.requested';
const gmail='https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const name='Synthetic signed registration';
const drafts='/v1/workflows/drafts';
const workflow=id=>'/v1/workflows/'+id;
const records=async (path,key)=>(await request(path,{key,expected:200})).json;
const inventory=async (id,key)=>(await records('/v1/executions?workflow_id='+id,key)).items;
const authorities=async (id,key)=>(await records(workflow(id)+'/execution-authorities',key)).items;

async function goal(id,expected,work) {
  const item={id,expected,evidence:[]};
  report.goals.push(item);
  try {
    await work(facts=>item.evidence.push(facts),item);
    item.status??='passed';
  } catch(error) {
    item.status='inconclusive';
    item.diagnostic={stage,message:String(error.message).split('\n').slice(0,8).join('\n')};
    process.exitCode=1;
  }
}

async function binding(key,id,slug,secret) {
  return (await request('/v1/webhooks/inbound',{key,method:'POST',expected:201,body:{
    slug,workflow_id:id,verifier:'standard',secret,active:true,native_verifier_config:{events:[event]},
  }})).json;
}

const simple={
  name,slug:'synthetic-registration-review',
  input_schema:{type:'object',required:['id','type','body'],properties:{
    id:{type:'string',format:'uuid'},type:{const:event},
    body:{type:'object',additionalProperties:false,required:['event','reference','workshop'],properties:{
      event:{const:event},reference:{type:'string',format:'uuid'},workshop:{enum:['beginner','advanced']},
    }},
  }},
  steps:[{id:'assign',kind:'transform',language:'javascript',
    expression:"const request = input.input.body; const decision = request.workshop === 'advanced' ? 'manual review' : 'standard seat queue'; return {result_markdown: request.reference + ' · ' + decision};"}],
};

async function signed(slug,secret,raw,ref) {
  const time=String(Math.floor(Date.now()/1000));
  const signature=createHmac('sha256',secret).update(ref+'.'+time+'.'+raw).digest('base64');
  const response=await fetch(base+'/v1/hooks/'+slug,{method:'POST',body:raw,signal:AbortSignal.timeout(18000),headers:{
    'content-type':'application/json','webhook-id':ref,'webhook-type':event,
    'webhook-timestamp':time,'webhook-signature':'v1,'+signature,
  }});
  const body=await response.json().catch(()=>({}));
  return {http:response.status,accepted:body.accepted,deduped:body.deduped,reason:body.reason,executionId:body.execution_id};
}

async function completion(key,id) {
  const end=Date.now()+22000;
  do {
    const item=await records('/v1/executions/'+id,key);
    if (['succeeded','failed','cancelled','aborted','timed_out'].includes(item.status)) {
      return {status:item.status,output:item.result_markdown,version:item.workflow_version_id,source:item.request_source};
    }
    await new Promise(resolve=>setTimeout(resolve,300));
  } while (Date.now()<end);
  throw new Error('Execution did not reach a terminal state');
}

try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'receipt-operator@subkit-qa.example',tenant_name:'Synthetic registration QA',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const operator=await issueKey(boot.user_id,'Registration operator');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const page=await cockpit(browser,operator);
  const egressBefore=await records('/v1/settings/egress.mode',operator);

  await goal('transactional-email-replies','An approved Gmail connection and allowed recipient fixture are required to verify inbox delivery.',async (note,item)=>{
    stage='released provider prerequisite';
    const rs=await records('/v1/connectors',operator);
    const connectors=rs.items??rs;
    note({configuredGmailConnections:connectors.filter(x=>/gmail/i.test(x.slug??'')).length,
      reviewedTarget:gmail,allowedSyntheticGmailReceiver:false,providerCredentialsUsed:false,sendAttempted:false});
    assert.ok(Array.isArray(connectors));
    item.status='blocked';
    item.reason='No approved Gmail connection or contract-faithful allowed receiver for the pinned Gmail endpoint.';
  });

  await goal('operator-approval-review-and-cancel','A human can review the exact prepared registration workflow and leave it inactive without creating a grant or execution.',async note=>{
    stage='Gmail transactional draft';
    const initial=(await request(drafts,{key:operator,method:'POST',expected:201,body:{definition:{
      ...simple,name:'Reviewed Gmail registration receipt',slug:'gmail-registration-receipt',
    }}})).json;
    const path=workflow(initial.workflow_id);
    const signedSource=await binding(operator,initial.workflow_id,'gmail-registration-receipt','whsec_'+randomBytes(32).toString('base64'));
    const def={
      name:'Reviewed Gmail registration receipt',slug:'gmail-registration-receipt',execution_privacy:'sensitive',
      input_schema:{type:'object',required:['id','type','body'],properties:{id:{type:'string',format:'uuid'},type:{const:event},
        body:{type:'object',additionalProperties:false,required:['event','reference','contact'],properties:{
          event:{const:event},reference:{type:'string',format:'uuid'},
          contact:{type:'object',additionalProperties:false,required:['address'],properties:{address:{type:'string',pattern:'^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$',maxLength:150}}},
        }},
      }},
      steps:[
        {kind:'transform',id:'compose',language:'javascript',expression:
          "const req = input.input.body; const text = 'From: sender@example.test\\r\\nTo: ' + req.contact.address + '\\r\\nSubject: Registration received\\r\\nContent-Type: text/plain\\r\\n\\r\\nWe received your registration.\\r\\n'; const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; let raw = ''; for (let i=0; i<text.length; i+=3) { const x=text.charCodeAt(i), y=text.charCodeAt(i+1)||0, z=text.charCodeAt(i+2)||0; raw += a[x>>2]+a[((x&3)<<4)|(y>>4)]+(i+1<text.length?a[((y&15)<<2)|(z>>6)]:'')+(i+2<text.length?a[z&63]:''); } return {raw};"},
        {kind:'request',id:'reply',method:'POST',url:gmail,body:{raw:'${steps.compose.raw}'},max_retries:0,transactional_delivery:{
          kind:'gmail_transactional',webhook_id:signedSource.id,event_type:event,event_type_input:'body.event',
          request_id_input:'body.reference',recipient_input:'body.contact.address',from:'sender@example.test',
          content_type:'text/plain',max_body_bytes:1024,
        }},
      ],
    };
    const saved=await request(path+'/draft',{key:operator,method:'PUT',body:{definition:def,expected_draft_version_id:initial.version_id}});
    note({draftHttp:saved.status,code:saved.json?.code??null,bindingId:signedSource.id});
    assert.equal(saved.status,200);
    const ver=saved.json.version_id;
    const preview=await request(path+'/versions/'+ver+'/authority-preview?environment=prod',{key:operator});
    note({previewHttp:preview.status,eligible:preview.json?.eligible_for_repeated_runs??null,previewCode:preview.json?.code??null,
      digestPresent:typeof preview.json?.digest==='string'});
    assert.equal(preview.status,200);
    const before=await authorities(initial.workflow_id,operator);
    stage='Cockpit approval review';
    await page.goto(base+'/cockpit/workflows/'+initial.workflow_id+'#workflow-automation');
    const affordance=page.getByTestId('workflow-automation').getByRole('button',{name:/approve/i}).first();
    if (await affordance.waitFor({timeout:10000}).then(()=>true).catch(()=>false)) {
      await affordance.click();
      const sheet=page.getByTestId('authority-grant-dialog');
      await sheet.waitFor({timeout:8000});
      const cancel=page.getByTestId('authority-grant-cancel');
      await cancel.waitFor({timeout:5000});
      const reviewed=sheet.getByTestId('authority-transactional-boundary');
      await reviewed.waitFor({timeout:10000});
      const reviewText=(await reviewed.innerText()).trim();
      await page.screenshot({path:evidence+'/operator-review.png'});
      note({cockpitReviewOpened:true,reviewedBoundary:reviewText,showsSender:reviewText.includes('sender@example.test')});
      await cancel.focus();
      await cancel.press('Enter');
      note({cancelInvokedByKeyboard:true});
      await sheet.waitFor({state:'hidden',timeout:8000});
      note({reviewClosed:true});
    } else {
      await page.screenshot({path:evidence+'/operator-preflight.png'});
      throw new Error('Cockpit approval affordance unavailable on the prepared draft');
    }
    const reopened=await records(path+'/draft',operator);
    const after=await authorities(initial.workflow_id,operator);
    const receipts=await records(path+'/transactional-mail-receipts?limit=20&offset=0',operator);
    const runRows=await inventory(initial.workflow_id,operator);
    const reflected=JSON.stringify(receipts);
    note({activeVersion:reopened.current_version_id,authorityCount:after.length,executions:runRows.length,
      receipts:receipts.items?.length??null,emptyReceiptResponseContainsNoSenderOrRaw:!reflected.includes('sender@example.test')&& !reflected.includes('raw')});
    assert.equal(reopened.current_version_id,null);
    assert.equal(before.length,0);
    assert.equal(after.length,0);
    assert.equal(runRows.length,0);
    assert.equal(receipts.items?.length,0);
  });

  await goal('signed-registration-routing','A signed registration produces one durable routing result, an ordinary replay produces no second run, and a corrected new request gets a distinct result.',async note=>{
    stage='alternate approval and binding';
    const draft=(await request(drafts,{key:operator,method:'POST',expected:201,body:{definition:simple}})).json;
    const path=workflow(draft.workflow_id);
    const preview=await records(path+'/versions/'+draft.version_id+'/authority-preview?environment=prod',operator);
    const author=await page.evaluate(async({path,preview,version})=>{
      const bootstrap=await fetch('/v1/cockpit/bootstrap');
      const csrf=(await bootstrap.json()).csrf_token;
      const r=await fetch(path+'/execution-authorities',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf},
        body:JSON.stringify({workflow_version_id:version,execution_environment:'prod',expected_manifest_digest:preview.digest,
          valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:4,
          activation:{expected_current_version_id:null}})});
      const data=await r.json();
      return {status:r.status,id:data.id,code:data.code};
    },{path,preview,version:draft.version_id});
    assert.equal(author.status,201,JSON.stringify(author));
    const secret='whsec_'+randomBytes(32).toString('base64');
    const slug='synthetic-workshop-registration';
    const hook=await binding(operator,draft.workflow_id,slug,secret);
    const reopened=await records('/v1/webhooks/inbound/'+hook.id,operator);
    assert.equal(reopened.active,true);
    assert.deepEqual(await inventory(draft.workflow_id,operator),[]);
    const firstId=randomUUID();
    const correctedId=randomUUID();
    const payload=(ref,workshop)=>JSON.stringify({event,reference:ref,workshop});
    stage='first signed request and routine retry';
    const started=performance.now();
    const first=await signed(slug,secret,payload(firstId,'beginner'),firstId);
    note({firstHttp:first,approvalId:author.id,approvedVersion:draft.version_id,bindingActive:reopened.active});
    assert.equal(first.http,200);
    assert.equal(first.accepted,true);
    const baseResult=await completion(operator,first.executionId);
    const firstMs=Math.round(performance.now()-started);
    const repeat=await signed(slug,secret,payload(firstId,'beginner'),firstId);
    const afterRepeat=await inventory(draft.workflow_id,operator);
    note({firstResult:baseResult,firstMs,repeat,runCountAfterReplay:afterRepeat.length});
    assert.equal(baseResult.status,'succeeded');
    assert.equal(baseResult.output,firstId+' · standard seat queue');
    assert.equal(baseResult.version,draft.version_id);
    assert.equal(repeat.deduped,true);
    assert.equal(afterRepeat.length,1);
    stage='corrected fresh request';
    const restart=performance.now();
    const corrected=await signed(slug,secret,payload(correctedId,'advanced'),correctedId);
    assert.equal(corrected.http,200);
    assert.equal(corrected.accepted,true);
    const result=await completion(operator,corrected.executionId);
    const ms=Math.round(performance.now()-restart);
    const history=await inventory(draft.workflow_id,operator);
    const reread=await completion(operator,first.executionId);
    note({correctedHttp:corrected,correctedResult:result,confirmedWorkflowRuns:history.length,
      originalUnchanged:JSON.stringify(reread)===JSON.stringify(baseResult),elapsedMs:[firstMs,ms],latencySamples:2});
    assert.equal(result.status,'succeeded');
    assert.equal(result.output,correctedId+' · manual review');
    assert.notEqual(corrected.executionId,first.executionId);
    assert.equal(history.length,2);
    assert.deepEqual(reread,baseResult);
    const workflowAudit=await records('/v1/audit-log?resource_id='+draft.workflow_id+'&limit=30',operator);
    const executionAudit=await Promise.all([first.executionId,corrected.executionId].map(id=>records('/v1/audit-log?resource_id='+id+'&limit=20',operator)));
    const actions=rows=>rows.items.map(row=>row.action);
    note({workflowAuditActions:actions(workflowAudit),executionAuditActions:executionAudit.map(actions)});
  });
  const egressAfter=await records('/v1/settings/egress.mode',operator);
  report.providerEgressSetting={before:egressBefore.value,after:egressAfter.value};
  assert.equal(egressAfter.value,egressBefore.value);
} catch(error) {
  report.infrastructureError=String(error.message).split('\n')[0];
  process.exitCode=1;
} finally {
  await browser?.close();
  report.denominator={planned:report.planned,passed:report.goals.filter(x=>x.status==='passed').length,
    blocked:report.goals.filter(x=>x.status==='blocked').length,inconclusive:report.goals.filter(x=>x.status==='inconclusive').length};
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
