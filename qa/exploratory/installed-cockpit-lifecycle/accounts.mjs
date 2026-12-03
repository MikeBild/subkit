import assert from 'node:assert/strict';

export async function member(origin,token,tenantName){
  async function post(path,body,key,status){
    const response=await fetch(origin+path,{method:'POST',headers:{
      'content-type':'application/json',...(key&&{authorization:'Bearer '+key})},
      body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
    const data=await response.json();
    assert.equal(response.status,status,path+' '+(data.code??''));
    return data;
  }
  const owner=await post('/v1/bootstrap/complete',{
    token,admin_email:'pwa-owner@example.test',tenant_name:tenantName,llm_provider:'mock',llm_api_key:'mock',
  },null,200);
  const person=await post('/v1/identity/users',{email:'pwa-member@example.test',display_name:'PWA Member',role:'member',invite:{}},owner.api_key,201);
  const signedIn=await post('/v1/identity/invites/redeem',{token:person.invite.plaintext_token},null,200);
  assert.equal(signedIn.user_id,person.id);
  return {origin,tenantName,tenant:owner.tenant_id,user:person.id,key:signedIn.api_key};
}
