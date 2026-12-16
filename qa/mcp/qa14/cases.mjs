import assert from 'node:assert/strict';
export const ids=['integration-connector-invalid-environment-filter-recovers','integration-connector-name-order-ignores-case','integration-connector-offset-past-last-retains-filtered-total'];
export const expected=['Invalid environment returns 400 bad_request; corrected filter and MCP detail retain the seeded connector.','Case-insensitive ascending and descending HTTP lists retain exactly the seeded MCP membership.','Filtered HTTP pages, including beyond the end, retain total 2 and reconcile with MCP membership.'];
const keys=page=>page.items.map(row=>row.id);
export function judge(index,a) {
 try {
  assert.ok(a.ids.every(id=>typeof id==='string'&&id.length>0));
  assert.equal(new Set(a.ids).size,a.ids.length);
  if(index===0) {
   assert.equal(a.rejected.status,400);assert.equal(a.rejected.result.code,'bad_request');
   for(const page of [a.before,a.after]) {assert.deepEqual(keys(page),a.ids);assert.equal(page.total,1);}
   assert.equal(a.detail.id,a.ids[0]);assert.equal(a.detail.environment,'dev');
  } else {
   assert.deepEqual(keys(a.mcp).sort(),[...a.ids].sort());
   if(index===1) {
    assert.deepEqual(keys(a.asc),a.ids);assert.deepEqual(keys(a.desc),[...a.ids].reverse());
    assert.equal(a.asc.total,2);assert.equal(a.desc.total,2);
   } else {
    assert.deepEqual(a.pages.map(keys),[[a.ids[0]],[a.ids[1]],[],[]]);
    for(const page of a.pages) assert.equal(page.total,2);
   }
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
export async function exercise(index,{request,mcp}) {
 const actual={ids:[]};
 const category='qa14-'+index;
 const seed=async(slug,extra={})=>request('/v1/connectors',{method:'POST',writer:true,body:{slug,name:slug,category,driver:'http',auth_type:'none',environment:'dev',base_url:'https://supplier.example.test/'+slug,...extra}});
 const list=params=>request('/v1/connectors?'+new URLSearchParams({category,...params}));
 try {
  if(index===0) {
   actual.ids.push((await seed('qa14-recovery')).id);
   await seed('qa14-recovery-control',{environment:'prod'});
   actual.before=await list({environment:'dev'});
   actual.rejected=await request('/v1/connectors?'+new URLSearchParams({category,environment:'stage'}),{raw:true});
   actual.after=await list({environment:'dev'});
   actual.detail=(await mcp('get_connector',{id:actual.ids[0]})).connector;
  } else {
   actual.ids.push((await seed('qa14-'+index+'-alpha',{name:'alpha Station'})).id,(await seed('qa14-'+index+'-zulu',{name:'Zulu Station'})).id);
   await seed('qa14-'+index+'-control',{category:category+'-excluded'});
   if(index===1) {
    actual.asc=await list({sort:'name',order:'asc'});actual.desc=await list({sort:'name',order:'desc'});
   } else {
    actual.pages=[];
    for(const offset of [0,1,2,99]) actual.pages.push(await list({sort:'name',order:'asc',limit:'1',offset:String(offset)}));
   }
   actual.mcp=await mcp('list_connectors',{category});
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
