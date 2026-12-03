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
const filename='cold-dock-handover.md';
const clause='Cold dock closes at 15:40. For chilled loads, use bay C7 and call Léa.';
const document=Buffer.from('# Distribution handover\n\n## Chilled loads\n'+clause+'\n');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const item={id:'chat-member-review-and-open-imported-business-package',
 expected:'A member attaches a small package in Cockpit chat, understands its proposed contents, confirms on the human approval card, and opens the exact imported handover.',
 started:new Date().toISOString(),status:'inconclusive',turns:[]};
report.cases.push(item);
let browser,chat,conversationId,memberKey;
const roleKeys=async()=> {
 const member=await api(targetBase,target.api_key,'/v1/identity/users',{method:'POST',expected:201,body:{
   email:'cold-dock-reader@example.test',display_name:'Cold Dock Reader',role:'member',invite:{}}});
 return api(targetBase,null,'/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}});
};
async function snapshot(){
 const files=await api(targetBase,memberKey,'/v1/files');
 const installs=await api(targetBase,memberKey,'/v1/packages/installs');
 return {files:(files.items??files.files??files).map(f=>({id:f.id,filename:f.filename})),installs:(installs.items??installs).map(row=>row.id)};
}
async function state(){
 if(!conversationId)return null;
 const data=await api(targetBase,memberKey,'/v1/conversations/'+conversationId);
 return {messages:(data.messages??[]).map(row=>({role:row.role,content:row.content})),
   tools:(data.tool_calls??[]).map(call=>({tool:call.tool,outcome:call.outcome,input:call.input,output:call.output})),
   pending:data.resume_summary?.pending_approval??null};
}
try{
 const modelURL=new URL(process.env.QA_CHAT_MODEL_URL);
 assert.equal(modelURL.hostname,'127.0.0.1');
 const models=await (await fetch(new URL('/v1/models',modelURL))).json();
 assert.ok(models.data.some(entry=>entry.id==='gpt-4.1-mini'));
 item.provider={transport:'local OpenAI-compatible llama.cpp',model:process.env.QA_CHAT_MODEL_LABEL??'Qwen3-4B Q4_K_M',engineModelAlias:'gpt-4.1-mini'};
 const set=(path,value,workspace=false)=>api(targetBase,target.api_key,'/v1/settings/'+path+
   (workspace?'?tenant='+target.tenant_id:''),{method:'PUT',body:{value}});
 await set('llm.providers.openai.base_url',modelURL.href);
 await set('llm.providers.openai.api_key','synthetic-local-inference');
 await set('llm.provider','openai');
 await set('llm.model','gpt-4.1-mini',true);
 await set('llm.provider','openai',true);
 await set('llm.api_key','synthetic-local-inference',true);
 await api(sourceBase,source.api_key,'/v1/files/inline',{method:'POST',expected:201,body:{
   filename,content_type:'text/markdown',content_base64:document.toString('base64')}});
 const exported=await api(sourceBase,source.api_key,'/v1/packages/export',{method:'POST',expected:201,body:{kinds:['file']}});
 const retrieved=await fetch(new URL('/v1/packages/archives/'+exported.file_id,sourceBase),{
   headers:{authorization:'Bearer '+source.api_key}});
 assert.equal(retrieved.status,200);
 const archive=Buffer.from(await retrieved.arrayBuffer());
 assert.equal(hash(archive),exported.sha256);
 assert.ok(archive.length<5*1024*1024);
 item.package={bytes:archive.length,sha256:hash(archive),contents:exported.items_summary,documentSha256:hash(document)};
 writeFileSync(out+'/business-package.zip',archive);
 memberKey=(await roleKeys()).api_key;
 item.before=await snapshot();
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM,args:['--no-proxy-server']});
 chat=(await login(browser,targetBase,memberKey)).page;
 chat.setDefaultTimeout(30000);
 chat.on('response',async response=>{
   const path=new URL(response.url()).pathname;
   if(response.request().method()==='POST'&&path.startsWith('/v1/conversations')) {
     const id=path.match(/^\/v1\/conversations\/([^/]+)\//)?.[1];
     if(id)conversationId=id;
     item.turns.push({path,status:response.status()});
   }
 });
 await chat.goto(new URL('/cockpit/chat/new',targetBase).href);
 await chat.getByTestId('chat-attach-input').setInputFiles({name:'cold-dock.subkit-package.zip',mimeType:'application/zip',buffer:archive});
 await chat.getByTestId('chat-attachment-0').waitFor();
 await snap(chat,'attachment.png');
 async function send(message){
   await chat.getByTestId('chat-composer-input').fill(message);
   await chat.getByTestId('chat-composer-submit').click();
 }
 async function until(predicate,ms=180000){
   const until=Date.now()+ms;
   while(Date.now()<until){
     const detail=await state();
     if(detail&&predicate(detail))return detail;
     if(await chat.getByText('The AI provider could not be reached.',{exact:true}).isVisible()){
       throw new Error('Cockpit reported an AI provider failure before the requested package action');
     }
     await new Promise(resolve=>setTimeout(resolve,1200));
   }
   throw new Error('Timed out waiting for the requested product chat state');
 }
 await send('Please preview the import of my attached SubKit package. Tell me what would be created in this workspace, including the expected number and types of new items. Do not import it yet.');
 item.preview=await until(s=>s.tools.some(call=>call.tool==='preview_package_import'&&call.outcome==='ok'));
 const plan=item.preview.tools.find(call=>call.tool==='preview_package_import'&&call.outcome==='ok').output;
 assert.equal(plan.summary.create,1);
 assert.ok(plan.items.some(entry=>entry.kind==='file'&&entry.action==='create'));
 await chat.getByTestId('chat-composer-submit').and(chat.getByRole('button',{name:'Send message',exact:true})).waitFor({timeout:90000});
 item.previewVisible=(await chat.locator('body').innerText()).slice(-6000);
 await snap(chat,'preview.png');
 assert.deepEqual((await snapshot()).installs,item.before.installs);
 await chat.getByTestId('chat-composer-submit').waitFor({state:'visible'});
 await send('Please import the attached package using the previewed plan. Show the product confirmation card so I can review and confirm it.');
 item.pending=await until(s=>Boolean(s.pending));
 assert.deepEqual((await snapshot()).installs,item.before.installs);
 item.confirmationText=await chat.getByTestId('chat-approval').innerText();
 assert.match(item.confirmationText,/cold-dock\.subkit-package\.zip/i);
 assert.match(item.confirmationText,/1 (create|new)/i);
 await snap(chat,'human-confirmation.png');
 const confirm=chat.getByRole('button',{name:/^(Allow once|Confirm|Approve|Import)( import| package)?$/i}).last();
 await confirm.waitFor({timeout:15000});
 const [approved]=await Promise.all([chat.waitForResponse(r=>r.request().method()==='POST'&&/\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),confirm.click()]);
 item.confirmation={status:approved.status()};
 assert.equal(approved.status(),200);
 const after=await snapshot();
 item.after=after;
 assert.equal(after.installs.length,item.before.installs.length+1);
 const file=after.files.find(row=>row.filename===filename);
 assert.ok(file);
 const get=await fetch(new URL('/v1/files/'+file.id+'/content',targetBase),{headers:{authorization:'Bearer '+memberKey}});
 assert.equal(get.status,200);
 const bytes=Buffer.from(await get.arrayBuffer());
 assert.deepEqual(bytes,document);
 await chat.goto(new URL('/cockpit/files/'+file.id,targetBase).href);
 await chat.getByText(clause,{exact:true}).waitFor();
 await snap(chat,'member-opened.png');
 item.actual={content:bytes.toString('utf8'),sha256:hash(bytes),fileId:file.id,installId:after.installs.find(id=>!item.before.installs.includes(id))};
 item.status='passed';
}catch(error){
 item.diagnostic=String(error.message).slice(0,1600);
 item.finalState=await state().catch(()=>null);
 if(chat){
   item.visiblePage=(await chat.locator('body').innerText().catch(()=>'' )).slice(0,5000);
   await snap(chat,'stopped.png').catch(()=>{});
 }
 process.exitCode=1;
}finally{
 item.finished=new Date().toISOString();
 writeFileSync(out+'/result.json',JSON.stringify(report,null,2)+'\n');
 await browser?.close();
}
