import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const evidence=runtime+'/evidence';
const run=randomUUID().slice(0,8);
const domain='stocktake-'+run;
const report={release:process.env.QA_RELEASE_TAG??PIN.tag,goals:[],domain,startedAt:new Date().toISOString(),observations:[]};
let admin,browser;
async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (path.startsWith('/v1/skills/') || path.startsWith('/v1/audit-log?')) {
    report.observations.push({stage:'api-receipt', actor:key===admin?'curator':'participant', method,path,http:res.status});
  }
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

const skills='/v1/skills';

function cli(key,...args) {
  const home=runtime+'/consumer-home';
  mkdirSync(home,{recursive:true,mode:0o700});
  try {
    const text=execFileSync(runtime+'/subkit-linux-x64',[...args,'--json'],{
      env:{...process.env,HOME:home,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_COLOR:'1',NO_UPDATE_CHECK:'1'},
      stdio:['ignore','pipe','pipe'],timeout:22000,
    });
    return JSON.parse(text);
  } catch(error) {
    throw new Error('Released CLI '+args.slice(0,2).join(' ')+' exited '+(error.status??'without JSON'));
  }
}

const original='Record AMBER-'+run+' after the morning stocktake.';
const revised='Record COBALT-'+run+' after reconciling the morning stocktake against the ledger.';
const title='Stocktake handoff '+run;
const facts=data=>({id:data.id,version:data.version,status:data.status,body:data.body,tags:data.tags});
const note=(stage,data)=>report.observations.push({stage,...data});
function checkpoint(id, stages, status='passed') {
  const evidence=stages.map(name=>report.observations.findLast(row=>row.stage===name));
  assert.ok(evidence.every(Boolean));
  report.goals.push({id,status,evidence});
}
const screenshot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png',
  mask:[page.locator('input'),page.getByText(/@skill-qa\.invalid/i)],animations:'disabled'});
let stage='bootstrap';
async function action(page, method, path, click) {
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()===method&&new URL(r.url()).pathname===path,{timeout:10000}),
    click(),
  ]);
  const data=await response.json().catch(()=>null);
  note(stage,{method,path,http:response.status(),request:response.request().postDataJSON(),code:data?.code});
  assert.ok(response.ok(),method+' returned HTTP '+response.status()+' '+(data?.code??''));
  return data;
}
async function editor(page,body){
  await page.locator('textarea#sk-body').fill(body);
}
async function details(page,id){
  await page.goto(base+'/cockpit/skills/'+id);
  await page.getByText(title,{exact:true}).first().waitFor({timeout:10000});
}
async function more(page){
  await page.getByTestId('kn-menu').click({timeout:5000});
}
const tab=page=>page.getByRole('tab',{name:'Versions',exact:true});

