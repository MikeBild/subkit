import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const env=process.env;
async function request(path,method,body,key){
  const response=await fetch(env.QA_BASE+path,{method,headers:{'content-type':'application/json',...(key&&{authorization:'Bearer '+key})},
    body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  return {http:response.status,data:await response.json()};
}
const boot=await request('/v1/bootstrap/complete','POST',{
  token:env.QA_FIRST_BOOTSTRAP,admin_email:'invitation-admin@example.test',
  tenant_name:'Synthetic First Member QA',llm_provider:'mock',llm_api_key:'mock',
});
assert.equal(boot.http,200);
for (const [limit,value] of Object.entries({
  tenant_per_month: 10000, principal_per_minute: 250,
  peer_per_minute: 500, tenant_per_minute: 500, global_per_minute: 1000,
})) {
  const result=await request('/v1/settings/server.hosted_rate_limit.'+limit,'PUT',{value},boot.data.api_key);
  assert.equal(result.http,200,limit+' '+result.data.code);
}
const write=await request('/v1/settings/auth.hosted.enabled','PUT',{value:true},boot.data.api_key);
assert.equal(write.http,409);
assert.equal(write.data.code,'restart_required');
writeFileSync('invitation-bootstrap.json',JSON.stringify({
  api_key:boot.data.api_key,user_id:boot.data.user_id,tenant_id:boot.data.tenant_id,
}),{mode:0o600});
writeFileSync(env.QA_FIRST_OUTPUT+'/restart-setting.json',JSON.stringify({http:write.http,code:write.data.code})+'\n');
