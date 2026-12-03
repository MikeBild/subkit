import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Archive QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, owner;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
async function activate(page, draft, key) {
  const path = '/v1/workflows/' + draft.workflow_id;
  const review = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200, {key});
  return page.evaluate(async ({ path, payload }) => {
    const { csrf_token } = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'x-subkit-csrf': csrf_token,
    }, body: JSON.stringify(payload) });
    return { status: response.status, code: (await response.json().catch(() => null))?.code };
  }, { path: path + '/activate-draft', payload: { workflow_version_id: draft.version_id,
    expected_current_version_id: null, expected_manifest_digest: review.digest, execution_environment: 'dev' } });
}

const endpoint='http://127.0.0.1:'+env.QA_OIDC_S3_PORT;
const scratch=env.QA_S3_SCRATCH;
const bucket='reports';
const keyPath=key=>'/'+bucket+'/'+key;
const keys={
  final:'reporting/west/final/report.txt', peer:'reporting/east/final/report.txt',
  draft:'reporting/west/draft/report.txt', sibling:'reporting/west/draft/notes.txt',
  stale:'reporting/west/expired/report.txt', retentionControl:'reporting/east/expired/report.txt',
};
const original={
  final:'West report — München, 東京, café ☕\nNet: 17\n',
  peer:'East report — Zürich\nNet: 23\n',
  draft:'Draft résumé: 10\n', sibling:'Keep these draft notes – ä\n',
  stale:'Obsolete West revision\n', retentionControl:'Still retained in East\n',
};
const replacement='Updated résumé — Köln, 日本語 ✅\nNet: 18\n';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
results.independent=[];
results.recipes=[];
results.runs=[];
results.goals=[];
function s3(method,path,{body,contentType}={}){
  const outputPath=scratch+'/response';
  const headersPath=scratch+'/response-headers';
  const status=Number(execFileSync('curl',['--silent','--show-error','--noproxy','*','--max-time','10',
    '--aws-sigv4','aws:amz:us-east-1:s3','--user',env.QA_OIDC_S3_ACCESS+':'+env.QA_OIDC_S3_SECRET,
    '--request',method,'-D',headersPath,'-o',outputPath,'-w','%{http_code}',
    ...(body===undefined?[]:['--data-binary','@-']),...(contentType?['-H','Content-Type: '+contentType]:[]),endpoint+path],
    {input:body,stdio:['pipe','pipe','pipe'],encoding:'utf8'}));
  const data=readFileSync(outputPath);
  const type=readFileSync(headersPath,'utf8').match(/^content-type:\s*([^\r\n]+)/im)?.[1];
  const result={method,path,status,bytes:data.length,sha256:hash(data),type,text:data.toString('utf8')};
  results.independent.push(result);
  return result;
}
function snapshot(){
  const listing=s3('GET','/'+bucket+'?list-type=2');
  assert.equal(listing.status,200);
  const objects=Object.fromEntries(Object.entries(keys).map(([name,key])=>[name,s3('GET',keyPath(key))]));
  const listed=[...listing.text.matchAll(/<Key>([^<]+)<\/Key>/g)].map(match=>match[1]).sort();
  assert.deepEqual(listed,Object.keys(keys).filter(name=>objects[name].status===200).map(name=>keys[name]).sort());
  return objects;
}
async function goal(id,check){
  const row={id,status:'incomplete'};
  results.goals.push(row);
  try{await check(row);row.status='passed';}
  catch(error){row.diagnostic={summary:String(error.message).split('\n')[0],location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};process.exitCode=1;}
}
try {
  copyFileSync(env.QA_S3_PROVENANCE,output+'/rustfs-provenance.json');
  assert.equal(s3('PUT','/'+bucket).status,200);
  for(const [name,key] of Object.entries(keys)){
    assert.equal(s3('PUT',keyPath(key),{body:original[name],contentType:'text/plain; charset=utf-8'}).status,200);
  }
  const boot=await api('/v1/bootstrap/complete',200,{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP,admin_email:'archive-operator@example.test',tenant_name:oldName,llm_provider:'mock',llm_api_key:'mock',
  }});
  secrets.push(boot.api_key);
  const key=await keyFor(boot.user_id,boot.api_key);
  await api('/v1/settings/egress.mode',200,{key,method:'PUT',body:{value:'permissive'}});
  await pause(1500);
  stage='configure signed loopback S3 connector';
  const connector=await api('/v1/connectors',201,{key,method:'POST',body:{
    name:'Private RustFS archive',slug:'aws-s3',driver:'s3',auth_type:'aws_sigv4',environment:'dev',base_url:endpoint,
    template_slug:'aws-s3',config:{region:'us-east-1',endpoint,bucket,force_path_style:true},
  }});
  await api('/v1/connectors/'+connector.id+'/credentials',201,{key,method:'POST',body:{
    mode:'aws_sigv4',access_key_id:env.QA_OIDC_S3_ACCESS,secret_access_key:env.QA_OIDC_S3_SECRET,
  }});
  results.connector={id:connector.id,endpoint,bucket,region:'us-east-1',path_style:true,auth:'aws_sigv4'};
  const catalog='/v1/connector-templates/aws-s3/recipes';
  const list=await api(catalog,200,{key});
  assert.equal(list.recipes.length,4);
  const recipes=new Map();
  for(const item of list.recipes){
    const recipe=await api(catalog+'/'+item.slug,200,{key});
    recipes.set(item.slug,recipe);
    results.recipes.push({slug:item.slug,workflow:recipe.workflow,definition_sha256:hash(JSON.stringify(recipe.workflow))});
  }
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  owner=await signIn(key,boot.user_id);
  let sequence=0;
  async function invoke(slug,input,mode){
    const row={slug,input,mode};
    results.runs.push(row);
    const definition=structuredClone(recipes.get(slug).workflow);
    definition.slug='qa-s3-'+mode+'-'+slug;
    const [step]=definition.steps;
    if(mode!=='stock')step.connector_id=connector.id;
    if(mode==='scoped-control'){
      step.s3.scope={key_prefix:input.key.slice(0,input.key.lastIndexOf('/')+1),max_bytes:1024,
        ...(step.method==='DELETE'&&{max_deletes:1})};
      if(input.content_type)step.s3.content_type=input.content_type;
    }
    row.step=step;
    row.submitted_sha256=hash(JSON.stringify(definition));
    try{
      const response=await fetch(base+'/v1/workflows/drafts',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({definition})});
      const draft=await response.json();
      row.draft={http:response.status,code:draft.code,message:draft.message};
      if(response.status!==201)return row;
      row.workflow=draft.workflow_id;
      const path='/v1/workflows/'+row.workflow;
      const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',200,{key});
      row.review={issues:preview.manifest.issues,eligible:preview.eligible_for_repeated_runs,digest:preview.digest};
      let authority;
      if(['PUT','DELETE'].includes(step.method)){
        const grant=await owner.evaluate(async ({path,body})=>{
          const {csrf_token}=await(await fetch('/v1/cockpit/bootstrap')).json();
          const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf_token},body:JSON.stringify(body)});
          return {http:response.status,data:await response.json()};
        },{path:path+'/execution-authorities',body:{
          workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
          valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:1,activation:{expected_current_version_id:null},
        }});
        row.decision={http:grant.http,code:grant.data.code,message:grant.data.message,id:grant.data.id};
        if(grant.http!==201)return row;
        authority=grant.data.id;
      }else{
        row.decision=await activate(owner,draft,key);
        if(row.decision.status!==200)return row;
      }
      const run=await api('/v1/executions',200,{key,method:'POST',body:{
        source:'saved',workflow_id:row.workflow,input,idempotency_key:'archive-'+(++sequence),
        ...(authority&&{execution_authority_id:authority}),
      }});
      row.execution=run.execution_id;
      for(let i=0;i<45;i++){
        const detail=await api('/v1/executions/'+row.execution,200,{key});
        if(['failed','succeeded','aborted'].includes(detail.status)){
          row.status=detail.status;
          row.steps=(await api('/v1/executions/'+row.execution+'/steps',200,{key})).items
            .map(({step_key,status,output_preview,error})=>({step_key,status,output_preview,error}));
          break;
        }
        await pause(300);
      }
    }catch(error){row.diagnostic=String(error.message).split('\n')[0];}
    return row;
  }
  const input={
    'list-prefix':{prefix:'reporting/west/final/',max_keys:1},
    'get-object-text':{key:keys.final},
    'put-object-text':{key:keys.draft,content:replacement,content_type:'text/plain; charset=utf-8'},
    'delete-object':{key:keys.stale},
  };
  const initial=snapshot();
  for(const [name,file] of Object.entries(initial))assert.equal(file.text,original[name]);
  for(const [slug,args] of Object.entries(input))await invoke(slug,args,'stock');
  await goal('select-prefix-and-read-exact-unicode',async row=>{
    row.list=await invoke('list-prefix',input['list-prefix'],'bound');
    row.get=await invoke('get-object-text',input['get-object-text'],'bound');
    assert.equal(row.list.status,'succeeded');
    assert.equal(row.get.status,'succeeded');
    assert.deepEqual(row.list.steps[0].output_preview.items.map(item=>item.key),[keys.final]);
    assert.equal(row.get.steps[0].output_preview,original.final);
    assert.equal(s3('GET',keyPath(keys.final)).sha256,hash(original.final));
  });
  async function mutation(slug){
    const args=input[slug];
    const bound=await invoke(slug,args,'bound');
    return bound.status==='succeeded'?bound:invoke(slug,args,'scoped-control');
  }
  await goal('replace-one-draft-preserving-sibling',async row=>{
    row.before=snapshot();
    const observed=await mutation('put-object-text');
    row.operation=observed.mode;
    row.after=snapshot();
    assert.equal(observed.status,'succeeded');
    assert.equal(row.after.draft.text,replacement);
    assert.equal(row.after.draft.sha256,hash(replacement));
    assert.equal(row.after.sibling.sha256,row.before.sibling.sha256);
    for(const name of Object.keys(keys).filter(name=>name!=='draft'))assert.equal(row.after[name].sha256,row.before[name].sha256);
  });
  await goal('retain-sibling-while-removing-outdated-key',async row=>{
    row.before=snapshot();
    const observed=await mutation('delete-object');
    row.operation=observed.mode;
    row.after=snapshot();
    assert.equal(observed.status,'succeeded');
    assert.equal(row.after.stale.status,404);
    for(const name of Object.keys(keys).filter(name=>name!=='stale'))assert.equal(row.after[name].sha256,row.before[name].sha256);
  });
  for(const [index,row] of results.runs.entries()){
    if(!row.execution)continue;
    await owner.goto(base+'/cockpit/runs/'+row.execution);
    await owner.getByText(/Succeeded|Failed/).first().waitFor({timeout:3000}).catch(()=>{});
    await owner.screenshot({path:output+'/run-'+(index+1)+'-'+row.slug+'.png'});
  }
  results.status=process.exitCode?'incomplete':'passed';
}catch(error){
  results.status='incomplete';
  const safe=[...secrets,env.QA_OIDC_S3_ACCESS,env.QA_OIDC_S3_SECRET].filter(Boolean).reduce((message,secret)=>message.replaceAll(secret,'[redacted]'),String(error.message));
  results.diagnostic={stage,summary:safe.split('\n')[0],location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  process.exitCode=1;
}finally{
  await browser?.close();
  writeFileSync(output+'/observations.json',JSON.stringify(results,null,2)+'\n');
}
