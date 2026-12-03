import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??"playwright");
const out=process.env.QA_COCKPIT_PACKAGE_OUTPUT??process.env.QA_RUNTIME+"/evidence"; mkdirSync(out,{recursive:true});
const release=JSON.parse(process.env.QA_RELEASE??"{}");
assert.equal(release.tag,process.env.QA_RELEASE_TAG); assert.ok(release.product_commit);
writeFileSync(out+"/release-contract.json",JSON.stringify({tag:release.tag,product_commit:release.product_commit,release_id:release.release_id},null,2)+"\n");
const sourceBase=new URL(process.env.QA_SOURCE_BASE),targetBase=new URL(process.env.QA_TARGET_BASE);
assert.equal(sourceBase.hostname,"127.0.0.1");assert.equal(targetBase.hostname,"127.0.0.1");
const report={release:release.tag,product_commit:release.product_commit,cases:[]};
async function api(base,key,path,{method="GET",body,expected=200}={}){
 const r=await fetch(new URL(path,base),{method,headers:{"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const d=await r.json().catch(()=>null);assert.equal(r.status,expected,method+" "+path+" "+(d?.code??""));return d;
}
async function boot(base,token,label){return api(base,null,"/v1/bootstrap/complete",{method:"POST",body:{token,admin_email:"qa-package-"+label+"@example.test",tenant_name:"QA Package "+label,llm_provider:"mock",llm_api_key:"mock"}})}
const source=await boot(sourceBase,process.env.QA_SOURCE_BOOTSTRAP,"source"),target=await boot(targetBase,process.env.QA_TARGET_BOOTSTRAP,"target");
assert.notEqual(source.tenant_id,target.tenant_id);
async function userKey(base,boot) {
 const issued=await api(base,boot.api_key,"/v1/identity/api-keys",{method:"POST",expected:201,
  body:{owner_kind:"user",owner_id:boot.user_id,name:"QA package owner"}});
 return issued.plaintext_key;
}
async function login(browser,base,key){const context=await browser.newContext({locale:"en-US",timezoneId:"UTC",viewport:{width:1440,height:940}}),page=await context.newPage();page.setDefaultTimeout(12000);await page.goto(base.href);await page.getByTestId("auth-provider-api-key").click();const field=page.locator('input[name="api_key"]');await field.fill(key);await field.locator("xpath=ancestor::form").locator('button[type="submit"]').click();await page.waitForURL(/\/cockpit(?:[/?#]|$)/);const skip=page.getByTestId("setup-skip").filter({visible:true}).first();const nav=page.getByTestId("nav-settings").filter({visible:true}).first();await nav.or(skip).first().waitFor();if(await skip.isVisible())await skip.click();await nav.waitFor();return {context,page}}
async function settings(page,base){const href=new URL("/cockpit/settings?area=operations#packages",base).href;if(page.url()===href)await page.reload();else await page.goto(href);await page.getByTestId("settings-packages").waitFor()}
async function snap(page,file){await page.screenshot({path:out+"/"+file,animations:"disabled",mask:[page.locator('input[name="api_key"], [data-sensitive="true"]'),page.getByText(/@example\.test/).filter({visible:true})]})}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const original=Buffer.from('# Dock handover\n\n## Cutoff\nDock Nord closes at 16:00.\n');
const corrected=Buffer.from('# Dock handover\n\n## Cutoff\nDock Nord closes at 15:40. Refrigerated loads: contact Léa.\n');
const sibling=Buffer.from('# Dock West handover\n\nDock West remains open until 18:30.\n');
const filename='dock-nord-handover.md';
const siblingName='dock-west-handover.md';
const digest=bytes=>({bytes:bytes.length,sha256:hash(bytes),text:bytes.toString('utf8')});
const doc={id:'document-package-reopen-corrected-handover-in-another-installation',
 expected:'A document-only package contains the corrected current handover, and a member in an independent target installation can reopen the exact corrected section and bytes.',
 started:new Date().toISOString(),status:'inconclusive'};
report.cases.push(doc);
let browser,sourceSession,targetSession,readerSession;
const payload=(name,bytes)=>({filename:name,content_type:'text/markdown',content_base64:bytes.toString('base64')});
async function download(base,key,path){
 const response=await fetch(new URL(path,base),{headers:{authorization:'Bearer '+key}});
 assert.equal(response.status,200,path);
 return Buffer.from(await response.arrayBuffer());
}
try{
 const initial=await api(sourceBase,source.api_key,'/v1/files/inline',{method:'POST',expected:201,body:payload(filename,original)});
 const untouched=await api(sourceBase,source.api_key,'/v1/files/inline',{method:'POST',expected:201,body:payload(siblingName,sibling)});
 doc.sources={original:digest(original),corrected:digest(corrected),sibling:digest(sibling)};
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM,args:['--no-proxy-server']});
 sourceSession=await login(browser,sourceBase,await userKey(sourceBase,source));
 const page=sourceSession.page;
 await page.goto(new URL('/cockpit/files/'+initial.id,sourceBase).href);
 await page.getByRole('heading',{name:filename,exact:true}).waitFor();
 await page.getByRole('button',{name:'More actions',exact:true}).click();
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByTestId('kn-files-replace').click()]);
 await chooser.setFiles({name:filename,mimeType:'text/markdown',buffer:corrected});
 const [replacement]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/replace')),
   page.getByTestId('kn-files-replace-confirm').click()]);
 doc.replaceStatus=replacement.status();
 assert.equal(replacement.status(),200);
 const current=await download(sourceBase,source.api_key,'/v1/files/'+initial.id+'/content');
 assert.deepEqual(current,corrected);
 await settings(page,sourceBase);
 await page.getByTestId('settings-packages-export-open').click();
 for(const kind of ['workflow','connector_template','connector','skill','schedule','knowledge','file']){
   const box=page.getByTestId('settings-packages-kind-'+kind);
   if(await box.isChecked()!==(kind==='file'))await box.click();
 }
 const [exportResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/packages/export'),
   page.getByTestId('settings-packages-export-run').click()]);
 const exported=await exportResponse.json();
 doc.export={status:exportResponse.status(),request:exportResponse.request().postDataJSON(),response:exported};
 assert.equal(exportResponse.status(),201);
 assert.equal(exported.items_summary.file,2);
 assert.equal(Object.values(exported.items_summary).reduce((sum,value)=>sum+value,0),2);
 const archive=await download(sourceBase,source.api_key,'/v1/packages/archives/'+exported.file_id);
 assert.equal(hash(archive),exported.sha256);
 writeFileSync(out+'/document-package.zip',archive);
 await page.getByTestId('settings-packages-export-result').waitFor();
 await snap(page,'source-export.png');
 targetSession=await login(browser,targetBase,await userKey(targetBase,target));
 const receiving=targetSession.page;
 await settings(receiving,targetBase);
 await receiving.getByTestId('settings-packages-import-open').click();
 const [preview]=await Promise.all([receiving.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/packages/import/preview'),
   receiving.getByTestId('settings-packages-import-drop').locator('input[type=file]').setInputFiles({name:'document-package.zip',mimeType:'application/zip',buffer:archive})]);
 doc.preview={status:preview.status(),body:await preview.json()};
 assert.equal(preview.status(),200);
 assert.equal(doc.preview.body.plan.items.filter(item=>item.kind==='file'&&item.action==='create').length,2);
 await snap(receiving,'target-preview.png');
 const [apply]=await Promise.all([receiving.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/packages/import/apply'),
   receiving.getByTestId('settings-packages-preview-apply').click()]);
 doc.apply={status:apply.status(),body:await apply.json()};
 assert.ok(apply.ok());
 await receiving.getByTestId('settings-packages-result').waitFor();
 const member=await api(targetBase,target.api_key,'/v1/identity/users',{method:'POST',expected:201,body:{
   email:'handover-reader@example.test',display_name:'Handover reader',role:'member',invite:{}}});
 const reader=(await api(targetBase,null,'/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}})).api_key;
 const files=await api(targetBase,reader,'/v1/files');
 const items=files.items??files.files??files;
 const restored=items.find(item=>item.filename===filename);
 const targetSibling=items.find(item=>item.filename===siblingName);
 assert.ok(restored&&targetSibling,JSON.stringify(items.map(item=>({filename:item.filename,id:item.id}))));
 assert.notEqual(restored.id,initial.id);
 const actual=await download(targetBase,reader,'/v1/files/'+restored.id+'/content');
 doc.actual={document:digest(actual),sibling:digest(await download(targetBase,reader,'/v1/files/'+targetSibling.id+'/content')),
   sourceCurrent:digest(await download(sourceBase,source.api_key,'/v1/files/'+initial.id+'/content')),
   sourceSibling:digest(await download(sourceBase,source.api_key,'/v1/files/'+untouched.id+'/content')),
   sourceId:initial.id,targetId:restored.id};
 readerSession=await login(browser,targetBase,reader);
 await readerSession.page.goto(new URL('/cockpit/files/'+restored.id,targetBase).href);
 await readerSession.page.getByRole('heading',{name:filename,exact:true}).waitFor();
 const clause=readerSession.page.getByText('Dock Nord closes at 15:40. Refrigerated loads: contact Léa.',{exact:true});
 await clause.waitFor();
 doc.actual.visibleClause=await clause.innerText();
 assert.equal(await readerSession.page.getByText('Dock Nord closes at 16:00.',{exact:true}).count(),0);
 await snap(readerSession.page,'member-reopened.png');
 assert.deepEqual(actual,corrected);
 assert.equal(doc.actual.sibling.sha256,hash(sibling));
 assert.equal(doc.actual.sourceCurrent.sha256,hash(corrected));
 assert.equal(doc.actual.sourceSibling.sha256,hash(sibling));
 doc.status='passed';
}catch(error){
 doc.diagnostic=String(error.message).slice(0,2000);
 if(sourceSession)await snap(sourceSession.page,'source-stopped.png').catch(()=>{});
 if(targetSession)await snap(targetSession.page,'target-stopped.png').catch(()=>{});
 process.exitCode=1;
}finally{
 doc.finished=new Date().toISOString();
 writeFileSync(out+'/result.json',JSON.stringify(report,null,2)+'\n');
 await browser?.close();
}
