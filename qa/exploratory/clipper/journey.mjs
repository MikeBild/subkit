import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
const evidence = runtime + '/evidence';
const id = randomUUID().slice(0, 8);
const title = 'Clipper calibration ' + id;
const excerpt = 'Synthetic calibration ' + id + ': queue dwell time is fourteen minutes.';
const excluded = 'Excluded fixture paragraph ' + id;
const corrected = excerpt + ' Curator verified the unit.';
const outcome = {release:PIN.tag, fixture:{title,excerpt,excluded,corrected}, checks:[], browserFailures:[]};
let context, verifier, admin, stage = 'bootstrap';
const fixture = createServer((req,res) => {
  res.setHeader('content-type','text/html; charset=utf-8');
  res.end('<!doctype html><meta charset=utf-8><title>'+title+'</title><article><h1>'+title+'</h1><p id="excerpt">'+excerpt+'</p><p>'+excluded+'</p></article>');
});
await new Promise(resolve => fixture.listen(0,'127.0.0.1',resolve));
const source = 'http://127.0.0.1:' + fixture.address().port + '/article';
const mark = (name, facts) => outcome.checks.push({name,...facts});
const shot = (page, name) => page.screenshot({path:evidence+'/'+name+'.png',mask:[page.locator('input[type=password]')],timeout:8000});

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

async function capture(worker, origin, url) {
  const page = await context.newPage();
  await page.goto(url);
  const selected = await page.locator('#excerpt').evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString();
  });
  assert.equal(selected,excerpt);
  const tabId = await worker.evaluate(async url => (await chrome.tabs.query({})).find(tab=>tab.url===url)?.id,url);
  assert.ok(tabId,'Chrome exposed the controlled fixture tab');
  const popup = await context.newPage();
  await popup.goto(origin+'/popup.html?tab='+tabId);
  await popup.locator('#content-preview').getByText(excerpt,{exact:true}).waitFor({timeout:10000}).catch(async ()=>{
    const status=await popup.locator('#status').textContent();
    throw new Error('Clipper preview missing: '+status?.slice(0,200));
  });
  return popup;
}

