import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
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
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({ timeout: 20000 });
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor({ timeout: 20000 });
  return page;
}

const report={release:PIN.tag,started:new Date().toISOString(),goals:[]};
const path=id=>'/v1/knowledge-sources/'+id;
const seed=(name,content)=>api('/v1/knowledge-sources/inline',201,{body:{name,content}});
const content=(id,key)=>api(path(id)+'/content',200,{key});
const history=(id,key,suffix='')=>api(path(id)+'/history'+suffix,200,{key});
async function edit(id,baseline,text,note){
  return api(path(id)+'/content',200,{method:'PUT',body:{expected_version:baseline.version,
    path:baseline.documents[0].path,content:text,note}});
}
async function openVersions(page,source){
  await page.goto(base+'/cockpit/knowledge/'+source);
  const tab=page.getByRole('tab',{name:'Versions',exact:true});
  await tab.click({timeout:12000});
}
async function goal(id,expected,run){
  const g={id,expected};
  report.goals.push(g);
  try{await run(g);g.result='passed';}
  catch(e){g.result='inconclusive';g.diagnostic=String(e.message).split('\n').slice(0,9).join('\n');process.exitCode=1;}
}
try{
  const boot=await api('/v1/bootstrap/complete',200,{key:null,body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'curator@example.test',tenant_name:'Synthetic Depot Knowledge',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  const curator=await keyFor(boot.user_id,'Depot curator');
  const invited=await api('/v1/identity/users',201,{body:{email:'reader@example.test',display_name:'Depot reviewer',role:'member',invite:{}}});
  const reader=(await api('/v1/identity/invites/redeem',200,{key:null,body:{token:invited.invite.plaintext_token}})).api_key;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  admin=curator;
  const before='# North depot policy\n\nNorth gate closes at 16:00.';
  const after='# North depot policy\n\nNorth gate closes at 18:00.';
  const note='Corrected against the approved North dispatch sheet';
  const source=await seed('North depot policy',before);
  const sibling=await seed('South depot policy','# South depot policy\n\nSouth gate closes at 17:00.');
  const control=await content(sibling.id,reader);
  const siblingHistory=await history(sibling.id,reader);
  await goal('knowledge-review-source-change-attribution-and-diff',
    'A different reader can review the exact correction, reason, author and save time while the sibling source keeps its original content and history.',async g=>{
    const editor=await signIn(curator);
    const initial=await content(source.id,curator);
    const start=new Date().toISOString();
    await edit(source.id,initial,after,note);
    const end=new Date().toISOString();
    await editor.context().close();
    const page=await signIn(reader);
    await openVersions(page,source.id);
    const current=page.getByTestId('kn-version-2');
    await current.waitFor({timeout:10000});
    const visible=await current.innerText();
    await current.click();
    const sheet=page.getByTestId('kn-version-sheet');
    await sheet.getByText('North gate closes at 16:00.',{exact:true}).first().waitFor({timeout:10000});
    await sheet.getByText('North gate closes at 18:00.',{exact:true}).first().waitFor({timeout:10000});
    await sheet.screenshot({path:evidence+'/review-comparison.png'});
    const currentContent=await content(source.id,reader);
    const versions=await history(source.id,reader);
    const older=await history(source.id,reader,'/1');
    const siblingAfter=await content(sibling.id,reader);
    const siblingAfterHistory=await history(sibling.id,reader);
    g.actual={visible,diff:await sheet.innerText(),versions,older,currentContent,siblingBefore:control,siblingAfter,
      siblingHistoryUnchanged:JSON.stringify(siblingHistory)===JSON.stringify(siblingAfterHistory),editWindow:{start,end},editor:boot.user_id};
    assert.match(visible,/Current/);
    assert.ok(visible.includes(note));
    assert.equal(older.documents[0].content,before);
    assert.equal(currentContent.documents[0].content,after);
    assert.deepEqual(versions.items.map(v=>[v.version,v.current]),[[2,true],[1,false]]);
    assert.equal(versions.items[0].note,note);
    assert.ok(JSON.stringify(versions.items[0].author).includes(boot.user_id));
    assert.ok(versions.items[0].created_at>=start&&versions.items[0].created_at<=end);
    assert.deepEqual(siblingAfter,control);
    assert.deepEqual(siblingAfterHistory,siblingHistory);
    await page.context().close();
  });
  await goal('knowledge-review-oldest-retained-source-version',
    'After 51 saved editions, a fresh curator can identify and read the oldest retained edition, compare with the current edition, and confirm the sibling was unaffected.',async g=>{
    const text=n=>'# Bounded yard guide\n\nReviewed yard instruction edition '+n+'.';
    const source=await seed('Bounded yard guide',text(1));
    let snapshot=await content(source.id,curator);
    for(let n=2;n<=51;n++){
      await edit(source.id,snapshot,text(n),'Ordinary yard guide edition '+n);
      snapshot=await content(source.id,curator);
    }
    const page=await signIn(curator);
    await openVersions(page,source.id);
    await page.getByTestId('kn-version-51').waitFor({timeout:12000});
    const visible=await page.locator('[data-testid^="kn-version-"]').evaluateAll(nodes=>nodes
      .map(node=>node.getAttribute('data-testid')).filter(id=>/^kn-version-\d+$/.test(id)).map(id=>Number(id.split('-').at(-1))));
    await page.getByTestId('kn-version-2').click();
    const sheet=page.getByTestId('kn-version-sheet');
    await sheet.getByText('Reviewed yard instruction edition 2.',{exact:true}).waitFor({timeout:10000});
    await sheet.screenshot({path:evidence+'/oldest-retained-version.png'});
    const editions=await history(source.id,reader,'?limit=100');
    const oldest=await history(source.id,reader,'/2');
    const current=await content(source.id,reader);
    const siblingAfter=await content(sibling.id,reader);
    g.actual={visible,total:editions.total,versions:editions.items.map(x=>x.version),oldest,current,siblingBefore:control,siblingAfter,
      siblingHistoryUnchanged:JSON.stringify(await history(sibling.id,reader))===JSON.stringify(siblingHistory)};
    const expected=Array.from({length:50},(_,i)=>51-i);
    assert.deepEqual(visible,expected);
    assert.deepEqual(editions.items.map(x=>x.version),expected);
    assert.equal(editions.total,50);
    assert.equal(oldest.documents[0].content,text(2));
    assert.equal(current.documents[0].content,text(51));
    assert.deepEqual(siblingAfter,control);
    assert.deepEqual(await history(sibling.id,reader),siblingHistory);
  });
}catch(e){report.fixtureError=String(e.message).split('\n').slice(0,8).join('\n');process.exitCode=1;}
finally{
  report.finished=new Date().toISOString();
  writeFileSync(evidence+'/business-receipt.json',JSON.stringify(report,null,2)+'\n');
  await browser?.close();
}
