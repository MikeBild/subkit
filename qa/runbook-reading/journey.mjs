import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'runbook-bootstrap@example.test',
  tenant_name: 'Synthetic runbook reading', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
})).data;
import {createHash} from 'node:crypto';

const admin=boot.api_key;
const report={release:process.env.QA_RELEASE_TAG,goals:[],viewport:{width:1440,height:900}};
const headings=['Shift checks','Checklist','Zürich – Übergabe 東京','Checklist','Closeout'];
const paragraphs=marker=>Array.from({length:9},(_,i)=>
  `${marker} line ${i+1}. Record the synthetic warehouse handoff and verify the tray number.`).join('\n\n');
const fixture=[
  '## Shift checks',paragraphs('START-7'),
  '## Checklist','FIRST CHECKLIST — verify incoming trays.',paragraphs('INBOUND-15'),
  '## Zürich – Übergabe 東京','UNICODE HANDOFF — reconcile the staging list.',
  ['~~~bash','### EXAMPLE ONLY — NOT A HEADING','printf "%s\\n" "München 東京"','~~~'].join('\n'),
  paragraphs('TRANSFER-21'),
  '## Checklist','SECOND CHECKLIST — release only the outbound trays.',paragraphs('OUTBOUND-42'),
  '## Closeout',['```text','### BACKTICK CONTROL — EXAMPLE ONLY','UTF-8 sample: café 東京','```'].join('\n'),paragraphs('CLOSE-70'),
].join('\n\n');
const shorter='## Opening\n\nShort synthetic reference.\n\n## Completion\n\nRecord the result.';
const hash=x=>createHash('sha256').update(x).digest('hex');
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const user=(await api('/v1/identity/users',admin,'POST',{
  email:'runbook-reader@example.test',display_name:'Runbook Reader',role:'member',invite:{},
},201)).data;
const identity=(await api('/v1/identity/invites/redeem',null,'POST',{token:user.invite.plaintext_token})).data;
assert.equal(identity.user_id,user.id);
const key=identity.api_key;
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});
const context=await browser.newContext({locale:'en-US',viewport:report.viewport,reducedMotion:'reduce'});
await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base.origin});
const page=await context.newPage();
page.setDefaultTimeout(12000);
const test=id=>page.getByTestId(id).filter({visible:true}).first();
const nav=()=>page.getByRole('navigation',{name:'Contents',exact:true});
const doc=()=>test('knowledge-section');
const shot=name=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[page.getByText(/@example\.test/).filter({visible:true})]});
const call=async(path,credential=key,method='GET',body,status=200)=>(await api(path,credential,method,body,status)).data;
async function create(name,slug,content){
  return call('/v1/knowledge-sources/inline',admin,'POST',{name,slug,content},201);
}
async function open(source){
  await page.goto(new URL('/cockpit/knowledge/'+source.id,base).href);
  const content=page.getByRole('tab',{name:'Content',exact:true});
  if(await content.isVisible()) await content.click();
  await doc().getByRole('button',{name:'Rendered',exact:true}).waitFor();
}
async function outcome(id,expected,work){
  const entry={id,expected,status:'needs_review',actual:{}};
  report.goals.push(entry);
  try{entry.status=(await work(entry.actual))??'passed'; if(entry.status==='failed') process.exitCode=1;}
  catch(error){
    entry.diagnostic=String(error.message).split('\n').slice(0,13).join('\n').replace(/https?:\/\/[^\s]+/g,'[url]');
    await shot(id+'-interruption').catch(()=>{});
    process.exitCode=1;
  }
  save();
}
const geometry=()=>page.evaluate(()=>{
  const block=document.querySelector('[data-testid=knowledge-section]');
  const headings=[...block.querySelectorAll('.md-doc [data-level]')].map(el=>{
    const box=el.getBoundingClientRect();
    return {id:el.id,text:el.innerText,top:Math.round(box.top),bottom:Math.round(box.bottom),
      next:el.nextElementSibling?.innerText?.split('\n')[0]?.slice(0,128)};
  });
  const active=document.activeElement;
  const scroll=[];
  for(let el=block;el;el=el.parentElement) if(el.scrollHeight>el.clientHeight+10)
    scroll.push({tag:el.tagName,testId:el.dataset.testid??null,top:Math.round(el.scrollTop),height:el.clientHeight});
  return {width:Math.round(block.getBoundingClientRect().width),height:window.innerHeight,headings,scroll,focus:{
    tag:active?.tagName,text:active?.innerText?.slice(0,110),insideContents:Boolean(active?.closest('nav[aria-label="Contents"]')),
  }};
});
async function position(label,occurrence,marker,keyboard,name){
  const control=nav().getByRole('button',{name:label,exact:true}).nth(occurrence);
  if(keyboard){await control.focus();await control.press('Enter');}else await control.click();
  await page.waitForFunction(marker=>[...document.querySelectorAll('[data-testid=knowledge-section] .md-doc [data-level]')].some(el=>{
    const y=el.getBoundingClientRect().top;
    return el.nextElementSibling?.textContent.includes(marker)&&y>=0&&y<=250;
  }),marker,{timeout:4500});
  await shot(name);
  return {marker,geometry:await geometry()};
}
try{
  const source=await create('Warehouse handoff runbook','warehouse-handoff-runbook',fixture);
  const short=await create('Two-heading control','two-heading-runbook',shorter);
  const {data:independent,http}=await api('/v1/knowledge-sources/'+source.id+'/content',key);
  const bytes=independent.documents[0]?.content;
  report.source={shaFixture:hash(fixture),shaReadback:hash(bytes??''),bytes:Buffer.byteLength(bytes??''),documents:independent.documents.length,
    stored:bytes,expectedHeadings:headings,httpRead:{method:'GET',path:'/v1/knowledge-sources/{id}/content',status:http,version:independent.version}};
  save();
  await page.goto(base.href);
  await test('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=test('setup-skip');
  if(await skip.waitFor({timeout:3500}).then(()=>true).catch(()=>false)) await skip.click();
  const who=await page.evaluate(async()=> (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id);
  assert.equal(who,user.id);
  await outcome('runbook-contents-target-and-order','A wide long Markdown source lists real headings in order, keeps repeated titles distinct, and reaches the chosen Unicode and repeated sections.',async actual=>{
    await open(short);
    actual.twoHeadingControl={visible:await nav().isVisible(),geometry:await geometry()};
    assert.equal(actual.twoHeadingControl.visible,false);
    await page.setViewportSize({width:620,height:900});
    await open(source);
    actual.narrowControl={visible:await nav().isVisible(),geometry:await geometry()};
    await shot('narrow-control');
    assert.equal(actual.narrowControl.visible,false);
    await page.setViewportSize(report.viewport);
    await nav().waitFor();
    actual.wide=await geometry();
    actual.contentsLabels=await nav().getByRole('button').allTextContents();
    await shot('wide-contents');
    actual.first=await position('Checklist',0,'FIRST CHECKLIST',false,'first-checklist');
    actual.unicode=await position('Zürich – Übergabe 東京',0,'UNICODE HANDOFF',true,'unicode-handoff');
    actual.second=await position('Checklist',1,'SECOND CHECKLIST',true,'second-checklist');
    actual.renderedCode=await doc().locator('.md-doc pre code').allTextContents();
    const phantom=nav().getByRole('button',{name:'EXAMPLE ONLY — NOT A HEADING',exact:true});
    if(await phantom.isVisible()){
      actual.phantom={before:await geometry()};
      await phantom.evaluate(el=>el.focus({preventScroll:true}));
      await phantom.press('Enter');
      await new Promise(resolve=>setTimeout(resolve,500));
      actual.phantom.after=await geometry();
      await shot('contents-code-phantom');
      await open(source);
      await nav().waitFor();
      actual.reloadContentsLabels=await nav().getByRole('button').allTextContents();
    }
    assert.deepEqual(actual.wide.headings.map(x=>x.text),headings);
    const phantomLabel='EXAMPLE ONLY — NOT A HEADING';
    if (actual.phantom && actual.reloadContentsLabels.includes(phantomLabel) &&
        JSON.stringify(actual.contentsLabels.filter(label=>label!==phantomLabel))===JSON.stringify(headings)) {
      return 'failed';
    }
    assert.deepEqual(actual.contentsLabels,headings);
  });
  await outcome('runbook-copy-exact-markdown','The Markdown view and clipboard copy match the independently read original source bytes and preserve Unicode, heading order and code fences.',async actual=>{
    await open(source);
    await doc().getByRole('button',{name:'Markdown',exact:true}).click();
    const raw=doc().getByRole('region',{name:'Markdown',exact:true});
    const shown=await raw.textContent();
    await doc().getByRole('button',{name:'Copy Markdown',exact:true}).click();
    const copied=await page.evaluate(()=>navigator.clipboard.readText());
    actual={...actual,shownSha:hash(shown),copiedSha:hash(copied),readbackSha:hash(bytes),fixtureSha:hash(fixture),
      shownBytes:Buffer.byteLength(shown),copiedBytes:Buffer.byteLength(copied),copied,shown};
    Object.assign(report.goals.at(-1).actual,actual);
    await shot('copied-markdown');
    assert.equal(bytes,fixture);
    assert.equal(shown,bytes);
    assert.equal(copied,bytes);
    await doc().getByRole('button',{name:'Rendered',exact:true}).click();
    await nav().waitFor();
  });
}catch(error){
  report.diagnostic=String(error.message).split('\n').slice(0,12).join('\n').replace(/https?:\/\/[^\s]+/g,'[url]');
  process.exitCode=1;
}finally{
  save();
  await browser.close();
}
