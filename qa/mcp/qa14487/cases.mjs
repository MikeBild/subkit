import assert from 'node:assert/strict';
export const ids=[
 'mcp-connector-picker-keeps-category-with-summary',
 'mcp-connector-picker-reflects-display-name-change',
 'mcp-connector-template-resolves-inventory-uri',
 'mcp-connector-unknown-category-returns-empty-inventory',
];
export const category='regional-tools',summary='Replenishment reports for Montréal.',renamed='Service Montréal 東京';
export const expected=[
 'After a category and a summary are saved on a connector, its MCP resources/list entry in the open and in a freshly opened member session names the category and still carries the saved summary verbatim; the independent member reader sees the same category and summary over HTTP.',
 'After a connector display name changes, the member\'s MCP resources/list in the open and in a freshly opened session shows the new title at the same connector:// URI with no second entry; the independent member reader sees the new display name over HTTP.',
 'MCP resources/templates/list advertises a Connector template; expanding it with a saved connector\'s id and reading it in the open and in a freshly opened member session returns that URI with the advertised media type and the existing id; the independent member reader sees the same id over HTTP.',
 'MCP list_connectors and the independent HTTP GET /v1/connectors filtered by a category without connectors both return no items and total 0, while a populated control category returns exactly its connector on both channels.',
];
// The MCP person and the independent HTTP person are two separate workspace members; only fixtures are written by the owner.
export const mcpPrincipal='member',httpPrincipal='reader';
const entry=(list,uri)=>(list??[]).find(item=>item.uri===uri)??null;
const listedIds=page=>(page?.items??[]).map(item=>item.id);
// Pure verdict over the recorded observations.
export function judge(index,a) {
 try {
  if(index===0) {
   assert.equal(a.before.listed,true,'the connector must appear in the picker before the edit');
   assert.ok(!String(a.before.description).includes(category),'the picker must not name a category before one is saved');
   for(const [session,seen] of [['open',a.after],['freshly opened',a.reopened]]) {
    assert.equal(seen.listed,true,'the connector must stay in the '+session+' session\'s picker');
    assert.ok(String(seen.description).includes(category),'the '+session+' session\'s picker entry must name the category');
    assert.ok(String(seen.description).includes(summary),'the '+session+' session\'s picker entry must keep the saved summary');
   }
   assert.deepEqual(a.http,{category,description:summary},'HTTP must show the saved category and summary');
  } else if(index===1) {
   assert.equal(a.before.title,a.original,'the picker must show the original display name before the rename');
   for(const [session,seen] of [['open',a.after],['freshly opened',a.reopened]]) {
    assert.equal(seen.title,renamed,'the '+session+' session\'s picker must show the new display name');
    assert.equal(seen.entries,1,'the '+session+' session\'s picker must list the connector once, at the same URI');
   }
   assert.equal(a.http,renamed,'HTTP must show the new display name');
  } else if(index===2) {
   assert.ok(a.template,'resources/templates/list must advertise a Connector template');
   assert.ok(a.template.includes('{id}'),'the Connector template must take the connector id');
   for(const [session,seen] of [['open',a.read],['freshly opened',a.reopened]]) {
    assert.deepEqual(seen,{uri:a.uri,media:a.media,id:a.id},'the '+session+' session must resolve the template to the saved connector');
   }
   assert.equal(a.http,a.id,'HTTP must show the same connector id');
  } else {
   assert.deepEqual(a.empty,{mcp:{items:[],total:0},http:{items:[],total:0}},'an empty category must return no connectors on both channels');
   assert.deepEqual(a.control,{mcp:[a.id],http:[a.id]},'the populated control category must return exactly its connector on both channels');
  }
  return {status:'passed',expected:expected[index],actual:a};
 } catch(error) {return {status:'failed',expected:expected[index],actual:a,diagnostic:error.message};}
}
// I/O through injected ports: Engine HTTP (as a named principal), MCP tools, the MCP resource picker, templates and reads,
// each in the case's open ('same') or a freshly opened ('fresh') session of the MCP member.
export async function exercise(index,{request,mcp,resources,templates,read}) {
 const actual={};
 const as=httpPrincipal;
 const tag='qa14487-'+index;
 const seed=(slug,extra={})=>request('/v1/connectors',{method:'POST',as:'writer',body:{slug,name:'Synthetic '+slug,driver:'http',environment:'dev',auth_type:'none',base_url:'https://supplier.example.test/'+slug,...extra}});
 try {
  if(index===0) {
   const saved=await seed(tag+'-category-picker'),uri='connector://'+saved.id;
   const look=async session=>{const item=entry(await resources(session),uri);return {listed:Boolean(item),description:item?.description??null};};
   actual.before=await look('same');
   await request('/v1/connectors/'+saved.id,{method:'PATCH',as:'writer',body:{category,description:summary}});
   actual.after=await look('same');
   actual.reopened=await look('fresh');
   const stored=await request('/v1/connectors/'+saved.id,{as});
   actual.http={category:stored.category??null,description:stored.description??null};
  } else if(index===1) {
   const saved=await seed(tag+'-rename-picker'),uri='connector://'+saved.id;
   actual.uri=uri;actual.original='Synthetic '+tag+'-rename-picker';
   const look=async session=>{const list=await resources(session);return {title:entry(list,uri)?.title??null,entries:list.filter(item=>item.uri===uri).length};};
   actual.before=await look('same');
   await request('/v1/connectors/'+saved.id,{method:'PATCH',as:'writer',body:{name:renamed}});
   actual.after=await look('same');
   actual.reopened=await look('fresh');
   const stored=await request('/v1/connectors/'+saved.id,{as});
   actual.http=stored.display_name??stored.name??null;
  } else if(index===2) {
   const saved=await seed(tag+'-template-picker');
   actual.id=saved.id;
   const template=(await templates('same')).find(item=>item.name==='Connector')??null;
   actual.template=template?.uriTemplate??null;actual.media=template?.mimeType??null;
   if(actual.template?.includes('{id}')) {
    actual.uri=actual.template.replace('{id}',saved.id);
    const open=async session=>{const content=await read(session,actual.uri);let id=null;try {id=JSON.parse(content.text).id??null;} catch {}
     return {uri:content.uri??null,media:content.mimeType??null,id};};
    actual.read=await open('same');
    actual.reopened=await open('fresh');
   }
   actual.http=(await request('/v1/connectors/'+saved.id,{as})).id??null;
  } else {
   const known=tag+'-known-catalog',empty=tag+'-empty-catalog';
   actual.id=(await seed(tag+'-known-integration',{category:known})).id;
   const http=filter=>request('/v1/connectors?'+new URLSearchParams({category:filter}),{as});
   const shape=page=>({items:page?.items??null,total:page?.total??null});
   actual.empty={mcp:shape(await mcp('list_connectors',{category:empty})),http:shape(await http(empty))};
   actual.control={mcp:listedIds(await mcp('list_connectors',{category:known})),http:listedIds(await http(known))};
  }
  return judge(index,actual);
 } catch(error) {return {status:error.name==='TimeoutError'||error.cause?.code==='ECONNREFUSED'?'blocked':'failed',expected:expected[index],actual,reason:error.message};}
}
