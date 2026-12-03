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
const raw=readFileSync(env.QA_INVOICE_SOLUTIONS);
const template=JSON.parse(raw).find(item=>item.slug==='invoice-attachments-to-drive');
const output=env.QA_FIRST_OUTPUT;
const report={release:env.QA_RELEASE_TAG,catalog_sha256:createHash('sha256').update(raw).digest('hex'),cases:[],http:[],ledger:[]};
const token=randomUUID();

const slug=template.slug;
const input=template.sample_input;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const gmailKey=randomUUID(),driveKey=randomUUID();
function invoicePdf() {
  const content='BT /F1 12 Tf 72 720 Td (Synthetic invoice 1042) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+Buffer.byteLength(content)+' >>\nstream\n'+content+'\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let body='%PDF-1.4\n';
  const offsets=[];
  for(const [index, object] of objects.entries()){
    offsets.push(Buffer.byteLength(body));
    body+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  const xref=Buffer.byteLength(body);
  body+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
  body+='trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(body);
}
const pdf=invoicePdf();
const invoice={id:'qamsg_invoice_1042',threadId:'qathread_invoice',internalDate:String(Date.parse('2026-11-23T09:15:00Z')),
  payload:{headers:[{name:'From',value:'Accounts <billing@supplier.example.test>'},{name:'Subject',value:'Invoice 1042'}],
    mimeType:'multipart/mixed',parts:[{mimeType:'multipart/mixed',parts:[{filename:'invoice-1042.pdf',mimeType:'application/pdf',body:{attachmentId:'qaatt_invoice_1042',size:pdf.length}}]},
      {filename:'notes.txt',mimeType:'text/plain',body:{attachmentId:'qaatt_notes',size:5}}]}};
const unrelated={id:'qamsg_marketing',threadId:'qathread_marketing',payload:{headers:[{name:'Subject',value:'Marketing offer'}],
  parts:[{filename:'offer.pdf',body:{attachmentId:'qaatt_offer'}}]}};
const folder={id:'qa-folder-invoices',name:input.folder_name,mimeType:'application/vnd.google-apps.folder',trashed:false};
const expectedName='2026-11-23_supplier.example.test_invoice-1042.pdf';
let createdFolder=false;
const files=[];
const servers=[];
let admin,member,browser,reviewer;
const save=()=>writeFileSync(join(output,'observations.json'),JSON.stringify(report,null,2)+'\n');
const send=(res,status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
async function listen(handler){
  const server=createServer((req,res)=>handler(req,res).catch(()=>send(res,500,{error:'fixture error'})));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  servers.push(server);
  return 'http://127.0.0.1:'+server.address().port;
}
const gmail=await listen(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const authorized=req.headers.authorization==='Bearer '+gmailKey;
  const entry={provider:'gmail',method:req.method,path:url.pathname,query:Object.fromEntries(url.searchParams),authorized};
  report.ledger.push(entry);
  const path='/gmail/v1/users/me/messages';
  let data;
  if(req.method==='GET'&&url.pathname===path&&url.searchParams.get('q')===input.query&&url.searchParams.get('maxResults')==='50')
    data={messages:[{id:invoice.id,threadId:invoice.threadId}],resultSizeEstimate:1};
  else if(req.method==='GET'&&url.pathname===path+'/'+invoice.id&&url.searchParams.get('format')==='full')data=invoice;
  else if(req.method==='GET'&&url.pathname===path+'/'+invoice.id+'/attachments/qaatt_invoice_1042')
    data={size:pdf.length,data:pdf.toString('base64url')};
  else if(req.method==='GET'&&url.pathname===path+'/'+unrelated.id)data=unrelated;
  entry.status=!authorized?401:data?200:400;
  return send(res,entry.status,entry.status===200?data:{error:'fixture request refused'});
});
const drive=await listen(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const authorized=req.headers.authorization==='Bearer '+driveKey;
  const entry={provider:'drive',method:req.method,path:url.pathname,query:Object.fromEntries(url.searchParams),authorized};
  report.ledger.push(entry);
  if(!authorized){entry.status=401;return send(res,401,{error:'fixture credential required'});}
  let raw='';
  for await(const chunk of req)raw+=chunk;
  if(req.method==='GET'&&url.pathname==='/drive/v3/files'&&url.searchParams.get('q')===
     "mimeType='application/vnd.google-apps.folder' and name='"+input.folder_name+"' and trashed=false"&&
     url.searchParams.get('fields')==='files(id,name)'&&url.searchParams.get('spaces')==='drive'){
    entry.status=200;return send(res,200,{files:createdFolder?[{id:folder.id,name:folder.name}]:[]});
  }
  if(req.method==='POST'&&url.pathname==='/drive/v3/files'&&url.searchParams.get('fields')==='id,name'){
    const body=JSON.parse(raw);
    if(body.name===folder.name&&body.mimeType===folder.mimeType){
      createdFolder=true;entry.status=200;entry.metadata=body;return send(res,200,{id:folder.id,name:folder.name});
    }
  }
  if(req.method==='POST'&&url.pathname==='/upload/drive/v3/files'&&url.searchParams.get('uploadType')==='multipart'&&
    url.searchParams.get('fields')==='id,name'&&req.headers['content-type']==='multipart/related; boundary=subkit-upload'){
    const items=raw.split('--subkit-upload');
    const meta=JSON.parse(items[1]?.split('\r\n\r\n')[1]?.trim()??'null');
    const media=items[2]?.split('\r\n\r\n')[1]?.trim();
    if(meta&&media&&items[2].includes('Content-Transfer-Encoding: base64')&&createdFolder){
      const bytes=Buffer.from(media,'base64');
      const file={id:'qa-file-'+(files.length+1),name:meta.name,parents:meta.parents,mimeType:'application/pdf',bytes};
      files.push(file);entry.status=200;entry.metadata=meta;entry.sha256=hash(bytes);
      return send(res,200,{id:file.id,name:file.name});
    }
  }
  const file=files.find(row=>url.pathname==='/drive/v3/files/'+row.id);
  if(req.method==='GET'&&file){
    entry.status=200;
    if(url.searchParams.get('alt')==='media')return res.writeHead(200,{'content-type':'application/pdf'}).end(file.bytes);
    const {bytes,...meta}=file;return send(res,200,{...meta,size:String(bytes.length)});
  }
  entry.status=400;return send(res,400,{error:'fixture request shape'});
});
report.source={message:invoice.id,attachment:'qaatt_invoice_1042',ignored_message:unrelated.id,ignored_attachment:'qaatt_notes',sha256:hash(pdf),bytes:pdf.length};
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

