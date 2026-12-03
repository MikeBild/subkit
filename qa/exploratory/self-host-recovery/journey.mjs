import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const stage=process.argv[2];
const evidence=runtime+'/evidence';
const fixturePath=runtime+'/fixture.json';
const observed={stage,checks:[]};
const hash=value=>createHash('sha256').update(value).digest('hex');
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

const first='Warehouse handoff v1\nCafé: keep the pallet count.\n';
const second='Warehouse handoff v2\nCafé: recount sealed totes.\n';
const later='Warehouse handoff v3\nPost-backup control.\n';
const label='Recovery dock handoff';
const sourceTitle='Recovery dock reference';
const filePath = fid => '/v1/files/'+fid;

function cli(key,args,{input}={}) {
  const home=runtime+'/profile-'+stage;
  mkdirSync(home,{recursive:true,mode:0o700});
  try {
    return execFileSync(runtime+'/subkit-linux-x64',args,{
      env:{...process.env,HOME:home,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_COLOR:'1',NO_UPDATE_CHECK:'1'},
      input,stdio:['pipe','pipe','pipe'],timeout:30000,
    });
  } catch(err) {
    throw new Error('CLI '+args.slice(0,2).join(' ')+' exited '+(err.status??'without an exit code'));
  }
}
const cliJson=(key,args,options)=>JSON.parse(cli(key,args,options));

function mark(goal,expected,actual) {
  observed.checks.push({goal,expected,actual});
}

async function fileVersion(key,id,version) {
  const response=await fetch(base+filePath(id)+'/versions/'+version+'/content',{
    headers:{authorization:'Bearer '+key},signal:AbortSignal.timeout(15000),
  });
  return {status:response.status,sha256:response.ok?hash(Buffer.from(await response.arrayBuffer())):null};
}

async function linkedSource(key,id) {
  const usage=(await request(filePath(id)+'/usage',{key,expected:200})).json;
  return usage;
}

