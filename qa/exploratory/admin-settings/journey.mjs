import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';

const env=process.env;
const base=env.QA_BASE;
const evidence=env.QA_RUNTIME+'/evidence';
const release=JSON.parse(readFileSync(evidence+'/release.json','utf8'));
const report={release:release.tag,product_commit:release.product_commit,cases:[]};
async function api(path,key,method='GET',body,expected=200) {
  const r=await fetch(base+path,{method,headers:{'content-type':'application/json',
    ...(key?{authorization:'Bearer '+key}:{})},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await r.json();
  assert.equal(r.status,expected,method+' '+path+' '+(data.code??''));
  return data;
}
const boot=await api('/v1/bootstrap/complete',null,'POST',{
  token:env.SUBKIT_BOOTSTRAP_KEY,admin_email:'qa-owner@example.test',tenant_name:'QA admin workspace',
  llm_provider:'mock',llm_api_key:'mock',
});
const admin=(await api('/v1/identity/api-keys',boot.api_key,'POST',{
  owner_kind:'user',owner_id:boot.user_id,name:'Synthetic Cockpit owner',
},201)).plaintext_key;
const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE??'playwright');
const browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
page.setDefaultTimeout(9000);
await page.context().route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
async function go(area) {
  await page.goto(base+'/cockpit/settings?area='+area);
  await page.getByTestId('nav-settings').first().waitFor();
}
const setting=path=>api('/v1/settings/'+path,admin);
async function until(read,accept) {
  for (let i=0;i<30;i++) {
    const value=await read();
    if(accept(value)) return value;
    await pause(300);
  }
  throw new Error('Independent settings state did not settle');
}
async function snap(id) {
  await page.screenshot({path:evidence+'/'+id+'.png',animations:'disabled',
    mask:[page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true})]});
}
async function test(id,expected,fn) {
  const row={id,expected,status:'inconclusive'};
  report.cases.push(row);
  try {row.actual=await fn(row);row.status='passed';}
  catch(error) {
    row.diagnostic=String(error.message).replaceAll(admin,'[redacted]').slice(0,900);
    await snap(id+'-stopped').catch(()=>{});
  }
  writeFileSync(evidence+'/observations.json',JSON.stringify(report,null,2)+'\n');
}
async function save() {
  await page.getByTestId('settings-save').click();
  const restart=page.getByTestId('settings-restart-dialog');
  await Promise.race([restart.waitFor(),page.getByTestId('settings-save').waitFor({state:'hidden'})]);
  if(await restart.isVisible()) await restart.getByRole('button',{name:'Save',exact:true}).click();
}
try {
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const keyInput=page.locator('input[name=api_key]');
  await keyInput.fill(admin);
  await keyInput.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true}).first();
  await skip.or(page.getByTestId('nav-settings').first()).first().waitFor();
  if(await skip.isVisible()) await skip.click();

  await test('owner-registers-sign-in-provider','The owner can add a provider, retain the API-key option, and reopen the saved provider settings.',async row=>{
    await go('access');
    const before=(await setting('auth.providers')).value;
    await page.getByTestId('settings-auth-provider-add').click();
    const field=name=>page.getByTestId('settings-auth-provider-'+before.length+'-'+name);
    await field('id').fill('qa-corp');
    await field('label').fill('QA Corporate Sign-in');
    await field('issuer-url').fill('https://identity.example.test');
    await field('client-id').fill('qa-client');
    await field('tenant-slug').fill('qa-admin-workspace');
    await save();
    const effective=await until(()=>setting('auth.providers'),v=>v.value.some(x=>x.id==='qa-corp'));
    assert.deepEqual(effective.value.filter(x=>x.id!=='qa-corp'),before);
    await page.reload();
    await field('label').waitFor();
    assert.equal(await field('label').inputValue(),'QA Corporate Sign-in');
    await snap(row.id);
    return {provider:effective.value.find(x=>x.id==='qa-corp').protocol,
      prior_providers:before.length,current_providers:effective.value.length,visible_label:'QA Corporate Sign-in'};
  });

  async function numeric(id, area, path, delta, expected) {
    await test(id,expected,async row=>{
      if (area==='notifications') {
        await page.goto(base+'/cockpit/settings?section=notifications&leaf='+encodeURIComponent(path));
      } else {
        await go(area);
      }
      const before=(await setting(path)).value;
      assert.equal(typeof before,'number');
      const input=page.locator('[data-setting-path="'+path+'"] input').filter({visible:true});
      const beforeDisplay=Number(await input.inputValue());
      const scale=before/beforeDisplay;
      assert.ok([1,1000].includes(scale));
      await input.fill(String((before+delta)/scale));
      await save();
      const effective=await until(()=>setting(path),v=>v.value===before+delta);
      await page.reload();
      assert.equal(Number(await input.inputValue())*scale,effective.value);
      await snap(row.id);
      return {before,after:effective.value,reopened:Number(await input.inputValue())*scale,
        requires_restart:effective.requiresRestart??null};
    });
  }
  await numeric('owner-keeps-notification-inbox-for-chosen-days','notifications',
    'notifications.inbox.retention_days',1,'The saved retention window reopens as the same chosen number of days and matches Engine readback.');
  await numeric('operator-saves-external-tool-timeout','connections',
    'connectors.mcp.remote_tool_call_timeout_ms',1000,'The new external tool timeout persists and reopens in the connector settings.');
} finally {
  await browser.close();
  writeFileSync(evidence+'/observations.json',JSON.stringify(report,null,2)+'\n');
}
if(report.cases.length!==3||report.cases.some(x=>x.status!=='passed')) process.exitCode=1;
