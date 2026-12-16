import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import { observeBrowserStartup } from '../lib/browser-readiness.mjs';
import { PIN } from '../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report={release:process.env.QA_RELEASE_TAG??PIN.tag,cases:[],http:[]};
const keyHeaders=key=>key?{authorization:'Bearer '+key}:{};
async function api(path,key,method='GET',body,expected=200) {
  const response=await fetch(new URL(path,base),{method,headers:{'content-type':'application/json',...keyHeaders(key)},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json().catch(()=>null);
  assert.equal(response.status,expected,method+' '+path+' '+(data?.code??''));
  return data;
}
const boot=await api('/v1/bootstrap/complete',null,'POST',{
  token:readFileSync('bootstrap-token','utf8'),admin_email:'catalog-owner@example.test',tenant_name:'Synthetic Catalog QA',
  llm_provider:'mock',llm_api_key:'mock',
});
async function issue(owner_id,name) {
  return (await api('/v1/identity/api-keys',boot.api_key,'POST',{owner_kind:'user',owner_id,name,
    expires_at:new Date(Date.now()+3600000).toISOString()},201)).plaintext_key;
}
const owner={id:boot.user_id,key:await issue(boot.user_id,'QA owner')};
const member=await api('/v1/identity/users',boot.api_key,'POST',{email:'catalog-reader@example.test',
  display_name:'Synthetic Catalog Member',role:'member',invite:{}},201);
await api('/v1/identity/invites/redeem',null,'POST',{token:member.invite.plaintext_token});
const reader={id:member.id,key:await issue(member.id,'QA reader')};
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
const visible=(page,id)=>page.getByTestId(id).filter({visible:true}).first();
const text=(page,name)=>page.getByText(name,{exact:true}).filter({visible:true}).first();
const detail=(id,key)=>(api('/v1/workflows/'+id,key));
const route=page=>new URL(page.url()).pathname;
async function shot(page,name) {
  await page.screenshot({path:'evidence/'+name+'.png',mask:[
    page.locator('input[name=api_key], [data-sensitive=true]'),
    page.getByText(/@example\.test|wf_live_/).filter({visible:true}),
  ]});
}
async function login(actor,receipt) {
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:940}});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('response',res=>{
    const url=new URL(res.url());
    if (url.origin!==base.origin || !/^\/v1\/workflows(?:\/|$)/.test(url.pathname)) return;
    report.http.push({method:res.request().method(),path:url.pathname,status:res.status(),
      ...(url.searchParams.has('q')?{q:url.searchParams.get('q')}:{}),
      ...(url.searchParams.has('operating_status')?{operating_status:url.searchParams.get('operating_status')}:{})});
  });
  const startup=observeBrowserStartup(page,base.origin);
  receipt.stage='open-sign-in';
  receipt.signInDocuments=0;
  const countDocument=request=>{
    if(request.isNavigationRequest() && request.frame()===page.mainFrame()) receipt.signInDocuments++;
  };
  page.on('request',countDocument);
  try {
    await page.goto(base.href);
    await startup(tab=>visible(tab,'auth-provider-api-key').waitFor(),receipt);
  } finally {
    page.off('request',countDocument);
  }
  receipt.stage='choose-method';
  await visible(page,'auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  receipt.stage='submit-sign-in';
  await field.fill(actor.key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  receipt.stage='open-workspace';
  const nav=visible(page,'nav-workflows'),skip=visible(page,'setup-skip');
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal(await page.evaluate(async()=> (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id),actor.id);
  receipt.stage='identity-verified';
  return page;
}
const specs=[
  {name:'Cedar Intake Northbound',slug:'fixture-cedar-alpha',description:'Harbor manifests use the AmberLedger policy.',marker:'amber-dispatch'},
  {name:'Cedar Intake Southbound',slug:'fixture-cedar-beta',description:'Rail manifests use the CobaltLedger policy.',marker:'cobalt-dispatch'},
];
async function seed(page, spec) {
  const draft=await api('/v1/workflows/drafts',owner.key,'POST',{definition:{
    name:spec.name,slug:spec.slug,description:spec.description,
    steps:[{id:'dispatch',kind:'transform',expression:'return '+JSON.stringify({result_markdown:spec.marker})+';'}],
  }},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const manifest=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',owner.key);
  const status=await page.evaluate(async ({path,draft,manifest})=>{
    const claims=await (await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path+'/activate-draft',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':claims.csrf_token},
      body:JSON.stringify({workflow_version_id:draft.version_id,expected_current_version_id:null,
        expected_manifest_digest:manifest.digest,execution_environment:'dev'})});
    return res.status;
  },{path,draft,manifest});
  assert.equal(status,200);
  const workflow=await detail(draft.workflow_id,owner.key);
  assert.equal(workflow.current_version_id,draft.version_id);
  return {...spec,id:draft.workflow_id,version:draft.version_id};
}
const collection=page=>visible(page,'workflows-page').locator('[data-slot="collection"]');
function atCollection(url,q) {
  return url.origin===base.origin && url.pathname==='/cockpit/workflows' && url.searchParams.get('q')===q;
}
async function query(page,q) {
  await visible(page,'nav-workflows').click();
  const field=collection(page).getByRole('searchbox');
  // The collection searches the loaded rows locally. The separate find() read still checks the API.
  await field.fill(q);
  await page.waitForURL(url=>atCollection(url,q));
  assert.equal(await field.inputValue(),q);
}
async function disabledFilter(page,q) {
  const off=collection(page).locator('[data-slot="filter-chips"]').getByRole('button',{name:/^(Off|Aus)(?:\s+\d+)?$/});
  await off.click();
  await page.waitForURL(url=>atCollection(url,q)&&url.searchParams.get('filter')==='off');
  assert.equal(await off.getAttribute('aria-pressed'),'true');
}
async function openMenu(page,id) {
  const detail=url=>url.origin===base.origin && url.pathname==='/cockpit/workflows/'+id;
  await page.waitForURL(detail);
  // A fresh hit opens the summary. Rename and lifecycle operations live in the full editor.
  if(new URL(page.url()).searchParams.get('edit')!=='1') {
    await visible(page,'workflow-edit').click();
    await page.waitForURL(url=>detail(url)&&url.searchParams.get('edit')==='1');
  }
  await visible(page,'workflow-menu').click();
}
async function find(q,key,filter={}) {
  const data=await api('/v1/workflows?'+new URLSearchParams({q,...filter}),key);
  return data.items.map(({id,name,description,lifecycle,operating_status})=>({id,name,description,lifecycle,operating_status}));
}
function save() {writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');}
async function goal(id,expected,page,exercise) {
  const row={id,expected,actual:{},status:'incomplete'}; report.cases.push(row);
  try{await exercise(row.actual);row.status='passed';}
  catch(error){row.error=String(error.message).split('\n')[0].slice(0,250);await shot(page,id+'-stopped').catch(()=>{});}
  finally{save();console.log(id,row.status,row.error??'');}
}
try {
  report.ownerSession={};
  const admin=await login(owner,report.ownerSession);
  const [a,b]=await Promise.all(specs.map(s=>seed(admin,s)));
  report.fixture=[a,b];save();
  report.readerSession={};
  const memberPage=await login(reader,report.readerSession);
  await goal('disambiguate-hits','Common title finds both fixtures. Unique description opens the corresponding workflow of the fresh Member.',memberPage,async actual=>{
    await query(memberPage,'Cedar Intake');
    await text(memberPage,a.name).waitFor();await text(memberPage,b.name).waitFor();
    actual.common=await find('Cedar Intake',reader.key);
    assert.deepEqual(actual.common.map(r=>r.id).sort(),[a.id,b.id].sort());
    await shot(memberPage,'both-title-hits');
    await query(memberPage,'CobaltLedger');
    await text(memberPage,b.name).waitFor();
    actual.description=await find('CobaltLedger',reader.key);
    assert.deepEqual(actual.description.map(r=>r.id),[b.id]);
    await text(memberPage,a.name).waitFor({state:'hidden',timeout:6000}).catch(()=>{});
    actual.nonmatchingVisibleAfterSettle=await text(memberPage,a.name).isVisible();
    await shot(memberPage,'description-search-settled');
    await text(memberPage,b.name).click();
    await memberPage.waitForURL(url=>url.pathname.endsWith('/'+b.id));
    actual.opened=route(memberPage).split('/').at(-1);
    const opened=await detail(b.id,reader.key);
    actual.openedRecord={id:opened.id,name:opened.name,description:opened.description,
      version:opened.current_version_id,expression:opened.definition.steps[0].expression};
    assert.equal(opened.current_version_id,b.version);
    assert.equal(opened.description,b.description);
    assert.match(actual.openedRecord.expression,/cobalt-dispatch/);
    await shot(memberPage,'member-opened-cobalt');
    assert.equal(actual.nonmatchingVisibleAfterSettle,false,'Nonmatching row still visible after the settled search');
  });
  const renamed='Cedar Intake Eastbound';
  let updated=false;
  await goal('rename-and-requery','Rename updates the hit and the same workflow ID/version opens in a fresh Member session. The former unique label is absent.',admin,async actual=>{
    await query(admin,'Northbound'); await text(admin,a.name).click();
    const beforeHistory=(await api('/v1/workflows/'+a.id+'/history',owner.key)).items.map(row=>row.id);
    await openMenu(admin,a.id);await visible(admin,'workflow-menu-edit').click();
    await admin.locator('#detail-metadata-name').fill(renamed);
    const [res]=await Promise.all([admin.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/'+a.id+'/metadata')),visible(admin,'detail-metadata-save').click()]);
    assert.equal(res.status(),200);
    const record=await detail(a.id,owner.key);
    actual.saved={id:record.id,name:record.name,version:record.current_version_id};
    assert.deepEqual(actual.saved,{id:a.id,name:renamed,version:a.version});updated=true;
    actual.freshSession={};
    const fresh=await login(reader,actual.freshSession);
    await query(fresh,'Northbound');
    actual.old=await find('Northbound',reader.key);
    assert.deepEqual(actual.old,[]);
    await text(fresh,a.name).waitFor({state:'hidden'});
    await query(fresh,'Eastbound');await text(fresh,renamed).waitFor();
    actual.current=await find('Eastbound',reader.key);
    assert.deepEqual(actual.current.map(r=>r.id),[a.id]);
    await shot(fresh,'member-renamed-hit');
    await text(fresh,renamed).click();await fresh.waitForURL(url=>url.pathname.endsWith('/'+a.id));
    const independent=await detail(a.id,reader.key);
    actual.opened={id:independent.id,name:independent.name,version:independent.current_version_id};
    assert.deepEqual(actual.opened,actual.saved);
    actual.history={before:beforeHistory,after:(await api('/v1/workflows/'+a.id+'/history',reader.key)).items.map(row=>row.id)};
    assert.ok(actual.history.before.includes(a.version));
    assert.deepEqual(actual.history.after,actual.history.before);
  });
  const name=updated?renamed:a.name, term=updated?'Eastbound':'Northbound';
  await goal('disable-and-reenable','Disabled workflow is returned by the Disabled filter and can be opened and re-enabled. Search returns the original ID and version.',admin,async actual=>{
    if(!route(admin).endsWith('/'+a.id)){await query(admin,term);await text(admin,name).click();}
    await openMenu(admin,a.id);await visible(admin,'workflow-menu-disable').click();
    const dialog=visible(admin,'workflow-disable-confirm');
    const confirm=dialog.getByRole('button',{name:/switch off|disable/i}).last();
    await confirm.click();
    await dialog.waitFor({state:'hidden'});
    actual.disabled=await find(term,reader.key,{operating_status:'disabled'});
    assert.deepEqual(actual.disabled.map(r=>r.id),[a.id]);
    assert.equal(actual.disabled[0].lifecycle,'archived');
    await query(memberPage,term);
    await disabledFilter(memberPage,term);
    await text(memberPage,name).waitFor();
    await shot(memberPage,'member-disabled-hit');
    await text(memberPage,name).click();await memberPage.waitForURL(url=>url.pathname.endsWith('/'+a.id));
    const archived=await detail(a.id,reader.key);
    actual.memberOpened={id:archived.id,lifecycle:archived.lifecycle,version:archived.current_version_id};
    assert.deepEqual(actual.memberOpened,{id:a.id,lifecycle:'archived',version:a.version});
    await openMenu(admin,a.id);
    const enabled=admin.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/'+a.id+'/metadata'));
    await visible(admin,'workflow-menu-enable').click();
    actual.enableHttp=(await enabled).status();
    assert.equal(actual.enableHttp,200);
    actual.disabledAfterEnable=await find(term,reader.key,{operating_status:'disabled'});
    assert.deepEqual(actual.disabledAfterEnable,[]);
    const restored=await detail(a.id,reader.key);
    actual.restored={id:restored.id,lifecycle:restored.lifecycle,version:restored.current_version_id};
    assert.deepEqual(actual.restored,{id:a.id,lifecycle:'active',version:a.version});
    actual.freshSession={};
    const after=await login(reader,actual.freshSession);
    await query(after,term);await text(after,name).waitFor();await shot(after,'member-reenabled-hit');
  });
} catch(error){report.setupFailure=String(error.message).split('\n')[0].slice(0,250);}
finally {
  await browser.close();
  report.status=report.cases.length===3&&report.cases.every(c=>c.status==='passed')?'passed':'incomplete';
  save();
}
process.exitCode=report.status==='passed'?0:1;