try {
  if(stage==='seed') {
    const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
      token:bootstrapToken,admin_email:'restore-admin@subkit-qa.example',tenant_name:'Synthetic recovery QA',llm_provider:'mock',llm_api_key:'mock',
    }})).json;
    admin=boot.api_key;
    const member=await createUser('restore-reader@subkit-qa.example','member');
    const reader=await issueKey(member.id,'Recovery reader');
    const curator=await issueKey(boot.user_id,'Recovery admin');
    const workflow=(await request('/v1/workflows/drafts',{method:'POST',expected:201,key:curator,body:{
      definition:{name:label,slug:'recovery-dock-handoff',steps:[{id:'count',kind:'transform',language:'javascript',expression:'return 42;'}]},
    }})).json;
    const source=(await request('/v1/knowledge-sources/inline',{method:'POST',expected:201,key:curator,body:{
      name:sourceTitle,content:'# Recovery dock reference\n\nCafé handoff requires two counts.\n',
    }})).json;
    const firstPath=runtime+'/handoff-v1.txt';
    const secondPath=runtime+'/handoff-v2.txt';
    writeFileSync(firstPath,first);
    writeFileSync(secondPath,second);
    const file=cliJson(curator,['files','upload',firstPath,'--link-to','knowledge_source:'+source.id,'--json']);
    const replaced=cliJson(curator,['files','replace',file.id,secondPath,'--json']);
    assert.equal(replaced.id,file.id);
    const token='synthetic-'+randomBytes(20).toString('hex');
    const vault=cliJson(curator,['vault','add','recovery-dock-check','--env','dev','--json'],{input:token+'\n'});
    const baseline=(await request('/v1/workflows/'+workflow.workflow_id+'/draft',{key:reader,expected:200})).json;
    const fixture={curator,reader,token,workflow:workflow.workflow_id,workflowDefinition:baseline.definition,source:source.id,file:file.id,vault:vault.id};
    writeFileSync(fixturePath,JSON.stringify(fixture),{mode:0o600});
    const sourceUsage=await linkedSource(reader,file.id);
    const versions=cliJson(reader,['files','versions',file.id,'--json']).items;
    mark('before backup','The source fixture contains the workflow, source, linked file with v1 and v2, and encrypted vault value.',
      {workflow:fixture.workflow,source:fixture.source,file:fixture.file,vault:fixture.vault,versions:versions.map(v=>[v.version,v.current]),usage:sourceUsage});
    assert.ok(JSON.stringify(sourceUsage).includes(source.id));
    assert.deepEqual(versions.map(v=>v.version).sort(),[1,2]);
    assert.equal(hash(cli(reader,['files','download',file.id,'--output','-'])),hash(second));
  } else {
    const fixture=JSON.parse(readFileSync(fixturePath,'utf8'));
    if(stage==='after-backup') {
      const path=runtime+'/handoff-v3.txt';
      writeFileSync(path,later);
      const readCurrent=()=>hash(cli(fixture.reader,['files','download',fixture.file,'--output','-']));
      if (readCurrent()!==hash(later)) cliJson(fixture.curator,['files','replace',fixture.file,path,'--json']);
      const versionList=cliJson(fixture.reader,['files','versions',fixture.file,'--json']).items;
      const current=versionList.find(v=>v.current);
      assert.equal(current.version,3);
      assert.equal(readCurrent(),hash(later));
      mark('source changes after backup','A later source revision provides a point-in-time restore control.',{version:current.version,sha256:hash(later)});
    } else if(stage==='target' || stage==='source-final') {
      const workflow=(await request('/v1/workflows/'+fixture.workflow+'/draft',{key:fixture.reader,expected:200})).json;
      const source=(await request('/v1/knowledge-sources/'+fixture.source+'/content',{key:fixture.reader,expected:200})).json;
      const usage=await linkedSource(fixture.reader,fixture.file);
      const versions=cliJson(fixture.reader,['files','versions',fixture.file,'--json']).items;
      const actual=hash(cli(fixture.reader,['files','download',fixture.file,'--output','-']));
      const earlier=await fileVersion(fixture.reader,fixture.file,1);
      const v3=await fileVersion(fixture.reader,fixture.file,3);
      const matched=cli(fixture.curator,['vault','reveal',fixture.vault,'--field','token','--yes']).toString().trim()===fixture.token;
      mark('admin encrypted-value recovery','The released CLI opens the exact synthetic Vault value using the preserved master key.',{matchesOriginal:matched});
      mark('consumer workflow and linked source','The existing member can read the original draft and the file still refers to the same source.',
        {workflow:workflow.definition?.name,sourceText:source.documents[0].content,usage,sourceId:fixture.source});
      mark('consumer file history and point in time','Current and historical bytes match the selected installation.',
        {versions:versions.map(v=>[v.version,v.current]),expectedCurrentSha256:hash(stage==='target'?second:later),actualCurrentSha256:actual,
          earlier,expectedEarlierSha256:hash(first),postBackupVersionStatus:v3.status});
      assert.equal(matched,true);
      assert.equal(workflow.definition.name,label);
      assert.deepEqual(workflow.definition,fixture.workflowDefinition);
      assert.match(source.documents[0].content,/Café handoff requires two counts/);
      assert.ok(JSON.stringify(usage).includes(fixture.source));
      assert.equal(actual,hash(stage==='target'?second:later));
      assert.deepEqual(earlier,{status:200,sha256:hash(first)});
      assert.equal(v3.status,stage==='target'?404:200);

      if(stage==='target') {
        browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
        const page=await cockpit(browser,fixture.reader);
        await page.goto(base+'/cockpit/workflows/'+fixture.workflow);
        await page.getByRole('link',{name:label,exact:true}).or(page.getByText(label,{exact:true})).first().waitFor({timeout:15000});
        await page.screenshot({path:evidence+'/recovered-workflows.png'});
        mark('fresh target sign-in','An existing consumer signs in to the restored Cockpit using a fresh browser session.',{restoredWorkflowVisible:true});
        cliJson(fixture.curator,['files','restore',fixture.file,'1','--json']);
        const current=cliJson(fixture.reader,['files','versions',fixture.file,'--json']).items.find(v=>v.current);
        const targetNow=hash(cli(fixture.reader,['files','download',fixture.file,'--output','-']));
        const kept=await fileVersion(fixture.reader,fixture.file,2);
        mark('restore earlier file version after full restore','Making v1 current creates v3 on the target and retains v2.',
          {newVersion:current.version,currentSha256:targetNow,previousV2:kept});
        assert.equal(current.version,3);
        assert.equal(targetNow,hash(first));
        assert.deepEqual(kept,{status:200,sha256:hash(second)});
      }
    } else {
      throw new Error('Unknown journey stage');
    }
  }
  observed.result='passed';
} catch(error) {
  observed.result='failed';
  observed.error=String(error.message).split('\n').slice(0,8).join('\n');
  process.exitCode=1;
} finally {
  await browser?.close();
  writeFileSync(evidence+'/'+stage+'.json',JSON.stringify(observed,null,2)+'\n');
}
