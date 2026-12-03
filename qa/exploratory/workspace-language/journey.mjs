import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const base=process.env.QA_BASE, token=process.env.SUBKIT_BOOTSTRAP_KEY, runtime=process.env.QA_RUNTIME;
assert.equal(new URL(base).hostname,'127.0.0.1');
const evidence=runtime+'/evidence';
const resolved=JSON.parse(readFileSync(evidence+'/release.json','utf8'));
if (!resolved.tag || !resolved.engine_config_digest) throw new Error('resolved release identity is incomplete');
const report={release:resolved.tag,engine_config_digest:resolved.engine_config_digest,cases:[]};
async function api(path,{key,method='GET',body,status=200}={}) {
 const r=await fetch(base+path,{method,headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},body:body&&JSON.stringify(body)});
 const json=await r.json(); assert.equal(r.status,status,method+' '+path); return json;
}
async function cockpit(key) {
 const context=await browser.newContext({locale:'en-US',timezoneId:'UTC'});
 const page=await context.newPage(); await page.goto(base);
 await page.getByTestId('auth-provider-api-key').click(); const input=page.locator('input[name=api_key]');
 await input.fill(key); const form=input.locator('xpath=ancestor::form');
 const [login]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),form.locator('button[type=submit]').click()]);
 assert.equal(login.status(),302,'Cockpit login response');
 await input.waitFor({state:'hidden'});
 await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
 assert.equal(await page.evaluate(async()=>(await fetch('/v1/cockpit/bootstrap')).status),200,'Authenticated Cockpit bootstrap');
 const skip=page.getByTestId('setup-skip');
 if(await skip.waitFor({timeout:4500}).then(()=>true,()=>false)){
   await skip.click();
   await skip.waitFor({state:'hidden'});
 }
 return page;
}
let browser;
try {
 mkdirSync(evidence,{recursive:true});
 const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token,admin_email:'language-admin@example.test',tenant_name:'Synthetic language workspace',llm_provider:'mock',llm_api_key:'mock'}});
 const admin=boot.api_key;
 const person=await api('/v1/identity/users',{key:admin,method:'POST',status:201,body:{email:'language-member@example.test',display_name:'Language member',role:'member',invite:{}}});
 const redeemed=await api('/v1/identity/invites/redeem',{method:'POST',body:{token:person.invite.plaintext_token}});
 const issueBrowserKey=async(user,name)=>(await api('/v1/identity/api-keys',{key:admin,method:'POST',status:201,
   body:{owner_kind:'user',owner_id:user,name,expires_at:new Date(Date.now()+45*60_000).toISOString()}})).plaintext_key;
 const adminBrowserKey=await issueBrowserKey(boot.user_id,'Synthetic workspace administrator');
 const memberBrowserKey=await issueBrowserKey(redeemed.user_id,'Synthetic workspace member');
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium'});
 const row={id:'workspace-admin-saves-generated-text-language-without-changing-member-ui-language',expected:'Workspace administrator saves German as the language for generated workspace text; a fresh member sees the persisted workspace default while their English Cockpit UI remains English.',status:'inconclusive'};
 report.cases.push(row);
 try {
   row.stage='admin-login';
   const page=await cockpit(adminBrowserKey);
   row.stage='admin-settings';
   await page.goto(base+'/cockpit/settings?area=workspace');
   const selector=page.getByTestId('settings-workspace-language');
   row.adminBefore=await selector.innerText();
   await selector.click();
   await page.getByTestId('settings-workspace-language-de').click();
   const saved=await Promise.all([page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname==='/v1/identity/workspace'),page.getByTestId('settings-save').click()]);
   row.adminPatch={status:saved[0].status(),language:saved[0].request().postDataJSON().language};
   assert.deepEqual(row.adminPatch,{status:200,language:'de'});
   row.saved=(await saved[0].json()).language;
   assert.equal(row.saved,'de');
   row.adminAfter=await selector.innerText();
   assert.equal(row.adminAfter,'Deutsch');
   await page.screenshot({path:evidence+'/admin-workspace-language-saved.png',animations:'disabled'});
   row.stage='member-readback';
   const member=await cockpit(memberBrowserKey);
   await member.goto(base+'/cockpit/settings?area=profile');
   const englishLabel=member.getByText('Which language would you like to use SubKit in?',{exact:true});
   await englishLabel.waitFor({state:'visible'});
   row.memberVisibleLanguageLabel=await englishLabel.innerText();
   row.member=await member.evaluate(async()=>{const r=await fetch('/v1/cockpit/bootstrap');const j=await r.json();return {status:r.status,tenantLanguage:j.tenant.language,documentLanguage:document.documentElement.lang};});
   await member.screenshot({path:evidence+'/member-language-readback.png',animations:'disabled'});
   assert.equal(row.member.status,200);
   assert.equal(row.member.tenantLanguage,'de');
   assert.match(row.member.documentLanguage,/^en(?:-|$)/i);
   assert.equal(row.memberVisibleLanguageLabel,'Which language would you like to use SubKit in?');
   row.status='passed'; await member.context().close();
 } catch(error) {row.error=String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,300); process.exitCode=1;}
 writeFileSync(evidence+'/workspace-language.json',JSON.stringify(report,null,2)+'\n');
} finally {await browser?.close();}