try {
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'curator@skill-qa.invalid',tenant_name:'Synthetic Skill Library QA',
    llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const member=await createUser('collaborator@skill-qa.invalid','member');
  const curator=await issueKey(boot.user_id,'Direct skill curator');
  const reader=await issueKey(member.id,'Skill collaborator');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const page=await cockpit(browser,curator);
  stage='author-skill-in-cockpit';
  await page.goto(base+'/cockpit/skills');
  await page.getByTestId('kn-skills-create').click({timeout:10000});
  await page.getByTestId('sk-name').fill(title);
  await editor(page,original);
  await screenshot(page,'author-original');
  const created=await action(page,'POST',skills,()=>page.getByTestId('kn-save').click());
  const path=skills+'/'+created.id;
  // A new Skill is a draft until a person reviews it and turns it on.
  assert.equal(created.status,'draft');
  assert.equal(created.body,original);
  await page.waitForURL(url=>url.pathname==='/cockpit/skills/'+created.id);
  const turnOn=async id=>{
    await page.getByTestId('kn-skills-activate').click();
    return action(page,'POST',skills+'/'+id+'/publish',()=>page.getByTestId('skill-review-publish').click());
  };
  const activated=await turnOn(created.id);
  assert.equal(activated.status,'active');
  assert.equal(activated.body,original);
  const independent=async suffix=>(await request(path+(suffix??''),{expected:200,key:reader})).json;
  const brief=(label,current,absent)=>{
    const result=cli(reader,'agent','briefing','--domains',domain);
    assert.equal(result.markdown.includes(original),current===original);
    assert.equal(result.markdown.includes(revised),current===revised);
    note(label,{briefing:result,expectedInstruction:current,absent});
  };
  stage='qualify-skill-for-domain-briefing';
  // The direct editor lacks domain tags. Use the released metadata API for this setup field.
  const tagged=(await request(path,{method:'PATCH',key:curator,expected:200,body:{
    expected_version:activated.version,tags:['domain:'+domain],
  }})).json;
  assert.equal(tagged.body,original);
  note(stage,{surface:'released HTTP metadata setup',skill:facts(tagged)});
  const before=await independent();
  assert.deepEqual(facts(before),facts(tagged));
  brief('member-original-briefing',original,revised);
  checkpoint('skill-library-author-manual-and-brief-member',['qualify-skill-for-domain-briefing','member-original-briefing']);

  stage='edit-skill-in-cockpit';
  await details(page,created.id);
  await page.getByTestId('kn-skills-edit').click();
  await editor(page,revised);
  // Editing an active Skill writes a revision draft; the Skill changes once the person turns it on.
  const revision=await action(page,'POST',path+'/revisions',()=>page.getByTestId('kn-save').click());
  assert.equal(revision.status,'draft');
  assert.deepEqual(facts(await independent()),facts(tagged));
  await page.waitForURL(url=>url.pathname==='/cockpit/skills/'+revision.id);
  const edited=await turnOn(revision.id);
  assert.equal(edited.id,created.id);
  assert.equal(edited.version,tagged.version+1);
  assert.equal(edited.body,revised);
  assert.deepEqual(facts(await independent()),facts(edited));
  brief('member-revised-briefing',revised,original);

  stage='compare-audited-versions';
  await tab(page).click();
  // Right after turning on a revision the tab may still list the versions it loaded before; reopening shows all.
  const listedAtOnce=await page.getByTestId('kn-version-'+edited.version).waitFor({timeout:3000}).then(()=>true,()=>false);
  note('versions-after-turning-on',{listedAtOnce});
  if(!listedAtOnce){
    await details(page,created.id);
    await tab(page).click();
  }
  await page.getByTestId('kn-version-'+edited.version).click({timeout:12000});
  await page.getByText(original,{exact:true}).first().waitFor({timeout:6000});
  await page.getByText(revised,{exact:true}).first().waitFor({timeout:6000});
  await screenshot(page,'compare-versions');
  await page.keyboard.press('Escape');
  await page.getByTestId('kn-version-sheet').waitFor({state:'hidden'});
  const audit=(await independent('/history')).items;
  const prior=audit.find(row=>row.version===tagged.version&&row.has_snapshot);
  const later=audit.find(row=>row.version===edited.version&&row.has_snapshot);
  assert.ok(prior&&later);
  assert.equal(prior.actor_id,boot.user_id);
  assert.equal(later.actor_id,boot.user_id);
  const snap=await independent('/history/'+prior.audit_entry_id);
  assert.equal(snap.after.body,original);
  assert.equal(prior.lifecycle,'active');
  note(stage,{current:audit,priorBody:snap.after.body,curatorId:boot.user_id,collaboratorId:member.id});

  checkpoint('skill-library-edit-compare-and-brief-revision',['compare-audited-versions','member-revised-briefing']);
  stage='archive-skill-in-cockpit';
  await more(page);
  const archived=await action(page,'POST',path+'/archive',()=>page.getByTestId('kn-skills-toggle').click());
  assert.equal(archived.status,'archived');
  assert.equal(archived.body,revised);
  assert.deepEqual(facts(await independent()),facts(archived));
  brief('member-archived-briefing',null,revised);
  await screenshot(page,'archived');
  await details(page,created.id);
  await tab(page).click();
  const lastEdited=page.getByTestId('kn-version-'+edited.version);
  await lastEdited.waitFor();
  const archivedHistory=(await independent('/history')).items;
  const auditLog=(await request('/v1/audit-log?resource_type=skill&resource_id='+created.id,{expected:200})).json;
  const lifecycleAudit=auditLog.items.map(({action,actor_id,actor_type,resource_id})=>({action,actor_id,actor_type,resource_id}));
  assert.ok(lifecycleAudit.some(row=>row.action==='skill.archived'&&row.actor_id===boot.user_id));
  const archivedVersionRow=await page.getByTestId('kn-version-'+archived.version).count();
  const editedRowText=await lastEdited.innerText();
  // The list holds content versions. The page names the archived head itself, in its status and its facts.
  const skillPage=await page.getByTestId('knowledge-skill').innerText();
  const archivedHeadNamed=/Off · not applied/.test(skillPage) && new RegExp('\\bv'+archived.version+'\\b').test(skillPage);
  await lastEdited.click();
  const archivedSheet=page.getByTestId('kn-version-sheet');
  await archivedSheet.waitFor();
  const editedRestoreAvailable=await page.getByTestId('kn-version-restore').isVisible();
  note('archive-history-current-label',{actual:facts(await independent()),archiveHistory:archivedHistory,
    archivedVersionRow,archivedHeadNamed,editedRowText,editedRestoreAvailable,lifecycleAudit});
  await page.keyboard.press('Escape');
  await archivedSheet.waitFor({state:'hidden'});
  await screenshot(page,'archive-history-current-label');
  report.historyDiscrepancy=archivedVersionRow===0 && /Current/.test(editedRowText)
    && !editedRestoreAvailable && archived.version>edited.version;

  const headRecognisable=archivedVersionRow===1 || archivedHeadNamed;
  if (report.historyDiscrepancy || (headRecognisable && !/Current/.test(editedRowText) && editedRestoreAvailable)) {
    checkpoint('skill-library-history-accurately-flags-archived-head-and-restore',['archive-history-current-label'],
      report.historyDiscrepancy?'failed':'passed');
  }
  stage='restore-reviewed-snapshot-in-cockpit';
  await details(page,created.id);
  await tab(page).click();
  await page.getByTestId('kn-version-'+tagged.version).click({timeout:10000});
  await page.getByTestId('kn-version-restore').click();
  const dialog=page.getByTestId('kn-restore-confirm');
  await dialog.waitFor();
  await screenshot(page,'restore-confirmation');
  const restored=await action(page,'POST',path+'/restore',()=>dialog.getByRole('button',{name:'Restore this version',exact:true}).click());
  assert.equal(restored.id,created.id);
  assert.equal(restored.version,archived.version+1);
  assert.equal(restored.body,original);
  assert.deepEqual(facts(await independent()),facts(restored));
  note(stage,{archived:facts(archived),restored:facts(restored)});
  brief('member-restored-briefing',restored.status==='active'?original:null,revised);

  stage='member-reopens-restored-skill-and-history';
  const collaborator=await cockpit(browser,reader);
  await details(collaborator,created.id);
  await collaborator.getByText(original,{exact:true}).first().waitFor({timeout:6000});
  await tab(collaborator).click();
  await collaborator.getByTestId('kn-version-'+restored.version).waitFor({timeout:10000});
  const rows=(await independent('/history')).items;
  const head=rows.find(row=>row.version===restored.version);
  assert.equal(head.actor_id,boot.user_id);
  assert.equal(head.lifecycle,restored.status);
  assert.ok(rows.some(row=>row.audit_entry_id===prior.audit_entry_id));
  assert.ok(rows.some(row=>row.audit_entry_id===later.audit_entry_id));
  const recovered=await independent('/history/'+head.audit_entry_id);
  assert.equal(recovered.after.body,original);
  note(stage,{skill:facts(await independent()),history:rows,uiHistoryText:await collaborator.getByTestId('kn-version-'+restored.version).innerText()});
  await screenshot(collaborator,'collaborator-restored-history');
  if (restored.status!=='active') {
    note('restore-lifecycle-discrepancy',{expected:prior.lifecycle,actual:restored.status});
    stage='reactivate-restored-skill-in-cockpit';
    const active=await action(page,'POST',path+'/activate',()=>page.getByTestId('kn-skills-activate').click());
    assert.equal(active.status,'active');
    assert.equal(active.body,original);
    assert.deepEqual(facts(await independent()),facts(active));
    brief('member-reactivated-briefing',original,revised);
  }
  assert.equal(restored.status,prior.lifecycle,'Restoration should reinstate the selected snapshot lifecycle');
  checkpoint('skill-library-archive-and-restore-reviewed-snapshot',['member-archived-briefing','restore-reviewed-snapshot-in-cockpit',
    'member-restored-briefing','member-reopens-restored-skill-and-history']);
  report.result=report.historyDiscrepancy?'lifecycle-passed-history-discrepancy':'passed';
} catch(error){
  report.result='incomplete';
  report.interruption={stage,error:String(error.message).split('\n').slice(0,12).join('\n')};
  const page=browser?.contexts()[0]?.pages()[0];
  if (page) {
    report.interruption.visible=(await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(-4500);
    await screenshot(page,'interruption').catch(()=>{});
  }
  process.exitCode=1;
} finally {
  await browser?.close();
  report.endedAt=new Date().toISOString();
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
