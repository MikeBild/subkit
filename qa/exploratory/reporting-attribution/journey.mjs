import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const env = process.env;
const out = env.QA_FIRST_OUTPUT;
const report = {
  release: env.QA_RELEASE_TAG,
  engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA,
  machine_sha256: env.QA_FIRST_MACHINE_SHA,
  persona: 'Operations lead with workspace administrator permissions',
};
let key;
const get = async path => ensure(await call(path), 200, path);
const items = list => Array.isArray(list) ? list : list.items;
async function call(path, { method = 'GET', body, state, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(state ? { 'x-subkit-csrf': state.csrf } : credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  if (state) return state.page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options });
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
async function signIn(browser) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 1720, height: 1000 } });
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const bootstrap = ensure(await call('/v1/cockpit/bootstrap', { state: { page } }), 200, 'Cockpit bootstrap');
  return { page, csrf: bootstrap.csrf_token };
}
async function makeWorkflow(name, slug, state) {
  const definition = {
    name, slug, input_schema: { type: 'object', required: ['marker'], properties: {
      marker: { type: 'string' }, fail: { type: 'boolean' },
    } },
    steps: [
      { kind: 'transform', id: 'known-output', language: 'javascript',
        expression: 'return { result_markdown: "## Stats fixture result\\n" + input.input.marker, marker: input.input.marker };' },
      { kind: 'transform', id: 'controlled-failure', language: 'javascript',
        expression: 'if (input.input.fail) throw new Error("STATS_FIXTURE_FAILURE"); return input.scope["known-output"].data;' },
    ],
  };
  const draft = ensure(await call('/v1/workflows/drafts', { method: 'POST', body: { definition } }), 201, 'save inert draft');
  const path = '/v1/workflows/' + draft.workflow_id;
  const preview = await get(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  assert.equal(preview.eligible_for_repeated_runs, true);
  const authority = ensure(await call(path + '/execution-authorities', { state, method: 'POST', body: {
    workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from,
    valid_until: preview.suggested_bounds.valid_until, max_runs: 10, activation: { expected_current_version_id: null },
  } }), 201, 'approve the local fixture');
  return { id: draft.workflow_id, version: draft.version_id, authority: authority.id, name, slug };
}

async function detail(id) {
  const path = '/v1/executions/' + id;
  for (let attempt = 0; attempt < 30; attempt++) {
    const run = await get(path);
    if (['succeeded', 'failed', 'aborted', 'timed_out'].includes(run.status)) return run;
    await pause(300);
  }
  throw new Error('Execution was not terminal ' + id);
}
async function run(fixture, marker, fail) {
  const receipt = ensure(await call('/v1/executions', { method: 'POST', body: {
    source: 'saved', workflow_id: fixture.id, input: { marker, fail },
    execution_authority_id: fixture.authority,
  } }), 200, 'start the approved workflow');
  const row = await detail(receipt.execution_id);
  assert.equal(row.status, fail ? 'failed' : 'succeeded', JSON.stringify(row.error));
  assert.equal(row.workflow_version_id, fixture.version);
  assert.equal(row.execution_authority_id, fixture.authority);
  return { id: receipt.execution_id, status: row.status, version: row.workflow_version_id,
    source: row.request_source, started_at: row.started_at, marker };
}

report.cases=[];
let browser,provider;
const save=()=>writeFileSync(out+'/observations.json',JSON.stringify(report,null,2)+'\n');
const screenshot=(page,name)=>page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
async function goal(id,work){
  const row={id,status:'inconclusive'};
  report.cases.push(row);
  try{await work(row);row.status=row.mismatches?.length?'failed':'passed';if(row.status==='failed')process.exitCode=1;}
  catch(e){row.diagnostic=String(e.message).replace(/https?:\/\/\S+/g,'[url]').slice(0,2000);process.exitCode=1;}
  finally{save();}
}
const route=(page,path,filter=()=>true)=>page.waitForResponse(r=>{
  const url=new URL(r.url());return url.pathname===path&&filter(url.searchParams);
},{timeout:12000});
const groups=(path,query)=>get(path+'?'+new URLSearchParams(query));
const total=(group,field)=>group.buckets.reduce((sum,b)=>sum+b[field],0);
try{
  const boot=ensure(await call('/v1/bootstrap/complete',{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP,admin_email:'reporting@example.test',tenant_name:'Synthetic Reporting QA',
    llm_provider:'mock',llm_api_key:'mock'}}),200,'bootstrap');
  key=ensure(await call('/v1/identity/api-keys',{method:'POST',credential:boot.api_key,body:{
    owner_kind:'user',owner_id:boot.user_id,name:'Synthetic reporting operator'}}),201,'operator key').plaintext_key;
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  const state=await signIn(browser),page=state.page;
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:3000}).then(()=>true,()=>false))await skip.click();
  await goal('operations-reconcile-workflow-status-groups-to-run-ids',async row=>{
    const start=new Date(Date.now()-1000).toISOString();
    const north=await makeWorkflow('North dispatch','qa-north-dispatch',state);
    const south=await makeWorkflow('South dispatch','qa-south-dispatch',state);
    const generated=[await run(north,'north-success',false),await run(north,'north-failure',true),await run(south,'south-success',false)];
    row.runs=[];
    for(const f of [north,south]){
      const raw=items(await get('/v1/executions?workflow_id='+f.id));
      for(const run of raw) row.runs.push({id:run.id??run.execution_id,status:run.status,workflow_id:f.id,started_at:run.started_at});
    }
    assert.deepEqual(row.runs.map(r=>r.id).sort(),generated.map(r=>r.id).sort());
    const bounds={from:start,to:new Date(Date.now()+1000).toISOString(),bucket:'minute',tz:'UTC',fill:'none'};
    row.grouped=await groups('/v1/stats/executions',{...bounds,group_by:'workflow_id,status'});
    const expected=Object.fromEntries(row.runs.map(r=>[r.workflow_id+':'+r.status,1]));
    const actual=Object.fromEntries(row.grouped.groups.map(g=>[g.key.workflow_id+':'+g.key.status,total(g,'executions')]));
    assert.deepEqual(actual,expected);
    row.filtered=await groups('/v1/stats/executions',{...bounds,workflow_id:north.id,status:'failed'});
    assert.equal(row.filtered.groups.reduce((sum,g)=>sum+total(g,'executions'),0),1);
    const failure=generated.find(r=>r.status==='failed');
    row.failedStep=(await get('/v1/executions/'+failure.id+'/steps')).items.find(s=>s.status==='failed');
    assert.equal(row.failedStep.step_key,'controlled-failure');
    row.overview=[];
    const [first]=await Promise.all([route(page,'/v1/stats/executions'),page.goto(env.QA_BASE+'/cockpit')]);
    const card=page.getByTestId('operations-figure-runs');
    await card.waitFor();
    const measured=async(response,window)=>{
      const data=await response.json();
      const count=data.groups.reduce((sum,g)=>sum+total(g,'executions'),0);
      const raw=row.runs.filter(r=>Date.parse(r.started_at)>=Date.parse(data.from)&&Date.parse(r.started_at)<Date.parse(data.to));
      const panel=card.locator('..');
      if(raw.length) await panel.getByText(String(raw.length),{exact:true}).first().waitFor();
      else await panel.getByText('None in this window',{exact:true}).first().waitFor();
      const text=await panel.innerText();
      row.overview.push({window,query:Object.fromEntries(new URL(response.url()).searchParams),count,text,runIds:raw.map(r=>r.id)});
      assert.equal(count,raw.length);
      if(raw.length) assert.match(text,new RegExp('(?:^|\\n)'+raw.length+'(?:\\n|$)'));
      else assert.match(text,/None in this window/);
    };
    await measured(first,'24h');
    await screenshot(page,'overview-24h');
    for(const [label,slug] of [['Last week','last-week'],['This week','this-week']]){
      const [switched]=await Promise.all([route(page,'/v1/stats/executions'),page.getByText(label,{exact:true}).first().click()]);
      await measured(switched,slug);
      await screenshot(page,'overview-'+slug);
    }
  });
  await goal('usage-attribute-successful-llm-conversations-and-reopen-exact-thread',async row=>{
    mkdirSync('evidence',{recursive:true});
    provider=spawn(process.execPath,[new URL('../../usage-investigation/provider.mjs',import.meta.url).pathname,'reporting-model-port'],{stdio:'ignore'});
    for(let n=0;n<40&&!existsSync('reporting-model-port');n++)await pause(100);
    const address='http://127.0.0.1:'+readFileSync('reporting-model-port','utf8')+'/v1';
    const settings=[
      ['llm.providers.openai.base_url',address],['llm.providers.openai.api_key','synthetic-offline'],['llm.provider','openai'],
      ['llm.provider?tenant='+boot.tenant_id,'openai'],['llm.model?tenant='+boot.tenant_id,'gpt-4.1-mini'],
      ['llm.api_key?tenant='+boot.tenant_id,'synthetic-offline'],
    ];
    for(const [path,value] of settings)ensure(await call('/v1/settings/'+path,{method:'PUT',body:{value}}),200,path);
    const revision=(await get('/v1/settings')).active_revision;
    for(let n=0;n<40;n++){
      if(readFileSync('engine.log','utf8').split('\n').some(line=>{
        try{const r=JSON.parse(line);return r.action==='revision.applied'&&r.revision===revision;}catch{return false;}
      }))break;
      assert.ok(n<39,'Provider settings did not activate');
      await pause(250);
    }
    const from=new Date(Date.now()-1000).toISOString();
    row.conversations=[];
    for(const [title,marker] of [['Inventory count review','QA-HEAVY-CACHED'],['Dispatch handoff check','QA-LIGHT-NO-CACHE']]){
      const created=ensure(await call('/v1/conversations',{method:'POST',body:{title}}),201,'create conversation');
      const id=created.id??created.conversation?.id;
      const sent=await fetch(env.QA_BASE+'/v1/conversations/'+id+'/messages',{method:'POST',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({message:marker+' Reply briefly without tools.'}),
        signal:AbortSignal.timeout(45000)});
      await sent.text();
      assert.ok(sent.ok,'conversation message HTTP '+sent.status);
      const read=await get('/v1/conversations/'+id);
      assert.ok(JSON.stringify(read.messages).includes('Synthetic finance receipt '+marker));
      row.conversations.push({id,title,marker,assistantResponseVerified:true});
    }
    const query={from,to:new Date(Date.now()+1000).toISOString(),bucket:'minute',tz:'UTC',fill:'none',group_by:'conversation'};
    row.expected='Every request to the fixture model is counted as a call, per usage-and-costs.en.md:11. The persisted turns reopen by conversation ID.';
    row.mismatches=[];
    row.provider=JSON.parse(readFileSync('evidence/provider.json','utf8'));
    row.grouped=await groups('/v1/stats/llm',query);
    for(const convo of row.conversations){
      const g=row.grouped.groups.find(g=>g.key.conversation===convo.id);
      const calls=row.provider.filter(x=>x.marker===convo.marker);
      assert.ok(g&&calls.length);
      const observedCalls=total(g,'calls');
      if(observedCalls!==calls.length) row.mismatches.push({conversation:convo.id, providerRequests:calls.length, usageCalls:observedCalls});
      row.token_totals ??= [];
      row.token_totals.push({conversation:convo.id, observed:g.totals.tokens, providerInput:calls.reduce((n,x)=>n+x.input,0), providerOutput:calls.reduce((n,x)=>n+x.output,0)});
      for(const [meter,provider] of [['prompt','input'],['completion','output'],['cache_read','cached']]){
        assert.equal(g.buckets.reduce((sum,b)=>sum+b.tokens[meter],0),calls.reduce((sum,b)=>sum+(b[provider]??0),0));
      }
    }
    row.readbacks=[];
    for(const conversation of row.conversations){
      await page.goto(env.QA_BASE+'/cockpit/usage');
      await page.getByTestId('usage-tab-breakdown').click();
      await page.getByTestId('usage-grouping-conversation').click();
      const table=page.getByTestId('usage-breakdown');
      const title=name=>table.getByText(name,{exact:true}).filter({visible:true}).first();
      for(const sibling of row.conversations) await title(sibling.title).waitFor();
      row.table=await table.innerText();
      if(!row.readbacks.length) await screenshot(page,'usage-conversation-breakdown');
      await title(conversation.title).click();
      const sheet=page.getByTestId('usage-conversation-sheet');
      await sheet.getByText(conversation.title,{exact:true}).first().waitFor();
      const detail=await sheet.innerText();
      await screenshot(page,'usage-conversation-'+(row.readbacks.length+1));
      await page.getByTestId('usage-conversation-open').click();
      await page.waitForURL(url=>url.pathname.endsWith('/'+conversation.id));
      row.readbacks.push({conversation:conversation.id,title:conversation.title,detail});
    }
  });
}catch(e){report.error=String(e.message).replace(/https?:\/\/\S+/g,'[url]');process.exitCode=1;}
finally{save();await browser?.close();provider?.kill();}
