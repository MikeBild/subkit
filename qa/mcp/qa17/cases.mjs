import assert from 'node:assert/strict';
export const ids=['integration-connector-search-by-url-path','integration-connector-search-rejects-overlong-query-and-recovers','integration-description-source-human-filters-authored-connector'];
export const expected=[
 'HTTP q with a keyword present only in the target URL lists exactly the target, the peer URL keyword exactly the peer, and MCP get_connector returns the target URL.',
 'HTTP q of 201 characters returns 400 bad_request, 200 characters is not refused, the corrected q lists exactly the target, and MCP list_connectors keeps target and peer.',
 'description_source=human lists the authored connector as human, description_source=llm excludes it, and MCP get_connector returns the authored description.',
];
const keys=page=>page.items.map(row=>row.id);
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  assert.ok(a.ids.length>0&&a.ids.every(id=>typeof id==='string'&&id.length>0));
  assert.equal(new Set(a.ids).size,a.ids.length);
  const [target,peer]=a.ids;
  if(index===0) {
   assert.deepEqual(keys(a.target),[target],'URL keyword must select only the target');
   assert.deepEqual(keys(a.peer),[peer],'peer URL keyword must select only the peer');
   assert.equal(a.detail.id,target);assert.equal(a.detail.base_url,a.base_url);
  } else if(index===1) {
   assert.equal(a.rejected.status,400,'201-character query must be refused');
   assert.equal(a.rejected.result?.code,'bad_request');
   assert.equal(a.boundary.status,200,'200-character query is within the documented limit');
   assert.deepEqual(keys(a.recovered),[target],'corrected query must return the target');
   assert.deepEqual(keys(a.mcp).sort(),[...a.ids].sort());
  } else {
   assert.deepEqual(a.human.items.map(row=>[row.id,row.description_source]),[[target,'human']]);
   assert.deepEqual(keys(a.generated),[],'LLM provenance must exclude the authored description');
   assert.equal(a.detail.id,target);assert.equal(a.detail.description,a.description);
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected Engine HTTP (independent reader, administrator writer) and MCP (member) ports.
export async function exercise(index,{request,mcp}) {
 const actual={ids:[]};
 const category='qa17-'+index;
 const seed=async(slug,extra={})=>request('/v1/connectors',{method:'POST',writer:true,body:{slug,name:slug,category,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test/'+slug,...extra}});
 const params=extra=>'/v1/connectors?'+new URLSearchParams({category,...extra});
 const list=extra=>request(params(extra));
 try {
  if(index===0) {
   actual.base_url='https://supplier.example.test/polar-observatory';
   actual.ids.push((await seed('qa17-address-target',{base_url:actual.base_url})).id);
   actual.ids.push((await seed('qa17-address-peer',{base_url:'https://supplier.example.test/rain-gauge'})).id);
   actual.target=await list({q:'polar-observatory'});
   actual.peer=await list({q:'rain-gauge'});
   actual.detail=(await mcp('get_connector',{id:actual.ids[0]})).connector;
  } else if(index===1) {
   const keyword='qa17-query-target';
   actual.ids.push((await seed(keyword)).id,(await seed('qa17-query-peer')).id);
   actual.rejected=await request(params({q:keyword.padEnd(201,'x')}),{raw:true});
   actual.boundary=await request(params({q:keyword.padEnd(200,'x')}),{raw:true});
   actual.recovered=await list({q:keyword});
   actual.mcp=await mcp('list_connectors',{category});
  } else {
   actual.description='Synthetic integration description entered by a user';
   actual.ids.push((await seed('qa17-authored-provenance',{description:actual.description})).id);
   actual.human=await list({description_source:'human'});
   actual.generated=await list({description_source:'llm'});
   actual.detail=(await mcp('get_connector',{id:actual.ids[0]})).connector;
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
