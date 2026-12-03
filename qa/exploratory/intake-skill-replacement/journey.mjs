import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const evidence=runtime+'/evidence';
const run=randomUUID().slice(0,8);
const domain='dispatch-'+run;
const report={release:PIN.tag,domain,startedAt:new Date().toISOString(),goals:[]};
let admin,browser;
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

const intake='/v1/intake/items';
const proposals='/v1/intake/proposals';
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

async function goal(id,expectation,work) {
  const entry={id,expectation,observations:[]};
  report.goals.push(entry);
  try {
    await work(facts=>entry.observations.push(facts),entry);
    entry.result??='passed';
  } catch(error) {
    entry.result='failed';
    entry.error=String(error.message).split('\n').slice(0,7).join('\n');
    process.exitCode=1;
  }
}

async function collect(key,title,body) {
  return (await request(intake,{key,method:'POST',expected:201,body:{
    client_request_id:randomUUID(),captured_at:new Date().toISOString(),category:domain,title,body,
  }})).json;
}

function proposalBody(item, title, body, prior) {
  return {
    item_ids: [item.id], title, body,
    target: {skill: {
      new: {title, scope: 'global', category: domain, tags: ['domain:'+domain]},
      ...(prior && {supersedes: [{skill_id: prior.id, expected_version: prior.version}]}),
    }},
  };
}

async function openReview(page, item, proposal) {
  await page.goto(base+'/cockpit/intake/'+item.id+'?tab=review&proposal='+proposal.id);
  const control='intake-proposal-'+proposal.id+'-confirm';
  await page.getByTestId(control).click({timeout:15000});
  return page.getByTestId(control+'-dialog-confirm');
}

async function submitReview(page, proposal, button) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method()==='POST' &&
      new URL(r.url()).pathname===proposals+'/'+proposal.id+'/confirm', {timeout:12000}),
    button.click({timeout:5000}),
  ]);
  const payload=await response.json().catch(()=>null);
  return {http:response.status(), code:payload?.code, request:response.request().postDataJSON()};
}

const screenshot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png',animations:'disabled'});
const read=(key,path)=>request(path,{key,expected:200}).then(r=>r.json);
const skillFields=({id,title,status,version})=>({id,title,status,version});

