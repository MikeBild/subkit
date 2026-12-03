import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const {QA_BASE:base,QA_RUNTIME:runtime}=process.env;
const evidence=runtime+'/evidence';
const run=randomUUID().slice(0,8);
const domain='dispatch-'+run;
const report={release:process.env.QA_RELEASE_TAG,tranche:'reconciled-79c573f',startedAt:new Date().toISOString(),cases:[]};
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

const itemPath='/v1/intake/items';
const propPath='/v1/intake/proposals';
const specs=JSON.parse(readFileSync(new URL('../roadmap/release-v12.1.6-intake-decision-tranche.v1.json',import.meta.url))).specs;
const eligible=specs.filter(spec=>process.env.QA_INTAKE_MODE!=='recurring'||spec.recurring_role==='case');
const requested=process.env.QA_INTAKE_CASES?.split(',')??eligible.map(spec=>spec.id);
assert.equal(new Set(requested).size,requested.length,'Duplicate Intake case IDs');
for(const id of requested) assert.ok(eligible.some(spec=>spec.id===id),'Unknown or withdrawn Intake case: '+id);
const save=()=>writeFileSync(evidence+'/observations.json',JSON.stringify(report,null,2)+'\n');
const read=async(path,key)=> (await request(path,{key,expected:200})).json;
const shot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png',animations:'disabled',mask:[
  page.getByText(/@intake\.example/).filter({visible:true}),page.locator('input[name=api_key]'),
]});
const waitVisible=loc=>loc.waitFor({timeout:8500});
const named=(p,part)=>'intake-proposal-'+p.id+part;
const briefingHome=runtime+'/consumer-home';
let author,other,curator,curatorId,reviewer,viewerPage;
const compact=p=>({id:p.id,status:p.status,version:p.current_revision,confirmedRevision:p.confirmed_revision,
  target:p.confirmed_target_id,staleReason:p.stale_reason,confirmedAt:p.confirmed_at,rejectedAt:p.rejected_at,
  sources:p.revision.items.map(x=>({id:x.id,version:x.version,title:x.title,source_url:x.source_url})),digest:p.revision.digest});
async function collect(title,body,key=author,source){
  return (await request(itemPath,{key,method:'POST',expected:201,body:{
    title,body,category:domain,captured_at:new Date().toISOString(),client_request_id:randomUUID(),
    ...(source&&{source_url:source}),
  }})).json;
}
const getItem=(item,key=other)=>read(itemPath+'/'+item.id,key);
const getProp=(p,key=other)=>read(propPath+'/'+p.id,key);
const getSkill=(id)=>read('/v1/skills/'+id,other);
const update=(item,patch,key=author)=>request(itemPath+'/'+item.id,{key,method:'PATCH',expected:200,body:{expected_version:item.version,...patch}}).then(r=>r.json);
function fields(items,title,body,prior){
  return {item_ids:items.map(x=>x.id),title,body,target:prior===undefined?{name:title}:{skill:{
    new:{title,scope:'global',category:domain,tags:['domain:'+domain]},
    ...(prior&&{supersedes:[{skill_id:prior.id,expected_version:prior.version}]}),
  }}};
}
const propose=(data,key=author)=>request(propPath,{key,method:'POST',expected:201,body:data}).then(r=>r.json);
const revise=(p,data)=>request(propPath+'/'+p.id,{key:author,method:'PATCH',expected:200,body:{...data,expected_revision:p.current_revision}}).then(r=>r.json);
const target=(item,tab,p)=>base+'/cockpit/intake/'+item.id+'?tab='+tab+(p?'&proposal='+p.id:'');
async function open(page,item,p,tab='review'){
  await page.goto(target(item,tab,p));
  if(tab==='review') await waitVisible(page.getByTestId(named(p,'')));
}
async function decision(page,item,p,verb='confirm'){
  await open(page,item,p);
  const action=page.getByTestId(named(p,'-'+verb));
  await action.click({timeout:8500});
  return page.getByTestId(named(p,'-'+verb+'-dialog-confirm'));
}
async function submit(page,p,button,verb='confirm'){
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===propPath+'/'+p.id+'/'+verb,{timeout:10000}),
    button.click({timeout:6500}),
  ]);
  const payload=await response.json().catch(()=>null);
  return {http:response.status(),code:payload?.code,expected_revision:response.request().postDataJSON()?.expected_revision};
}
async function fixture(prefix,key=author){
  const title=prefix+' '+run;
  const item=await collect(title,'Original '+prefix+' '+run,key);
  return {title,item,proposal:await propose(fields([item],title,'Reviewed '+prefix+' '+run),key)};
}
async function skillSeed(prefix){
  const title=prefix+' prior '+run;
  const rule='Record '+prefix+'-MANUAL-'+run+' after counting the totes.';
  const item=await collect(title,rule);
  const proposal=await propose(fields([item],title,rule,null));
  assert.equal((await submit(reviewer,proposal,await decision(reviewer,item,proposal))).http,200);
  const prior=await getSkill((await getProp(proposal)).confirmed_target_id);
  assert.equal(prior.status,'active');
  return {prior,rule};
}
const search=async title=>(await read('/v1/knowledge-sources/search?q='+encodeURIComponent(title),other)).hits
  .filter(hit=>hit.source_name===title);