async function browserPost(path,body){
  const result=await reviewer.evaluate(async({path,body})=>{
    const {csrf_token}=await(await fetch('/v1/cockpit/bootstrap')).json();
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':csrf_token},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  },{path,body});
  report.http.push({surface:'cockpit-session',method:'POST',path,status:result.status,code:result.data?.code??null});
  return result;
}
async function proof(workflow){
  await reviewer.goto(base.origin+'/cockpit/workflows/'+workflow);
  await reviewer.getByTestId('workflow-automation').waitFor();
  await shot(reviewer,'installed-solution');
}
const redact=error=>[gmailKey,driveKey,admin,member].filter(Boolean).reduce((s,k)=>s.replaceAll(k,'[redacted]'),String(error.message))
  .split('\n')[0].replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,300);
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',key:null,body:{token:env.QA_FIRST_BOOTSTRAP,
    admin_email:'invoice-operator@example.test',tenant_name:'Synthetic Invoice Workspace',llm_provider:'mock',llm_api_key:'mock'}});
  admin=member=boot.api_key;
  const person=await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,
    name:'Disposable invoice reviewer',expires_at:new Date(Date.now()+3600000).toISOString()}});
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  for(let i=0;i<20;i++){
    if((await api('/v1/settings/egress.mode')).value==='permissive')break;
    await sleep(450);
  }
  const bindings={};
  for(const [templateSlug,baseUrl,credential] of [['google-gmail',gmail+'/gmail/v1',gmailKey],['google-drive',drive,driveKey]]){
    const saved=await api('/v1/connectors',{method:'POST',status:201,body:{slug:templateSlug,name:'Owned '+templateSlug,base_url:baseUrl,
      driver:'http',environment:'dev',auth_type:'bearer',template_slug:templateSlug,template_source:'builtin'}});
    await api('/v1/connectors/'+saved.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token:credential}});
    const found=await api('/v1/connectors/'+saved.id);
    assert.equal(found.base_url.replace(/\/$/,''),baseUrl);
    bindings[templateSlug]=saved.id;
  }
  report.binding_templates=Object.keys(bindings);
  const published=(await api('/v1/recipe-packs/solutions')).recipes.find(r=>r.recipe_slug===slug);
  assert.ok(published);
  const clean=entry=>structuredClone(entry).steps.map(step=>{
    if(step.kind!=='request')return step;
    const original=template.required_connectors.find(row=>row.placeholder===step.connector_id);
    if(original)step.connector_id=bindings[original.template];
    return step;
  });
  const steps=clean(published.workflow);
  assert.deepEqual(steps,clean(template.workflow));
  assert.deepEqual(published.workflow.trigger,template.workflow.trigger);
  report.catalog_parity={steps:true,trigger:published.workflow.trigger};
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  reviewer=await signIn(person.plaintext_key);
  const stock=await browserPost('/v1/workflows',{...published.workflow,steps,recipe:{vertical:'solutions',slug}});
  assert.equal(stock.status,201,'published solution install '+stock.data.code);
  const path='/v1/workflows/'+stock.data.id, version=stock.data.current_version_id;
  report.stock={workflow:stock.data.id,version,install_http:stock.status,declared_trigger:stock.data.trigger};
  await proof(stock.data.id);
  const preview=await api(path+'/versions/'+version+'/authority-preview?environment=dev');
  report.stock.review={enabled:preview.eligible_for_repeated_runs,issues:preview.manifest.issues,request_refusals:preview.request_refusals};
  assert.equal(preview.eligible_for_repeated_runs,false,'Expected released authority to refuse unsafe outbound route');
  const before=report.ledger.length;
  const denied=await browserPost(path+'/execution-authorities',{workflow_version_id:version,expected_manifest_digest:preview.digest,
    execution_environment:'dev',valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:1});
  report.stock.authority={status:denied.status,code:denied.data.code??null,receiver_delta:report.ledger.length-before};
  assert.equal(denied.status,409);
  assert.equal(denied.data.code,'authority_effect_unbound');
  assert.equal(report.ledger.length,before);
  await reviewer.goto(base.origin+'/cockpit/workflows/'+stock.data.id+'#workflow-automation');
  await reviewer.getByTestId('workflow-automation').waitFor();
  const affordance=reviewer.getByTestId('workflow-automation').getByRole('button',{name:/approve|review/i}).first();
  if(await affordance.isVisible()){
    await affordance.click();
    await reviewer.getByTestId('authority-grant-dialog').waitFor({timeout:5000}).catch(()=>{});
  }
  await shot(reviewer,'stock-review-refusal');
  save();

  const local=steps.map(step=>{
    if(step.kind!=='request')return step;
    const value=structuredClone(step);
    if(step.id==='upload_file'){
      delete value.url;
      value.path='/upload/drive/v3/files';
      value.query={uploadType:'multipart',fields:'id,name'};
    }else if(value.connector_id===bindings['google-drive']){
      value.path='/drive/v3'+value.path;
    }
    if(step.id==='list_messages')value.query.q=input.query;
    if(step.id==='find_folder')value.query.q="mimeType='application/vnd.google-apps.folder' and name='"+input.folder_name+"' and trashed=false";
    value.boundary={variables:Object.fromEntries([...String(value.path).matchAll(/\$\{(item\.[^}]+)\}/g)].map(([,name])=>[name,{class:'identifier'}])),
      max_body_bytes:value.method==='POST'?16384:0,max_calls:4};
    return value;
  });
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{
    name:'Invoice filing local contract control',slug:'qa-invoice-local-control',input_schema:template.workflow.input_schema,steps:local}}});
  const localPath='/v1/workflows/'+draft.workflow_id;
  const localPreview=await api(localPath+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  report.control={review:{eligible:localPreview.eligible_for_repeated_runs,issues:localPreview.manifest.issues,refusals:localPreview.request_refusals},attempts:[]};
  const grant=await browserPost(localPath+'/execution-authorities',{workflow_version_id:draft.version_id,
    expected_manifest_digest:localPreview.digest,execution_environment:'dev',valid_from:localPreview.suggested_bounds.valid_from,
    valid_until:localPreview.suggested_bounds.valid_until,max_runs:2,activation:{expected_current_version_id:null}});
  report.control.grant={status:grant.status,code:grant.data.code??null};
  if(grant.status!==201){save();throw new Error('Configured fixture cannot obtain authority: '+grant.data.code);}
  for(let run=1;run<=2;run++){
    const offset=report.ledger.length;
    const runResult=await browserPost('/v1/executions',{source:'saved',workflow_id:draft.workflow_id,input,
      execution_authority_id:grant.data.id,idempotency_key:'qa-invoice-control-'+run});
    assert.ok(runResult.data.execution_id,'Approved configured fixture invocation');
    const runId=runResult.data.execution_id;
    let execution;
    for(let i=0;i<60;i++){
      execution=await api('/v1/executions/'+runId);
      if(['succeeded','failed','aborted'].includes(execution.status))break;
      await sleep(250);
    }
    const stepRows=(await api('/v1/executions/'+runId+'/steps')).items.map(({step_key,status,output_preview,error})=>({step_key,status,
      output_preview:step_key==='build_uploads'||step_key==='download_attachment'?undefined:output_preview,error_code:error?.code??null}));
    const attempt={run,status:execution.status,outcome:execution.outcome,steps:stepRows,receiver:report.ledger.slice(offset),reopened:[]};
    report.control.attempts.push(attempt);
    for(const file of files){
      const meta=await fetch(drive+'/drive/v3/files/'+file.id,{headers:{authorization:'Bearer '+driveKey}});
      const media=await fetch(drive+'/drive/v3/files/'+file.id+'?alt=media',{headers:{authorization:'Bearer '+driveKey}});
      assert.equal(meta.status,200);assert.equal(media.status,200);
      attempt.reopened.push({...(await meta.json()),sha256:hash(Buffer.from(await media.arrayBuffer()))});
    }
    await reviewer.goto(base.origin+'/cockpit/runs/'+runId);
    await reviewer.getByTestId('run-detail-steps').waitFor();
    await shot(reviewer,'control-run-'+run);
    save();
    if(execution.status!=='succeeded')break;
    assert.equal(attempt.reopened.at(-1)?.sha256,report.source.sha256);
    assert.equal(attempt.reopened.at(-1)?.name,expectedName);
    assert.deepEqual(attempt.reopened.at(-1)?.parents,[folder.id]);
    assert.equal(attempt.reopened.at(-1)?.mimeType,'application/pdf');
    assert.equal(Number(attempt.reopened.at(-1)?.size),report.source.bytes);
    assert.ok(attempt.receiver.some(entry=>entry.provider==='gmail'&&entry.path.endsWith('/'+invoice.id+'/attachments/qaatt_invoice_1042')&&entry.status===200));
    assert.ok(!attempt.receiver.some(entry=>entry.path.includes(unrelated.id)||entry.path.includes('qaatt_notes')));
    assert.equal(attempt.receiver.filter(entry=>entry.provider==='drive'&&entry.method==='POST'&&entry.path==='/drive/v3/files').length,run===1?1:0);
  }
}catch(error){report.diagnostic=redact(error);process.exitCode=1;}
finally{
  report.finished=new Date().toISOString();
  save();
  await browser?.close();
  for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
