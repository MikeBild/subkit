import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PIN } from '../../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,QA_HISTORY_OUTPUT:evidence,QA_HISTORY_CLI:cli}=process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
let admin,browser;
async function api(path, expected, { key = admin, body } = {}) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  appendFileSync(evidence + '/http.jsonl', JSON.stringify({at: new Date().toISOString(), method: body ? 'POST' : 'GET',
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

const report={started:new Date().toISOString(),release:PIN.tag,generated:[],pages:[],goals:[]};
const executions='/v1/executions';
const row=x=>({id:x.id,workflow_id:x.workflow_id,status:x.status,created_at:x.created_at,finished_at:x.finished_at});
const order=(a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id);
const ids=rows=>rows.map(x=>x.id);
const shot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png'});
async function publish(name,slug,author){
  const definition={name,slug,input_schema:{type:'object',required:['job','fail'],
    properties:{job:{type:'string'},fail:{type:'boolean'}}},steps:[{id:'validate_order',kind:'transform',
    language:'javascript',expression:"if (input.input.fail) throw new Error('Synthetic order exception: '+input.input.job); return {job:input.input.job};"}]};
  const draft=await api('/v1/workflows/drafts',201,{body:{definition}});
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',200);
  const status=await author.evaluate(async ({path,draft,preview})=>{
    const session=await (await fetch('/v1/cockpit/bootstrap')).json();
    return (await fetch(path+'/activate-draft',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
      body:JSON.stringify({workflow_version_id:draft.version_id,expected_current_version_id:null,execution_environment:'dev',expected_manifest_digest:preview.digest})})).status;
  },{path,draft,preview});
  assert.equal(status,200);
  return {id:draft.workflow_id,version:draft.version_id,name};
}
let operator;
async function generate(workflow,job,fail){
  const result=await api(executions,200,{key:operator,body:{source:'saved',workflow_id:workflow.id,
    input:{job,fail},idempotency_key:'history-'+job}});
  const detail=await api(executions+'/'+result.execution_id,200,{key:operator});
  assert.equal(detail.status,fail?'failed':'succeeded');
  assert.equal(detail.workflow_version_id,workflow.version);
  assert.ok(detail.created_at&&detail.finished_at);
  const measured={...row(detail),job};
  report.generated.push(measured);
  return measured;
}
async function page(workflow,status,limit,cursor){
  const params=new URLSearchParams({workflow_id:workflow,status,limit:String(limit)});
  if(cursor!==undefined)params.set('cursor',cursor);
  const r=await api(executions+'?'+params,200,{key:operator});
  const measurement={readAt:new Date().toISOString(),status,limit,cursor:cursor??null,next:r.next_cursor,total:r.total,items:r.items.map(row)};
  report.pages.push(measurement);
  return measurement;
}
async function goal(id,expected,operation){
  const g={id,expected};report.goals.push(g);
  try{await operation(g);g.result='passed';}catch(error){g.result='inconclusive';g.diagnostic=String(error.message).split('\n').slice(0,12).join('\n');process.exitCode=1;}
}
try{
  const boot=await api('/v1/bootstrap/complete',200,{key:null,body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'reviewer@example.test',tenant_name:'Synthetic Order Support',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  const reviewer=await keyFor(boot.user_id,'History reviewer');
  const invited=await api('/v1/identity/users',201,{body:{email:'analyst@example.test',display_name:'Support analyst',role:'member',invite:{}}});
  operator=(await api('/v1/identity/invites/redeem',200,{key:null,body:{token:invited.invite.plaintext_token}})).api_key;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const author=await signIn(reviewer);
  const primary=await publish('Order validation','order-validation',author);
  const other=await publish('Order validation rehearsal','order-validation-rehearsal',author);
  report.workflows={primary,other};
  for(let i=0;i<26;i++){
    await generate(primary,'case-'+i,true);
    if(i===2||i===16)await generate(primary,'success-'+i,false);
    if(i===6||i===21)await generate(other,'rehearsal-'+i,true);
  }
  const firstSet=report.generated.filter(r=>r.workflow_id===primary.id&&r.status==='failed').sort(order);
  await goal('execution-history-reconstruct-workflow-failures-while-new-run-completes',
    'Follow returned cursors to recover every original failed run once, newest first, across a new matching completion.',async g=>{
    const filter='failed,timed_out';
    const first=await page(primary.id,filter,5);
    const inserted=await generate(primary,'concurrent-completion',true);
    const chain=[first];
    for(let next=first.next;next!==null;){
      assert.ok(typeof next==='string'&&chain.length<12);
      const received=await page(primary.id,filter,5,next);
      chain.push(received);
      next=received.next;
    }
    const fresh=await page(primary.id,filter,5);
    const multi=await page(primary.id,'failed,succeeded',5);
    const wrong=await page(other.id,filter,5);
    const seen=chain.flatMap(c=>c.items);
    g.actual={original:ids(firstSet),seen:ids(seen),totals:chain.map(c=>c.total),inserted:inserted.id,
      freshFirst:fresh.items[0]?.id,freshTotal:fresh.total,multiTotal:multi.total,otherTotal:wrong.total};
    assert.deepEqual(ids(seen),ids(firstSet));
    assert.deepEqual(chain.map(c=>c.total),[26,27,27,27,27,27]);
    assert.equal(fresh.items[0].id,inserted.id);
    assert.equal(fresh.total,27);
    assert.equal(multi.total,29);
    assert.deepEqual(ids(wrong.items),ids(report.generated.filter(r=>r.workflow_id===other.id).sort(order)));
    assert.equal(wrong.total,2);
    const cliOutput=execFileSync(cli,['executions','list','--status',filter,'--limit','2','--json'],{
      encoding:'utf8',env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:operator,NO_UPDATE_CHECK:'1'}});
    const wire=JSON.parse(cliOutput);
    report.cli={scope:'tenant-wide status check, because released CLI has no workflow filter',rows:(wire.items??wire).map(row)};
    assert.deepEqual(ids(report.cli.rows),ids(report.generated.filter(r=>r.status==='failed').sort(order).slice(0,2)));
  });
  await goal('execution-history-reopen-later-failure-after-filter-change',
    'Return to a workflow failure filter and reopen the same older failed step from a later Cockpit page.',async g=>{
    const cockpit=await signIn(operator);
    const target=firstSet.at(-1);
    const filters=(status)=>base+'/cockpit?runs=all&runs_workflow='+primary.id+'&runs_status='+status;
    const events=[];
    cockpit.on('response',async response=>{
      const url=new URL(response.url());
      if(url.pathname!==executions||url.searchParams.get('workflow_id')!==primary.id)return;
      const data=await response.json().catch(()=>null);
      if(data)events.push({status:url.searchParams.get('status'),cursor:url.searchParams.get('cursor'),total:data.total,ids:ids(data.items??[])});
    });
    g.readback={target,events};
    async function openLater(){
      await cockpit.goto(filters('failed'));
      await cockpit.getByTestId('runs-summary').waitFor({timeout:10000});
      const links=cockpit.locator('a[href*="/runs/'+target.id+'"]');
      const more=cockpit.getByRole('button',{name:/load more|show more/i}).first();
      if(await more.waitFor({timeout:5000}).then(()=>true,()=>false))await more.click();
      else await cockpit.locator('body').press('End');
      await links.first().waitFor({timeout:8000});
      await links.first().click();
      await cockpit.waitForURL(url=>url.pathname.endsWith('/'+target.id),{timeout:10000});
      await cockpit.getByTestId('run-detail-step-0').click();
      const technical=cockpit.getByTestId('run-step-technical');
      await technical.getByText('Technical details',{exact:true}).first().click();
      const pane=technical.getByTestId('run-step-error');
      await pane.waitFor({timeout:8000});
      const text=await pane.innerText();
      assert.match(text,/Synthetic order exception: case-0/);
      return text;
    }
    g.readback.firstDetail=await openLater();
    await shot(cockpit,'later-failed-step');
    await Promise.all([
      cockpit.waitForResponse(r=>new URL(r.url()).pathname===executions&&new URL(r.url()).searchParams.get('status')==='succeeded',{timeout:10000}),
      cockpit.goto(filters('succeeded')),
    ]);
    g.readback.secondDetail=await openLater();
    assert.equal(g.readback.firstDetail,g.readback.secondDetail);
    assert.ok(events.some(event=>event.cursor&&event.ids.includes(target.id)));
    await shot(cockpit,'reopened-failed-step');
  });
}catch(error){report.fixtureError=String(error.message).split('\n').slice(0,10).join('\n');process.exitCode=1;}
finally{report.finished=new Date().toISOString();writeFileSync(evidence+'/business-receipt.json',JSON.stringify(report,null,2)+'\n');await browser?.close();}