function briefing(){
  mkdirSync(briefingHome,{mode:0o700,recursive:true});
  return JSON.parse(execFileSync(runtime+'/subkit-linux-x64',['agent','briefing','--domains',domain,'--json'],{
    env:{PATH:process.env.PATH,HOME:briefingHome,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:other,NO_UPDATE_CHECK:'1',NO_COLOR:'1'},
    timeout:25000,stdio:['ignore','pipe','pipe'],
  }));
}
async function runCase(id,fn){
  if(!requested.includes(id)) return;
  const spec=specs.find(x=>x.id===id);
  assert.ok(spec,id);
  const entry={id,classification:spec.recurring_role==='case'?'candidate':'duplicate_control',expected:spec.expected_persisted_result,status:'needs_review',observations:[]};
  report.cases.push(entry);
  try {await fn(entry.observations,entry); if(entry.status==='needs_review') entry.status='passed';}
  catch(error){
    entry.diagnostic=String(error.message).split('\n').slice(0,10).join('\n').replace(/https?:\/\/[^\s]+/g,'[url]');
    await shot(reviewer,id+'-interruption').catch(()=>{});
  }
  save();
}
try {
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const boot=(await request('/v1/bootstrap/complete',{key:null,method:'POST',expected:200,body:{
    token:readFileSync('bootstrap-token','utf8'),admin_email:'curator@intake.example',tenant_name:'Synthetic Intake decision QA',
    llm_provider:'openai',llm_api_key:'synthetic-offline',llm_model:'qa-offline',
  }})).json;
  admin=boot.api_key;
  author=await issueKey((await createUser('author@intake.example','member')).id,'Contributor');
  other=await issueKey((await createUser('other@intake.example','member')).id,'Independent member');
  curatorId=(await createUser('reviewer@intake.example','admin')).id;
  curator=await issueKey(curatorId,'Curator');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE,args:['--no-proxy-server']});
  reviewer=await cockpit(browser,curator);
  if(requested.some(id=>['intake-confirmed-knowledge-search-visible-to-member','intake-reject-preserves-unrelated-proposal'].includes(id))) viewerPage=await cockpit(browser,other);
  let replacementControl;
  async function staleKnowledge(prefix,notes){
    const {item,title,proposal}=await fixture(prefix);
    const old=await decision(reviewer,item,proposal);
    const revised='Changed '+prefix+' '+run;
    const edited=await update(item,{body:revised});
    const stale=await getProp(proposal);
    const fresh=await revise(proposal,fields([edited],title,revised));
    const denied=await submit(reviewer,proposal,old);
    const original=await getItem(item);
    notes.push({denied,original:{body:original.original_snapshot.body,version:original.version},stale:compact(stale),fresh:compact(fresh),hitsBefore:(await search(title)).length});
    assert.equal(stale.status,'stale');
    assert.equal(denied.http,409);
    assert.equal(original.original_snapshot.body,item.body);
    assert.equal((await getProp(proposal)).confirmed_target_id,null);
    const result=await submit(reviewer,fresh,await decision(reviewer,item,fresh));
    notes.push({confirmed:result,decision:compact(await getProp(proposal)),hitsAfter:(await search(title)).length});
    assert.equal(result.http,200);
    assert.equal((await getProp(proposal)).confirmed_revision,fresh.current_revision);
    await shot(reviewer,prefix+'-revised');
  }
  await runCase('intake-revision-keeps-original-before-confirm',notes=>staleKnowledge('original-revision',notes));
  await runCase('intake-confirm-replacement-archives-prior-skill',async notes=>{
    const {prior,rule}=await skillSeed('replacement');
    const title='Scanner replacement '+run;
    const next='Record SCANNER-'+run+' after scanning all totes.';
    const item=await collect(title,next);
    const proposal=await propose(fields([item],title,next,prior));
    const button=await decision(reviewer,item,proposal);
    await shot(reviewer,'replacement-preview');
    const briefBefore=briefing().markdown;
    const result=await submit(reviewer,proposal,button);
    const record=await getProp(proposal);
    const active=await getSkill(record.confirmed_target_id);
    const old=await getSkill(prior.id);
    const linked=await getItem(item);
    const briefAfter=briefing().markdown;
    await open(reviewer,item,proposal,'history');
    await waitVisible(reviewer.getByText(/confirmed/i).first());
    const repeatVisible=await reviewer.getByTestId(named(proposal,'-confirm')).isVisible();
    notes.push({result,record:compact(record),archived:old.status,active:active.status,linked:linked.admitted_target_id,repeatVisible});
    assert.equal(result.http,200);
    assert.equal(active.status,'active');
    assert.equal(old.status,'archived');
    assert.equal(linked.admitted_target_id,active.id);
    assert.equal(repeatVisible,false);
    replacementControl={beforeOld:briefBefore.includes(rule),beforeNew:briefBefore.includes(next),
      afterOld:briefAfter.includes(rule),afterNew:briefAfter.includes(next),prior:old.status};
  });
  await runCase('intake-reject-preserves-unrelated-proposal',async (notes,entry)=>{
    const a=await fixture('Reject first'),b=await fixture('Keep second',other);
    const before=await getItem(b.item);
    const button=await decision(reviewer,a.item,a.proposal,'reject');
    const reasonFields=await reviewer.getByRole('dialog').getByRole('textbox').count();
    await shot(reviewer,'reject-first');
    const result=await submit(reviewer,a.proposal,button,'reject');
    await open(viewerPage,b.item,b.proposal);
    const one=await getProp(a.proposal),two=await getProp(b.proposal),after=await getItem(b.item);
    const sourceUnchanged=before.body===after.body&&before.title===after.title&&before.version===after.version;
    notes.push({result,reasonFields,rejected:compact(one),other:compact(two),sourceUnchanged});
    assert.equal(result.http,200); assert.equal(one.status,'rejected'); assert.equal(two.status,'draft'); assert.ok(sourceUnchanged);
    entry.limit='The released reject dialog and request have no reason field.';
    await shot(viewerPage,'reject-other-unaffected');
  });
  await runCase('intake-edit-requires-rereview',notes=>staleKnowledge('edit-review',notes));
  await runCase('intake-original-link-opens-correct-source',async notes=>{
    const title='Identical supplier memo '+run;
    const a=await collect(title,'First supplier invoice '+run,author,'https://example.test/qa/invoice-a');
    const b=await collect(title,'Second supplier return '+run,other,'https://example.test/qa/return-b');
    const p=await propose(fields([a,b],title,'Joint supplier review '+run));
    await open(reviewer,a,p);
    const link=reviewer.getByTestId(named(p,'-source-'+b.id));
    await link.click({timeout:9000});
    await reviewer.waitForURL(url=>url.pathname==='/cockpit/intake/'+b.id);
    await reviewer.getByRole('tab',{name:'Content',exact:true}).click();
    await waitVisible(reviewer.getByText(b.body,{exact:true}).first());
    await shot(reviewer,'correct-linked-source');
    const stored=await getItem(b);
    notes.push({targetMatches:true,otherId:a.id,wantedId:b.id,originalBody:stored.original_snapshot.body,originalSource:stored.original_snapshot.source_url,decision:compact(await getProp(p))});
    assert.equal(stored.original_snapshot.source_url,'https://example.test/qa/return-b');
    assert.equal(stored.original_snapshot.body,b.body);
  });
  await runCase('intake-confirmed-knowledge-search-visible-to-member',async notes=>{
    const {item,title,proposal}=await fixture('Search only after confirmation');
    const before=(await search(title)).length;
    const result=await submit(reviewer,proposal,await decision(reviewer,item,proposal));
    const confirmed=await getProp(proposal);
    const hits=await search(title);
    await open(viewerPage,item,proposal,'history');
    await waitVisible(viewerPage.getByText(/confirmed/i).first());
    notes.push({before,result,decision:compact(confirmed),matching:hits.filter(x=>x.knowledge_source_id===confirmed.confirmed_target_id).length,total:hits.length});
    assert.equal(before,0); assert.equal(result.http,200); assert.equal(hits.length,1);
    assert.equal(hits[0].knowledge_source_id,confirmed.confirmed_target_id);
  });
  await runCase('intake-skill-replacement-keeps-briefing-readback',async notes=>{
    notes.push(replacementControl??{blocked:'Replacement fixture did not reach readback'});
    assert.deepEqual(replacementControl,{beforeOld:true,beforeNew:false,afterOld:false,afterNew:true,prior:'archived'});
  });
  await runCase('intake-two-source-preview-refresh-is-scoped',async notes=>{
    const a=await collect('Refresh A '+run,'Alpha original '+run),b=await collect('Refresh B '+run,'Beta untouched '+run,other);
    const title='Two source review '+run,body='Two source statement '+run;
    const p=await propose(fields([a,b],title,body));
    await open(reviewer,a,p);
    const edited=await update(a,{body:'Alpha changed '+run});
    const stale=await getProp(p);
    const refreshed=await revise(p,fields([edited,b],title,body));
    await open(reviewer,a,refreshed);
    const seen=await getProp(refreshed),same=await getItem(b);
    notes.push({original:compact(p),stale:compact(stale),refreshed:compact(seen),unchangedB:{id:same.id,body:same.body,version:same.version},sourceA:{id:edited.id,version:edited.version}});
    assert.equal(stale.status,'stale'); assert.equal(seen.status,'draft'); assert.equal(same.version,b.version); assert.equal(same.body,b.body);
    assert.deepEqual(compact(p).sources.find(x=>x.id===b.id),compact(seen).sources.find(x=>x.id===b.id));
    assert.notEqual(compact(p).sources.find(x=>x.id===a.id).version,compact(seen).sources.find(x=>x.id===a.id).version);
    await shot(reviewer,'two-source-refreshed');
  });
  await runCase('intake-withdraw-source-before-confirm',async notes=>{
    const {item,title,proposal}=await fixture('Withdraw before decision');
    const button=await decision(reviewer,item,proposal);
    const withdrawn=await update(item,{state:'discarded'});
    const result=await submit(reviewer,proposal,button);
    const current=await getProp(proposal),hits=await search(title);
    notes.push({withdrawn:withdrawn.state,result,current:compact(current),hits:hits.length});
    await shot(reviewer,'withdrawn-source-refused');
    await open(reviewer,item,proposal,'history');
    await waitVisible(reviewer.getByText('Discarded',{exact:true}).first());
    notes.push({historyDiscarded:true});
    assert.equal(withdrawn.state,'discarded'); assert.equal(result.http,409); assert.equal(current.confirmed_target_id,null); assert.equal(hits.length,0);
  });
  await runCase('intake-confirmation-history-survives-reload',async (notes,entry)=>{
    const a=await fixture('History confirmed'),b=await fixture('History untouched');
    const result=await submit(reviewer,a.proposal,await decision(reviewer,a.item,a.proposal));
    assert.equal(result.http,200);
    const fresh=await cockpit(browser,curator);
    try{
      await open(fresh,a.item,a.proposal,'history');
      await waitVisible(fresh.getByText(new RegExp('confirmed.*'+a.title,'i')).first());
      const body=await fresh.getByTestId('knowledge-inbox-entry').innerText();
      await shot(fresh,'history-confirmed');
      await open(fresh,b.item,b.proposal,'history');
      await waitVisible(fresh.getByText(b.title,{exact:true}).first());
      const otherBody=await fresh.getByTestId('knowledge-inbox-entry').innerText();
      const current=await getProp(a.proposal),control=await getProp(b.proposal);
      const audit=(await read('/v1/audit-log?action=intake_proposal.confirmed&actor_id='+curatorId,curator)).items;
      notes.push({result,audit:audit.filter(x=>x.resource_id===a.proposal.id).map(x=>({action:x.action,actorMatches:x.actor_id===curatorId,actorType:x.actor_type,result:x.result})),visibleConfirmed:/confirmed/i.test(body),containsDecisionTitle:body.includes(a.title),crossLink:otherBody.includes(a.title),current:compact(current),unrelated:compact(control)});
      assert.ok(body.includes(a.title)); assert.equal(otherBody.includes(a.title),false);
      assert.equal(current.status,'confirmed');assert.equal(control.status,'draft');
      entry.limit='Identity or role in visible decision history is not promised by the released guide; the receipt checks decision and linked source identity.';
    }finally{await fresh.context().close();}
  });
  await runCase('intake-stale-confirmation-does-not-archive-active-skill',async notes=>{
    const {prior}=await skillSeed('stale');
    const title='Replacement halted '+run;
    const item=await collect(title,'First replacement '+run);
    const p=await propose(fields([item],title,item.body,prior));
    const button=await decision(reviewer,item,p);
    const edited=await update(item,{body:'Changed replacement '+run});
    const result=await submit(reviewer,p,button);
    const current=await getProp(p),old=await getSkill(prior.id);
    const index=await read('/v1/skills',other);
    const rows=Array.isArray(index)?index:index.items;
    notes.push({result,updatedSource:edited.version,prior:{id:old.id,status:old.status,version:old.version},proposal:compact(current),newActive:rows.some(x=>x.title===title&&x.status==='active')});
    await shot(reviewer,'stale-replacement-refused');
    assert.equal(result.http,409); assert.equal(old.status,'active'); assert.equal(old.version,prior.version);
    assert.equal(current.confirmed_target_id,null); assert.equal(rows.some(x=>x.title===title&&x.status==='active'),false);
  });
} catch(error){
  report.batchDiagnostic=String(error.message).split('\n').slice(0,7).join('\n').replace(/https?:\/\/[^\s]+/g,'[url]');
} finally {
  if(browser) await browser.close();
  for(const spec of eligible) if(requested.includes(spec.id)&&!report.cases.some(x=>x.id===spec.id)) report.cases.push({id:spec.id,status:'blocked',classification:'batch_prerequisite',expected:spec.expected_persisted_result});
  report.finishedAt=new Date().toISOString();
  save();
  if(report.cases.some(x=>['needs_review','blocked'].includes(x.status))) process.exitCode=1;
}