try {
  const bootstrap = (await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'curator@subkit-qa.example',tenant_name:'Synthetic Clipper QA',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=bootstrap.api_key;
  const member=await createUser('member@subkit-qa.example','member');
  const clipKey=await issueKey(member.id,'Web Clipper scopes',['intake:read','intake:write']);
  const memberKey=await issueKey(member.id,'Member Cockpit');
  const curatorKey=await issueKey(bootstrap.user_id,'Curator Cockpit');
  const list=async key=>(await request('/v1/intake/items',{expected:200,key})).json.items;
  const search=async ()=>(await request('/v1/knowledge-sources/search?q='+encodeURIComponent(title),{expected:200})).json.hits;
  mark('before',{matchingInbox:(await list(memberKey)).filter(x=>x.title===title).length,knowledgeHits:(await search()).length});
  let submit;
  let cancelInExtension=false;
  try {
    stage='load release extension';
    const extension=runtime+'/extension';
    context=await chromium.launchPersistentContext(runtime+'/browser-profile',{
      executablePath:process.env.CHROMIUM_BIN || '/usr/bin/chromium',headless:process.env.QA_HEADED!=='1' || !process.env.XAUTHORITY,
      args:['--disable-extensions-except='+extension,'--load-extension='+extension,'--no-sandbox','--no-proxy-server'],
    });
    const worker=context.serviceWorkers().find(w=>w.url().endsWith('/service-worker.js'))
      || await context.waitForEvent('serviceworker',{predicate:w=>w.url().endsWith('/service-worker.js'),timeout:10000});
    const origin=new URL(worker.url()).origin.replace(/^null$/,'') || worker.url().split('/').slice(0,3).join('/');
    const manifest=await worker.evaluate(()=>chrome.runtime.getManifest());
    assert.equal(manifest.version,PIN.version);
    mark('extension loaded',{name:manifest.name,version:manifest.version,manifestVersion:manifest.manifest_version});
    stage='configure extension';
    const options=await context.newPage();
    await options.goto(origin+'/options.html');
    await options.locator('#language').selectOption('en');
    await options.locator('#engine-url').fill(base);
    await options.locator('#api-key').fill(clipKey);
    await options.locator('button[type=submit]').click();
    if (process.env.QA_HEADED==='1' && process.env.XAUTHORITY) console.log('Extension permission prompt is ready for the disposable loopback origin.');
    await options.waitForFunction(()=>/connection checked|connection verified|verbindung geprüft|connected/i.test(document.querySelector('#status')?.textContent||''),null,{timeout:process.env.QA_HEADED==='1' && process.env.XAUTHORITY?90000:12000}).catch(async()=>{
      const granted=await worker.evaluate(()=>chrome.permissions.getAll());
      const status=await options.locator('#status').textContent();
      if (!granted.origins?.some(origin=>origin.startsWith('http://127.0.0.1'))) throw new Error('Chromium did not grant extension loopback host permission. Status: '+status?.slice(0,200));
      if (await options.locator('#status').getAttribute('data-error')==='true') throw new Error('Clipper connection: '+status?.slice(0,200));
    });
    if (process.env.QA_WAIT_AFTER_SETUP==='1') await new Promise(resolve=>setTimeout(resolve,1500));
    await options.close();
    stage='capture and collect';
    const popup=await capture(worker,origin,source);
    assert.equal(await popup.locator('#title').inputValue(),title);
    assert.equal((await popup.locator('#content').inputValue()).trim(),excerpt);
    await shot(popup,'clipper-selection');
    submit=async (page) => {
      const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/intake/items',{timeout:14000});
      await page.locator('#save').click();
      const stored=await response;
      return {status:stored.status(),json:await stored.json()};
    };
    const first=await submit(popup);
    assert.equal(first.status,201);
    outcome.surface='Released MV3 extension on Chromium (real popup opened as test tab)';
    mark('first submission',{http:first.status,id:first.json.id});
    await popup.locator('#saved-clip').waitFor({timeout:8000});
    await shot(popup,'clipper-collected');
    stage='duplicate';
    const duplicatePopup=await capture(worker,origin,source);
    const duplicate=await submit(duplicatePopup);
    const matching= (await list(memberKey)).filter(x=>x.title===title);
    mark('duplicate independently counted',{http:duplicate.status,code:duplicate.json?.code??null,count:matching.length});
    await shot(duplicatePopup,'clipper-duplicate');
    stage='cancel unsent draft';
    const cancel=await capture(worker,origin,source+'?cancel=1');
    cancel.once('dialog',dialog=>dialog.accept());
    await cancel.locator('#discard').click();
    const still=(await list(memberKey)).filter(x=>x.title===title);
    mark('extension draft cancelled',{before:matching.length,after:still.length});
    cancelInExtension=true;
  } catch (error) {
    outcome.browserFailures.push({stage,message:error.message.split('\n')[0].slice(0,320)});
    if (context && stage==='load release extension') {
      const policy=await context.newPage();
      await policy.goto('chrome://policy/');
      const row=policy.locator('policy-row').filter({hasText:'ExtensionInstallBlocklist'}).first();
      if (await row.isVisible().catch(()=>false)) {
        const facts=await row.evaluate(el=>el.shadowRoot?.textContent||'');
        mark('managed Chromium policy',{blocklist:facts.includes('["*"]')?['*']:null,extensionWorker:false});
        await row.screenshot({path:evidence+'/chromium-blocklist.png',timeout:3000}).catch(()=>{});
      }
      await policy.close();
    }
    if (!outcome.surface) {
      const supportedCli=execFileSync(runtime+'/../release/subkit-linux-x64',['intake','--help'],{encoding:'utf8'});
      outcome.cliHasCollect=/\bcollect\b/i.test(supportedCli);
      outcome.surface='Released engine HTTP POST /v1/intake/items (synthetic clip payload; no browser capture)';
      const payload={title,body:excerpt,source_url:source,captured_at:new Date().toISOString(),client_request_id:randomUUID()};
      const first=await request('/v1/intake/items',{method:'POST',key:clipKey,body:payload});
      mark('first submission',{http:first.status,id:first.json?.id??null});
      assert.equal(first.status,201);
      const replay=await request('/v1/intake/items',{method:'POST',key:clipKey,body:payload});
      const sameCount=(await list(memberKey)).filter(x=>x.title===title).length;
      mark('HTTP transport retry independently counted',{http:replay.status,sameId:replay.json?.id===first.json.id,count:sameCount});
      assert.equal(replay.json?.id,first.json.id);
      assert.equal(sameCount,1);
      const duplicate=await request('/v1/intake/items',{method:'POST',key:clipKey,body:{...payload,client_request_id:randomUUID()}});
      mark('HTTP same source with a new request ID',{http:duplicate.status,differentId:duplicate.json?.id!==first.json.id,count:(await list(memberKey)).filter(x=>x.title===title).length});
      if (duplicate.status===201 && duplicate.json.id!==first.json.id) {
        const cancelled=await request('/v1/intake/items/'+duplicate.json.id,{method:'PATCH',expected:200,key:curatorKey,body:{state:'discarded',expected_version:duplicate.json.version}});
        mark('parallel HTTP submission cancelled',{state:cancelled.json.state});
      }
    }
  }
  stage='independent member read';
  const itemPath='/v1/intake/items/'+outcome.checks.find(check=>check.name==='first submission').id;
  const read=async key=>(await request(itemPath,{expected:200,key})).json;
  const item=await read(memberKey);
  mark('member independently read Inbox record',{title:item.title,body:item.body,sourceMatches:item.original_snapshot.source_url===source,original:item.original_snapshot.body,knowledgeHits:(await search()).length});
  assert.equal(item.title,title);
  assert.equal(item.body.trim(),excerpt);
  assert.equal((await search()).length,0);
  stage='correction and discard';
  const patch=(version,body)=>request(itemPath,{expected:200,method:'PATCH',key:curatorKey,body:{expected_version:version,...body}});
  await patch(item.version,{body:corrected});
  const revised=await read(memberKey);
  mark('read corrected item',{previous:item.version,current:revised.version,body:revised.body,original:revised.original_snapshot.body});
  assert.equal(revised.body,corrected);
  assert.equal(revised.original_snapshot.body.trim(),excerpt);
  await patch(revised.version,{state:'discarded'});
  const discarded=await read(memberKey);
  assert.equal(discarded.state,'discarded');
  assert.equal((await search()).length,0);
  await patch(discarded.version,{state:'collected'});
  assert.equal((await read(memberKey)).state,'collected');
  mark('discard and restore',{states:['collected',discarded.state,'collected'],knowledgeHits:0,extensionDraftCancelled:cancelInExtension});

  stage='member proposal';
  const proposed=(await request('/v1/intake/proposals',{method:'POST',expected:201,key:memberKey,body:{
    item_ids:[item.id],title,body:corrected,target:{name:title},
  }})).json;
  const proposalPath='/v1/intake/proposals/'+proposed.id;
  const denied=await request(proposalPath+'/confirm',{method:'POST',key:memberKey,body:{
    expected_revision:proposed.current_revision,digest:proposed.revision.digest,
  }});
  mark('proposal requires human confirmation',{proposal:proposed.id,bearerConfirmation:denied.status,code:denied.json?.code??null,knowledgeHits:(await search()).length});
  assert.equal(denied.status,403);
  assert.equal((await search()).length,0);

  stage='curator Cockpit confirmation';
  verifier=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const curator=await cockpit(verifier,curatorKey);
  const memberBrowser=await cockpit(verifier,memberKey);
  const path='/cockpit/intake/'+item.id+'?tab=review&proposal='+proposed.id;
  const browserRequests=[];
  curator.on('response', r=>{
    const pathname=new URL(r.url()).pathname;
    if(pathname.startsWith('/v1/intake') || pathname==='/v1/cockpit/bootstrap')
      browserRequests.push({path:pathname,status:r.status()});
  });
  await curator.goto(base+path);
  const confirm=curator.getByTestId('intake-proposal-'+proposed.id+'-confirm');
  let confirmationHttp, confirmationSurface;
  try {
    await confirm.waitFor({timeout:8000});
    await shot(curator,'curator-review');
    const label=(await confirm.textContent()).trim();
    await confirm.click();
    const modal=curator.getByTestId('intake-proposal-'+proposed.id+'-confirm-dialog');
    await modal.waitFor({timeout:6000});
    await curator.keyboard.press('Escape');
    await modal.waitFor({state:'hidden',timeout:6000});
    const cancelled=(await request(proposalPath,{expected:200})).json;
    const hitsBefore=(await search()).length;
    mark('cancelled Cockpit confirmation dialog',{proposalStatus:cancelled.status,knowledgeHits:hitsBefore});
    assert.equal(cancelled.status,'draft');
    assert.equal(hitsBefore,0);
    await confirm.click();
    const [confirmed]=await Promise.all([
      curator.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===proposalPath+'/confirm',{timeout:12000}),
      modal.getByRole('button',{name:label,exact:true}).click({timeout:8000}),
    ]);
    confirmationHttp=confirmed.status();
    confirmationSurface='Released Cockpit review button';
  } catch(error) {
    await shot(curator,'curator-review-blocked');
    mark('Cockpit review UI observation',{path:new URL(curator.url()).pathname,browserRequests:[...browserRequests],titleVisible:await curator.getByText(title,{exact:true}).first().isVisible()});
    outcome.browserFailures.push({stage,message:error.message.split('\n')[0]});
  }
  if (confirmationHttp!==200) {
    const sessionResult=await curator.evaluate(async ({path,body})=>{
      const bootstrap=await fetch('/v1/cockpit/bootstrap');
      const session=await bootstrap.json();
      const result=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(body)});
      return {bootstrap:bootstrap.status,csrfPresent:Boolean(session.csrf_token),status:result.status,code:(await result.json().catch(()=>null))?.code??null};
    },{path:proposalPath+'/confirm',body:{expected_revision:proposed.current_revision,digest:proposed.revision.digest}});
    mark('curator browser-session HTTP confirmation',sessionResult);
    confirmationHttp=sessionResult.status;
    confirmationSurface='Released HTTP API with genuine curator Cockpit session and CSRF token';
  }
  assert.equal(confirmationHttp,200);
  await memberBrowser.goto(base+'/cockpit/intake/'+item.id);
  await memberBrowser.getByText(title,{exact:true}).first().waitFor({timeout:6000}).then(()=>shot(memberBrowser,'member-inbox')).catch(()=>{});
  const final=(await request(proposalPath,{expected:200})).json;
  assert.equal(final.status,'confirmed');
  const knowledgeId=final.confirmed_target_id;
  const meta=(await request('/v1/knowledge-sources/'+knowledgeId,{expected:200,key:memberKey})).json;
  const knowledge=(await request('/v1/knowledge-sources/'+knowledgeId+'/content',{expected:200,key:memberKey})).json;
  const content=knowledge.documents.map(doc=>doc.content).join('\n');
  const hits=await search();
  mark('independent member read admitted source',{id:knowledgeId,documentCount:knowledge.documents.length,
    title:meta.name,titleMatches:meta.name===title,correctedContentPresent:content.includes(corrected),
    excludedContentPresent:content.includes(excluded),knowledgeHits:hits.length,confirmationHttp,confirmationSurface});
  assert.equal(meta.name,title);
  assert.ok(content.includes(corrected));
  assert.ok(!content.includes(excluded));
  assert.ok(hits.some(hit=>JSON.stringify(hit).includes(title)));
  if (confirmationSurface==='Released Cockpit review button') await shot(curator,'curator-confirmed');
  outcome.status=outcome.browserFailures.length?'partial':'passed';
  const duplicate=outcome.checks.find(check=>check.name==='duplicate independently counted');
  if (duplicate && duplicate.count!==1) {
    outcome.status='failed';
    process.exitCode=1;
  }
} catch (error) {
  outcome.status='partial';
  outcome.failure={stage,message:error.message.split('\n')[0].slice(0,320)};
  process.exitCode=1;
} finally {
  writeFileSync(evidence+'/journey.json',JSON.stringify(outcome,null,2)+'\n');
  await context?.close();
  await verifier?.close();
  fixture.close();
}