try {
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'curator@intake.example',tenant_name:'Synthetic Intake QA',
    llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const member=(await createUser('member@intake.example','member')).id;
  const author=await issueKey(member,'Team member');
  const curator=await issueKey(boot.user_id,'Curator');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const page=await cockpit(browser,curator);
  const readProposal=id=>read(author,proposals+'/'+id);
  const readSkill=id=>read(author,skills+'/'+id);
  const briefing=()=>cli(author,'agent','briefing','--domains',domain);
  const list=async()=>{
    const result=await read(author,skills);
    return Array.isArray(result)?result:result.items;
  };
  const draft=async fields=>(await request(proposals,{key:author,method:'POST',expected:201,body:fields})).json;
  const oldTitle='Manual tote count '+run;
  const newTitle='Scanner and second-person tote count '+run;
  const oldRule='Record MANUAL-COUNT-'+run+' after hand counting the sealed totes.';
  const newRule='Record SCANNER-COUNT-'+run+' after scanning all tote labels and reconciling the total with a second person.';
  const oldItem=await collect(author,oldTitle,oldRule);
  const seed=await draft(proposalBody(oldItem,oldTitle,oldRule));
  const seedButton=await openReview(page,oldItem,seed);
  assert.equal((await submitReview(page,seed,seedButton)).http,200);
  const prior=await readSkill((await readProposal(seed.id)).confirmed_target_id);
  assert.equal(prior.status,'active');
  const newItem=await collect(author,newTitle,newRule);

  await goal('curator-replaces-active-intake-skill',
    'Review previews archiving the prior skill. Before confirmation the member sees only the old convention. After confirmation the old skill is archived and the replacement and its linked original are available.',
    async note=>{
      const replacement=await draft(proposalBody(newItem,newTitle,newRule,prior));
      const button=await openReview(page,newItem,replacement);
      const preview=await page.getByTestId('intake-proposal-'+replacement.id+'-confirm-dialog').innerText({timeout:8000});
      await screenshot(page,'replacement-preview');
      const before=briefing();
      const beforeSkill=await readSkill(prior.id);
      const beforeItem=await read(author,intake+'/'+newItem.id);
      const beforeNew=(await list()).some(skill=>skill.title===newTitle);
      note({draft:replacement.status, preview, before:skillFields(beforeSkill), newInCatalog:beforeNew,
        intakeTarget:beforeItem.admitted_target_id, briefing:before});
      assert.ok(preview.includes(oldTitle) && preview.includes(newTitle) && /archiv/i.test(preview));
      assert.equal(beforeSkill.status,'active');
      assert.ok(before.markdown.includes(oldRule) && !before.markdown.includes(newRule));
      assert.equal(beforeNew,false);
      assert.equal(beforeItem.admitted_target_id,null);

      const receipt=await submitReview(page,replacement,button);
      note({receipt});
      assert.equal(receipt.http,200);
      const decision=await readProposal(replacement.id);
      assert.equal(decision.status,'confirmed');
      assert.equal(decision.confirmed_revision,replacement.current_revision);
      const current=await readSkill(decision.confirmed_target_id);
      const archived=await readSkill(prior.id);
      const linked=await read(author,intake+'/'+newItem.id);
      const after=briefing();
      note({decision:{status:decision.status,confirmedRevision:decision.confirmed_revision,
        source:decision.revision.items[0]}, archived:skillFields(archived),current:skillFields(current),
        original:linked.original_snapshot, linkedTarget:linked.admitted_target_id,briefing:after});
      assert.equal(archived.status,'archived');
      assert.equal(current.status,'active');
      assert.equal(current.title,newTitle);
      assert.ok(current.body.includes(newRule));
      assert.ok(after.markdown.includes(newRule) && !after.markdown.includes(oldRule));
      assert.equal(linked.state,'admitted');
      assert.equal(linked.admitted_target_kind,'skill');
      assert.equal(linked.admitted_target_id,current.id);
      assert.equal(decision.revision.items[0].id,linked.id);
      assert.equal(linked.original_snapshot.body,newRule);
      const reader=await cockpit(browser,author);
      await reader.goto(base+'/cockpit/intake/'+linked.id+'?tab=content');
      const skillLink=reader.getByTestId('kn-inbox-open-result');
      await skillLink.waitFor({timeout:15000});
      await reader.getByText(newRule,{exact:true}).first().waitFor({timeout:10000});
      await screenshot(reader,'member-linked-original');
      await skillLink.click();
      await reader.waitForURL(url=>url.pathname==='/cockpit/skills/'+current.id);
      await reader.getByText(newTitle,{exact:true}).first().waitFor({timeout:15000});
      note({memberSkillPage:true,linkedOriginalVerifiedBy:'member clicked Open skill on the admitted intake original'});
      await screenshot(reader,'member-current-skill');
      await reader.context().close();
    });

  await goal('curator-rereviews-changed-intake-skill-proposal',
    'The old open review cannot publish a proposal after a team member changes it. The curator opens and confirms the new revision, which is the only convention carried in a fresh briefing.',
    async note=>{
      const title='Seal check handoff '+run;
      const initial='Record SEAL-CHECK-'+run+' after a visual check.';
      const revised='Record DOUBLE-SEAL-'+run+' after checking both numbered seals against the manifest.';
      const item=await collect(author,title,initial);
      const stale=await draft(proposalBody(item,title,initial));
      const oldButton=await openReview(page,item,stale);
      await screenshot(page,'stale-review-initial');
      const updatedItem=(await request(intake+'/'+item.id,{method:'PATCH',key:author,expected:200,
        body:{expected_version:item.version,body:revised}})).json;
      const markedStale=await readProposal(stale.id);
      note({changedSourceState:markedStale.status, reason:markedStale.stale_reason, sourceVersion:updatedItem.version});
      assert.equal(markedStale.status,'stale');
      assert.equal(markedStale.stale_reason,'intake_item_changed');
      const fresh=(await request(proposals+'/'+stale.id,{method:'PATCH',key:author,expected:200,
        body:{...proposalBody(updatedItem,title,revised),expected_revision:stale.current_revision}})).json;
      assert.equal(fresh.current_revision,stale.current_revision+1);
      assert.notEqual(fresh.revision.digest,stale.revision.digest);
      const blocked=await submitReview(page,stale,oldButton);
      await screenshot(page,'stale-review-blocked');
      const pending=await readProposal(stale.id);
      const pendingBrief=briefing();
      note({blocked,pending:pending.status,revision:pending.current_revision,
        intakeVersion:updatedItem.version,briefing:pendingBrief});
      assert.equal(blocked.http,409);
      assert.equal(blocked.request.expected_revision,stale.current_revision);
      assert.equal(blocked.request.digest,stale.revision.digest);
      assert.equal(pending.confirmed_target_id,null);
      assert.ok(!(await list()).some(skill=>skill.title===title));
      assert.ok(!pendingBrief.markdown.includes(initial) && !pendingBrief.markdown.includes(revised));

      const freshButton=await openReview(page,item,fresh);
      assert.ok((await page.getByTestId('intake-proposal-'+fresh.id).innerText()).includes(revised));
      await screenshot(page,'stale-review-current');
      const accepted=await submitReview(page,fresh,freshButton);
      assert.equal(accepted.http,200);
      assert.equal(accepted.request.expected_revision,fresh.current_revision);
      assert.equal(accepted.request.digest,fresh.revision.digest);
      const confirmed=await readProposal(fresh.id);
      const current=await readSkill(confirmed.confirmed_target_id);
      const post=briefing();
      note({accepted,confirmedRevision:confirmed.confirmed_revision, current:skillFields(current),briefing:post});
      assert.equal(confirmed.confirmed_revision,fresh.current_revision);
      assert.ok(current.body.includes(revised) && !current.body.includes(initial));
      assert.ok(post.markdown.includes(revised) && !post.markdown.includes(initial));
    });
} catch(error) {
  report.infrastructureError=String(error.message).split('\n')[0];
  process.exitCode=1;
} finally {
  await browser?.close();
  report.endedAt=new Date().toISOString();
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
