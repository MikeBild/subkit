import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { subjectEngineVersion } from '../subject-version.mjs';

const env=process.env;
const base=env.QA_BASE;
assert.equal(new URL(base).hostname,'127.0.0.1');
const out=env.QA_FIRST_OUTPUT;
const marker=randomUUID().slice(0,8);
const report={release:env.QA_RELEASE_TAG,engine_sha256:env.QA_FIRST_ENGINE_SHA,cli_sha256:env.QA_FIRST_CLI_SHA,
  started:new Date().toISOString(),cases:[]};
const secrets=[env.QA_FIRST_BOOTSTRAP];
let key, current;
const scrub=text=>secrets.filter(Boolean).reduce((value,secret)=>value.replaceAll(secret,'[redacted]'),String(text));
function save(){
  writeFileSync(out+'/business-receipt.json',scrub(JSON.stringify(report,null,2))+'\n');
}
async function http(path,expected,{method='GET',body,credential=key}={}){
  const res=await fetch(base+path,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
    headers:{...(credential?{authorization:'Bearer '+credential}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body&&JSON.stringify(body)});
  const result=await res.json().catch(()=>null);
  current?.http.push({method,path,status:res.status,code:result?.code});
  assert.equal(res.status,expected,method+' '+path+' HTTP '+res.status+' '+(result?.message??''));
  return result;
}
function cli(...args){
  const res=spawnSync(env.QA_FIRST_CLI,args,{encoding:'utf8',timeout:20000,
    env:{PATH:env.PATH,HOME:env.QA_FIRST_CLI_HOME,TZ:'UTC',NO_COLOR:'1',NO_UPDATE_CHECK:'1',
      SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key}});
  current?.cli.push({arguments:args.map(scrub),exit:res.status,stdout:scrub(res.stdout),stderr:scrub(res.stderr)});
  assert.equal(res.status,0,args.slice(0,3).join(' ')+' '+scrub(res.stderr).slice(0,240));
  try{return JSON.parse(res.stdout);}catch{return res.stdout.trim();}
}
async function goal(id,expected,fn){
  current={id,expected,status:'blocked',cli:[],http:[]};
  report.cases.push(current);
  try{await fn(current);current.status='passed';}
  catch(error){current.error=scrub(error.message).slice(0,650);process.exitCode=1;}
  finally{current=null;save();}
}
const account=r=>({id:r.id,name:r.name});
const sub=r=>({id:r.id,event_pattern:r.event_pattern,target_url:r.target_url,active:r.active});
try{
  const bootstrap=await http('/v1/bootstrap/complete',200,{credential:null,method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP,admin_email:'cli-admin@example.test',tenant_name:'Synthetic CLI administration',
    llm_provider:'mock',llm_api_key:'mock'}});
  key=bootstrap.api_key;
  secrets.push(key);
  report.cli_version=cli('--version');
  assert.equal(report.cli_version,subjectEngineVersion(env));
  await goal('cli-admin-provision-named-automation-identity',
    'A new system account appears exactly once in the administrator’s service identity roster. The existing automation identity remains unchanged.',async row=>{
      const path='/v1/identity/system-accounts';
      await http(path,201,{method:'POST',body:{name:'Existing reconciliation '+marker}});
      row.before=(await http(path,200)).items.map(account);
      const created=cli('system-accounts','create','--name','Inventory replenishment '+marker);
      row.after=(await http(path,200)).items.map(account);
      const seen=row.after.filter(item=>item.id===created.id);
      assert.deepEqual(seen,[{id:created.id,name:'Inventory replenishment '+marker}]);
      assert.deepEqual(row.after.filter(item=>item.id!==created.id),row.before);
    });
  await goal('cli-admin-delegate-workflow-inventory-read',
    'A custom reporting role grants workflow read, binds the selected member, and lets that member independently read the known inventory workflow.',async row=>{
      const person=await http('/v1/identity/users',201,{method:'POST',body:{
        email:'inventory-reader@example.test',display_name:'Synthetic inventory reader',role:'member',invite:{}}});
      const {api_key:memberKey}=await http('/v1/identity/invites/redeem',200,{credential:null,method:'POST',body:{token:person.invite.plaintext_token}});
      secrets.push(person.invite.plaintext_token,memberKey);
      const made=await http('/v1/workflows',201,{method:'POST',body:{
        name:'Synthetic inventory catalogue '+marker,slug:'inventory-catalogue-'+marker,
        input_schema:{type:'object'},steps:[{id:'finish',kind:'transform',language:'javascript',expression:'return {};'}]}});
      const workflowId=made.workflow_id??made.id;
      const role=cli('rbac','roles','create','Inventory reporting '+marker,'--description','Read inventory workflow');
      const path='/v1/rbac/roles/'+role.id;
      row.before=await http(path,200);
      assert.deepEqual(row.before.permissions,[]);
      cli('rbac','roles','grant',role.id,'workflow:read');
      cli('rbac','users','assign',person.id,role.id);
      row.after=await http(path,200);
      assert.deepEqual(row.after.permissions,['workflow:read']);
      assert.equal(row.after.member_count,1);
      assert.equal(row.after.id,role.id);
      const fresh=await http('/v1/workflows/'+workflowId,200,{credential:memberKey});
      row.consumer={workflow:workflowId,name:fresh.name,member:person.id};
      assert.equal(fresh.name,'Synthetic inventory catalogue '+marker);
    });
  await goal('cli-admin-retarget-paused-outbound-subscription',
    'An administrator changes only the selected outbound subscription destination while it remains suspended and has no deliveries.',async row=>{
      const s='fixture-'+randomUUID();
      secrets.push(s);
      const endpoint='/v1/subscriptions';
      const other=await http(endpoint,201,{method:'POST',body:{event_pattern:'execution.failed',target_url:'https://unchanged.invalid/receiver',secret:s,active:false}});
      const target=await http(endpoint,201,{method:'POST',body:{event_pattern:'execution.failed',target_url:'https://old.invalid/warehouse',secret:s,active:false}});
      const readback=async()=>Promise.all([target.id,other.id].map(id=>http(endpoint+'/'+id,200).then(sub)));
      row.before=await readback();
      cli('subscriptions','patch',target.id,'--target-url','https://new.invalid/warehouse','--active','false');
      row.after=await readback();
      assert.deepEqual(row.after,[{...row.before[0],target_url:'https://new.invalid/warehouse'},row.before[1]]);
      const deliveries=await http(endpoint+'/'+target.id+'/deliveries',200);
      row.delivery_count=deliveries.items.length;
      assert.equal(row.delivery_count,0);
    });
}catch(error){
  report.blocker=scrub(error.message).slice(0,650);
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  save();
}
