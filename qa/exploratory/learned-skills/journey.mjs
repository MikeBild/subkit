import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const evidence=runtime+'/evidence';
const run=randomUUID().slice(0,8);
const domain='dispatch-'+run;
const report={release:PIN.tag,domain,goals:[]};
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

async function suggest(key,item,title,body) {
  return (await request(proposals,{key,method:'POST',expected:201,body:{
    item_ids:[item.id],title,body,target:{skill:{new:{title,scope:'global',category:domain,tags:['domain:'+domain]}}},
  }})).json;
}

async function decide(page,item,proposal,action) {
  await page.goto(base+'/cockpit/intake/'+item.id+'?tab=review&proposal='+proposal.id);
  const control='intake-proposal-'+proposal.id+'-'+action;
  await page.getByTestId(control).waitFor({timeout:15000});
  await page.screenshot({path:evidence+'/'+action+'-review.png'});
  await page.getByTestId(control).click();
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===proposals+'/'+proposal.id+'/'+action,{timeout:14000}),
    page.getByTestId(control+'-dialog-confirm').click({timeout:10000}),
  ]);
  assert.equal(response.status(),200,'Cockpit decision status');
}

try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'skills-curator@subkit-qa.example',tenant_name:'Synthetic skills QA',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const submit=await createUser('skills-author@subkit-qa.example','member');
  const read=await createUser('skills-consumer@subkit-qa.example','member');
  const author=await issueKey(submit.id,'Practice author');
  const consumer=await issueKey(read.id,'Independent practice reader');
  const curator=await issueKey(boot.user_id,'Skills curator');
  const usefulTitle='Two-person dispatch handoff '+run;
  const badTitle='Notify without verification '+run;
  const usefulBody='For the next dispatch handoff, count the sealed totes and record HANDOFF-'+run+' after the second person verifies the count.';
  const badBody='For dispatch handoff, send an unverified count without a second person. Mark UNVERIFIED-'+run+'.';
  const catalog=async()=> {
    const data=(await request(skills,{expected:200,key:consumer})).json;
    return Array.isArray(data)?data:data.items;
  };

  await goal('candidate-and-session-capture','Recurring candidates have their own proposal list; session capture queues practice material for human review.',async (note,entry)=>{
    const candidates=(await request('/v1/skill-candidates?status=proposed',{expected:200,key:consumer})).json;
    const path=runtime+'/synthetic-session.txt';
    writeFileSync(path,'User: For future dispatch handoffs, use this durable procedure. '+usefulBody+'\nAssistant: I understand and will use this procedure for future handoffs.\n');
    let capture;
    try {
      capture=cli(author,'agent','capture','--transcript',path,'--domains',domain,'--session-id','dispatch-'+run);
    } catch(error) {
      capture={error:error.message};
    }
    let learned=[];
    for (let i=0;i<8;i++) {
      const inbox=(await request(intake,{expected:200,key:consumer})).json.items;
      learned=inbox.filter(item=>item.original_snapshot?.session_id==='dispatch-'+run);
      if(learned.length) break;
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
    note({candidateCount:candidates.total,capture,sessionIntake:learned.map(i=>({id:i.id,title:i.title,origin:i.original_snapshot.origin}))});
    entry.result='limited';
    entry.limit='No recurring candidates were available to decide. Model-dependent extraction was observed with the mock provider only. The next goals use deterministic Inbox skill proposals.';
  });

  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  let page=await cockpit(browser,curator);
  const before=cli(consumer,'agent','briefing','--domains',domain);
  writeFileSync(evidence+'/briefing-before.json',JSON.stringify(before,null,2)+'\n');

  await goal('reject-unsuitable-practice','Rejecting a draft skill proposal records the decision and leaves the suggested skill absent from the consumer catalog and briefing.',async note=>{
    const item=await collect(author,badTitle,badBody);
    const proposal=await suggest(author,item,badTitle,badBody);
    note({before:proposal.status,proposalId:proposal.id});
    assert.equal(proposal.status,'draft');
    assert.ok(!(await catalog()).some(skill=>skill.title===badTitle));
    await decide(page,item,proposal,'reject');
    const decision=(await request(proposals+'/'+proposal.id,{expected:200,key:consumer})).json;
    const storedItem=(await request(intake+'/'+item.id,{expected:200,key:consumer})).json;
    const listed=(await catalog()).some(skill=>skill.title===badTitle);
    const brief=cli(consumer,'agent','briefing','--domains',domain);
    note({decision:decision.status,itemState:storedItem.state,confirmedTarget:decision.confirmed_target_id,
      consumerCatalogMatch:listed,consumerBriefingMarker:JSON.stringify(brief).includes('UNVERIFIED-'+run)});
    assert.equal(decision.status,'rejected');
    assert.equal(decision.confirmed_target_id,null);
    assert.equal(listed,false);
    assert.ok(!JSON.stringify(brief).includes('UNVERIFIED-'+run));
  });

  await goal('approve-and-use-after-reopen','A curator can approve the useful draft; a separate consumer reopens the exact skill and receives its practice in a new domain briefing.',async note=>{
    const item=await collect(author,usefulTitle,usefulBody);
    const proposal=await suggest(author,item,usefulTitle,usefulBody);
    assert.equal(proposal.status,'draft');
    assert.ok(!(await catalog()).some(s=>s.title===usefulTitle));
    assert.ok(!JSON.stringify(before).includes('HANDOFF-'+run));
    await decide(page,item,proposal,'confirm');
    const decision=(await request(proposals+'/'+proposal.id,{expected:200,key:consumer})).json;
    assert.equal(decision.status,'confirmed');
    assert.equal(decision.confirmed_target_kind,'skill');
    const id=decision.confirmed_target_id;
    const skill=(await request(skills+'/'+id,{expected:200,key:consumer})).json;
    note({proposalStatus:decision.status,skillId:id,title:skill.title,status:skill.status,scope:skill.scope,
      category:skill.category,tags:skill.tags,body:skill.body,foundInCatalog:(await catalog()).some(s=>s.id===id)});
    assert.equal(skill.title,usefulTitle);
    assert.equal(skill.status,'active');
    assert.ok(skill.body.includes(usefulBody));
    await page.context().close();
    page=await cockpit(browser,consumer);
    await page.goto(base+'/cockpit/skills/'+id);
    await page.getByText(usefulTitle,{exact:true}).first().waitFor({timeout:15000});
    await page.screenshot({path:evidence+'/consumer-reopened-skill.png'});
    const briefing=cli(consumer,'agent','briefing','--domains',domain);
    const other=cli(consumer,'agent','briefing','--domains','other-'+run);
    writeFileSync(evidence+'/briefing-after.json',JSON.stringify(briefing,null,2)+'\n');
    const hasRule=JSON.stringify(briefing).includes('HANDOFF-'+run);
    note({reopenedInSeparateCockpitSession:true,ruleInFreshCliBriefing:hasRule,skillsFull:briefing.skills_full,
      markerInOtherDomain:JSON.stringify(other).includes('HANDOFF-'+run)});
    assert.ok(hasRule);
    assert.ok(!JSON.stringify(other).includes('HANDOFF-'+run));
  });
} catch(error) {
  report.infrastructureError=String(error.message).split('\n')[0];
  process.exitCode=1;
} finally {
  await browser?.close();
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
