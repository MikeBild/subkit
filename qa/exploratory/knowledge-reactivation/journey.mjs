import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,QA_HISTORY_OUTPUT:evidence}=process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
let admin,browser;
async function api(path, expected, { key = admin, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(base + path, { method, redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  appendFileSync(evidence + '/http.jsonl', JSON.stringify({at: new Date().toISOString(), method,
    path: path.replaceAll(/[a-f0-9-]{36}/g, ':id'), status: response.status, code: result.code}) + '\n');
  assert.equal(response.status, expected, path + ' ' + (result.code ?? ''));
  return result;
}
async function keyFor(id, name) {
  return (await api('/v1/identity/api-keys', 201, { body: {
    owner_kind: 'user', owner_id: id, name, expires_at: new Date(Date.now() + 1800000).toISOString(),
  }})).plaintext_key;
}
async function signIn(key) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
  return page;
}

const report={release:JSON.parse(process.env.QA_RELEASE).tag,started:new Date().toISOString(),goals:[]};
const path=id=>'/v1/knowledge-sources/'+id;
const seed=(name,content)=>api('/v1/knowledge-sources/inline',201,{body:{name,content}});
const content=(id,key)=>api(path(id)+'/content',200,{key});
const history=(id,key,suffix='')=>api(path(id)+'/history'+suffix,200,{key});
async function edit(id,baseline,text,note){
  return api(path(id)+'/content',200,{method:'PUT',body:{expected_version:baseline.version,
    path:baseline.documents[0].path,content:text,note}});
}
const evidenceGoal='knowledge-curator-reactivates-paused-guide-for-member-search';
const expected='Reactivate the same paused source in Cockpit and make its latest approved guidance searchable to a fresh member without changing its history or sibling.';
const g={id:evidenceGoal,expected};
report.goals.push(g);
async function hits(term,id,key){
  return (await api('/v1/knowledge-sources/search?q='+encodeURIComponent(term),200,{key})).hits
    .filter(hit=>hit.knowledge_source_id===id).map(({path,snippet})=>({path,snippet}));
}
try {
  const boot=await api('/v1/bootstrap/complete',200,{key:null,body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'policy-curator@example.test',tenant_name:'Synthetic Restart Handbook',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  const curator=await keyFor(boot.user_id,'Restart handbook curator');
  const invited=await api('/v1/identity/users',201,{body:{email:'policy-reader@example.test',display_name:'Handbook reader',role:'member',invite:{}}});
  const reader=(await api('/v1/identity/invites/redeem',200,{key:null,body:{token:invited.invite.plaintext_token}})).api_key;
  admin=curator;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const source=await seed('North restart handbook','# North restart handbook\n\nOld check: copperrestart at 06:00.');
  const sibling=await seed('South restart handbook','# South restart handbook\n\nSibling check: greencircuit at 07:00.');
  const correction='# North restart handbook\n\nApproved check: silverrestart at 08:00.';
  await edit(source.id,await content(source.id,curator),correction,'Approved restart window');
  const baseline={current:await content(source.id,reader),history:await history(source.id,reader),
    matches:await hits('silverrestart',source.id,reader),oldMatches:await hits('copperrestart',source.id,reader),
    sibling:await content(sibling.id,reader),siblingMatches:await hits('greencircuit',sibling.id,reader)};
  g.actual={source:source.id,sibling:sibling.id,baseline};
  assert.ok(baseline.matches.some(hit=>hit.snippet.includes('08:00')));
  assert.ok(baseline.oldMatches.every(hit=>!hit.snippet.includes('copperrestart')&&!hit.snippet.includes('06:00')));
  assert.ok(baseline.siblingMatches.some(hit=>hit.snippet.includes('07:00')));
  await api(path(source.id),200,{method:'PATCH',body:{status:'inactive'}});
  const paused={source:await api(path(source.id),200,{key:reader}),matches:await hits('silverrestart',source.id,reader),
    siblingMatches:await hits('greencircuit',sibling.id,reader)};
  g.actual.paused=paused;
  assert.equal(paused.source.status,'inactive');
  assert.deepEqual(paused.matches,[]);
  assert.deepEqual(paused.siblingMatches,baseline.siblingMatches);
  const page=await signIn(curator);
  await page.goto(base+'/cockpit/knowledge/'+source.id);
  const turnOn=page.getByTestId('kn-sources-activate');
  await turnOn.waitFor({timeout:10000});
  await page.screenshot({path:evidence+'/reactivate-decision.png'});
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname===path(source.id)),turnOn.click()]);
  g.actual.activationHttp=response.status();
  assert.equal(response.status(),200);
  await turnOn.waitFor({state:'hidden'});
  await page.context().close();
  const fresh=await signIn(reader);
  await fresh.goto(base+'/cockpit/knowledge/'+source.id);
  await fresh.getByRole('tab',{name:'Versions',exact:true}).click({timeout:10000});
  const version=fresh.getByTestId('kn-version-2');
  await version.waitFor({timeout:10000});
  await fresh.screenshot({path:evidence+'/reader-after-reactivation.png'});
  const active={source:await api(path(source.id),200,{key:reader}),current:await content(source.id,reader),
    history:await history(source.id,reader),matches:await hits('silverrestart',source.id,reader),
    oldMatches:await hits('copperrestart',source.id,reader),sibling:await content(sibling.id,reader),
    siblingMatches:await hits('greencircuit',sibling.id,reader)};
  g.actual.active=active;
  const issued=Date.now();
  g.actual.searchTiming=[{elapsedMs:0,hits:active.matches}];
  g.actual.newQuery=await hits('silverrestart approved',source.id,reader);
  if(active.matches.length===0){
    for(const wait of [5000,20000,65000]){
      await delay(Math.max(0,wait-(Date.now()-issued)));
      g.actual.searchTiming.push({elapsedMs:Date.now()-issued,hits:await hits('silverrestart',source.id,reader)});
    }
  }
  assert.equal(active.source.status,'active');
  assert.deepEqual(active.current,baseline.current);
  assert.deepEqual(active.history,baseline.history);
  assert.ok(active.oldMatches.every(hit=>!hit.snippet.includes('copperrestart')&&!hit.snippet.includes('06:00')));
  assert.deepEqual(active.sibling,baseline.sibling);
  assert.deepEqual(active.siblingMatches,baseline.siblingMatches);
  if(!active.matches.length && g.actual.newQuery.some(hit=>hit.snippet.includes('08:00')) &&
      g.actual.searchTiming.at(-1).hits.some(hit=>hit.snippet.includes('08:00'))){
    g.result='failed';
    g.diagnostic='The previously used search stayed empty after activation while a new query and the later retried search returned the current source.';
    process.exitCode=1;
  }else{
    assert.deepEqual(active.matches,baseline.matches);
    g.result='passed';
  }
}catch(error){g.result='inconclusive';g.diagnostic=String(error.message).split('\n').slice(0,9).join('\n');process.exitCode=1;}
finally{
  report.finished=new Date().toISOString();
  writeFileSync(evidence+'/business-receipt.json',JSON.stringify(report,null,2)+'\n');
  await browser?.close();
}
