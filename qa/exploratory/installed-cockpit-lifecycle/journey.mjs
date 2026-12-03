import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { member } from './accounts.mjs';

const env=process.env;
const output=env.QA_FIRST_OUTPUT;
const accountA=await member(env.QA_BASE,env.QA_FIRST_BOOTSTRAP,'Synthetic PWA A');
for(let i=0;i<90&&!existsSync(env.QA_PWA_COORDINATION+'/workspace-b.json');i++)await delay(1000);
const accountB=JSON.parse(readFileSync(env.QA_PWA_COORDINATION+'/workspace-b.json','utf8'));
const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
const profile=await browser.newContext({locale:'en-US',viewport:{width:1440,height:900}});
const report={release:JSON.parse(env.QA_RELEASE).tag,engine_sha256:env.QA_FIRST_ENGINE_SHA,
  chromium:browser.version(),oneBrowserContext:true,separateWorkspaceOrigins:true,goals:[]};
const policyPath='/etc/chromium/policies/managed/misc.json';
if(existsSync(policyPath)){
  report.managedPolicy={WebAppInstallByUserEnabled:JSON.parse(readFileSync(policyPath,'utf8')).WebAppInstallByUserEnabled};
}
let stage='sign in';
const signIn=async account=>{
  const page=await profile.newPage();
  await page.goto(account.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(account.key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip'), nav=page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.waitFor();
  return page;
};
const shot=(page,name)=>page.screenshot({path:output+'/'+name+'.png',mask:[page.locator('input[name=api_key]')]});
async function read(page,scope=''){
  return page.evaluate(async path=>{
    const response=await fetch(path,{cache:'no-store'});
    const json=await response.json().catch(()=>null);
    return {http:response.status,code:json?.code,tenant:json?.tenant?.id,name:json?.tenant?.display_name,user:json?.principal?.id};
  },scope?scope+'api/v1/cockpit/bootstrap':'/v1/cockpit/bootstrap');
}
function verify(receipt,account){
  assert.equal(receipt.http,200);
  assert.equal(receipt.tenant,account.tenant);
  assert.equal(receipt.user,account.user);
}
async function menu(page){await page.getByRole('button',{name:'Switch workspace',exact:true}).click();}
async function openApp(root,account,label){
  const app=await profile.newPage();
  // A normal tab is the retained regular Cockpit reference. The second tab uses the same cookies.
  await app.goto(root.url());
  await menu(app);
  await app.getByTestId('workspace-install').click();
  const dialog=app.getByTestId('installation-dialog');
  await dialog.getByRole('button',{name:'Install app',exact:true}).click();
  await app.waitForURL(/\/cockpit\/i\/[a-f0-9-]+\//);
  const scope=new URL(app.url()).pathname.match(/^\/cockpit\/i\/[^/]+\//)[0];
  await app.getByTestId('nav-settings').waitFor();
  await app.getByTestId('cockpit-wordmark-name').filter({hasText:account.tenantName}).waitFor();
  const identity=await read(app,scope);
  verify(identity,account);
  const scopedDialog=app.getByTestId('installation-dialog');
  await scopedDialog.getByRole('button',{name:'Install app',exact:true}).click();
  const unavailable=app.getByTestId('installation-unavailable-dialog');
  await unavailable.waitFor();
  await shot(app,label+'-installation-unavailable');
  await app.keyboard.press('Escape');
  const browserState=await app.evaluate(async scope=>{
    const registration=await navigator.serviceWorker.getRegistration(scope);
    return {standalone:matchMedia('(display-mode: standalone)').matches,
      workerScope:registration?new URL(registration.scope).pathname:null};
  },scope);
  report[label]={scope,identity,browserState,installationUnavailable:true};
  return {app,scope};
}
try{
  const rootA=await signIn(accountA), rootB=await signIn(accountB);
  verify(await read(rootA),accountA);
  verify(await read(rootB),accountB);
  stage='create both scoped apps through workspace install UI';
  const a=await openApp(rootA,accountA,'a');
  const b=await openApp(rootB,accountB,'b');
  const original=new URL(a.scope,accountA.origin).href;
  stage='sign out A while retaining same-origin regular Cockpit and B control';
  await a.app.getByTestId('account-menu-trigger').click();
  const [loggedOut]=await Promise.all([
    a.app.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/logout')),
    a.app.getByTestId('account-sign-out').click(),
  ]);
  const signedOutTab=await profile.newPage();
  await signedOutTab.goto(original);
  const inactive=await read(signedOutTab,a.scope);
  await rootA.reload();
  await b.app.reload();
  await rootA.getByTestId('nav-settings').waitFor();
  await b.app.getByTestId('nav-settings').waitFor();
  const retained={a:await read(rootA),b:await read(b.app,b.scope)};
  report.goals.push({id:'sign-out-retains-regular-cockpit',logoutHttp:loggedOut.status(),inactive,retained});
  assert.equal(inactive.http,401);
  verify(retained.a,accountA);
  verify(retained.b,accountB);
  await shot(signedOutTab,'signed-out-a');
  await shot(rootA,'regular-a-retained');
  await shot(b.app,'scoped-b-retained');

  stage='regular workspace menu revokes old installation';
  await menu(rootA);
  await rootA.getByTestId('workspace-revoke-installation').click();
  const confirmation=rootA.getByTestId('workspace-revoke-installation-dialog');
  await confirmation.waitFor();
  await shot(rootA,'revoke-confirmation');
  const [revoked]=await Promise.all([
    rootA.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().includes('/v1/cockpit/installations/')),
    confirmation.getByRole('button',{name:/revoke installation/i}).click(),
  ]);
  assert.equal(revoked.status(),204);
  await confirmation.waitFor({state:'hidden'});
  const oldTab=await profile.newPage();
  await oldTab.goto(original);
  const retired=await read(oldTab,a.scope);
  report.revocation={http:revoked.status(),retired};
  assert.equal(retired.http,401);
  assert.equal(retired.code,'installation_session_required');
  await shot(oldTab,'retired-bookmark');
  stage='reinstall through workspace menu and reopen new scope';
  const fresh=await openApp(rootA,accountA,'reinstalled');
  assert.notEqual(fresh.scope,a.scope);
  await oldTab.reload();
  const stillRetired=await read(oldTab,a.scope);
  assert.deepEqual(stillRetired,retired);
  await fresh.app.goto(new URL(fresh.scope,accountA.origin).href);
  await fresh.app.getByTestId('nav-settings').waitFor();
  const reopened=await read(fresh.app,fresh.scope);
  verify(reopened,accountA);
  report.goals.push({id:'replace-installation-with-new-bookmark',revokeHttp:revoked.status(),retired,stillRetired,reopened});
  await shot(fresh.app,'reopened-new-scope');
  report.status='scoped-pass-native-blocked';
}catch(error){
  report.status='incomplete';
  report.diagnostic={stage,summary:[accountA.key,accountB.key].reduce((message,key)=>message.replaceAll(key,'[redacted]'),String(error.message)).split('\n')[0],
    location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  const pages=profile.pages();
  if(pages.length)await shot(pages.at(-1),'incomplete').catch(()=>{});
  process.exitCode=1;
}finally{
  await browser.close();
  writeFileSync(output+'/observations.json',JSON.stringify(report,null,2)+'\n');
}
