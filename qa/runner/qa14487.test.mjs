import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,ids,httpPrincipal} from '../mcp/qa14487/cases.mjs';
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 const connectors=new Map();let next=0;
 const label=row=>{
  const text=row.description?.trim()||row.driver+' ('+row.environment+')';
  if(fault==='summary-replaced'&&row.category) return '['+row.category+']';
  if(fault==='category-unlabelled') return text;
  return row.category?'['+row.category+'] '+text:text;
 };
 const reopened=session=>session==='fresh';
 const first=new Map();
 const resources=async session=>{
  const items=[];
  for(const row of connectors.values()) {
   const uri='connector://'+row.id;
   let snapshot={uri,name:row.display_name,title:row.display_name,description:label(row),mimeType:'application/json'};
   if(!first.has(uri)) first.set(uri,snapshot);
   // stale-session: the open session keeps the entry it listed first; stale-fresh: a reopened session does.
   if((fault==='stale-session'&&!reopened(session))||(fault==='stale-fresh'&&reopened(session))) snapshot=first.get(uri);
   // rename-new-uri: the old URI keeps the old title and the new title appears under another URI.
   if(fault==='rename-new-uri'&&row.renamed) items.push({...snapshot,title:row.original},{...snapshot,uri:uri+'-renamed'});
   else items.push(snapshot);
   if(fault==='rename-duplicate'&&row.renamed) items.push({...snapshot});
  }
  return items;
 };
 const templates=async session=>{
  if(fault==='no-template') return [];
  if(fault==='template-without-id') return [{name:'Connector',uriTemplate:'connector://latest',mimeType:'application/json'}];
  return [{name:'Connector',uriTemplate:'connector://{id}',mimeType:'application/json'}];
 };
 const read=async(session,uri)=>{
  const id=uri.slice('connector://'.length),row=connectors.get(id);
  if(!row) throw new Error('resource not found '+uri);
  if(fault==='read-fresh-fails'&&reopened(session)) throw new Error('resource not found '+uri);
  const body={id:fault==='read-other-id'?'other':row.id,name:row.display_name,slug:row.slug};
  return {uri:fault==='read-other-uri'?'connector://other':uri,mimeType:fault==='read-media'?'text/plain':'application/json',text:JSON.stringify(body)};
 };
 const filter=(wanted,channel)=>{
  if(fault==='empty-returns-all'&&channel==='mcp'&&![...connectors.values()].some(row=>row.category===wanted)) return [...connectors.values()];
  if(fault==='http-total-wrong'&&channel==='http'&&![...connectors.values()].some(row=>row.category===wanted)) return {total:1,items:[]};
  if(fault==='control-missing'&&channel==='http') return [];
  return [...connectors.values()].filter(row=>row.category===wanted);
 };
 const page=rows=>Array.isArray(rows)?{items:rows.map(row=>({id:row.id,slug:row.slug})),total:rows.length}:rows;
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture');
  if(options.method==='POST'&&url.pathname==='/v1/connectors') {
   const row={id:'c'+(++next),category:null,description:null,...options.body,display_name:options.body.name};
   connectors.set(row.id,row);return {...row};
  }
  if(url.pathname==='/v1/connectors') return page(filter(url.searchParams.get('category'),'http'));
  if(url.pathname.startsWith('/v1/connectors/')) {
   const id=url.pathname.split('/').pop(),row=connectors.get(id);
   if(options.method==='PATCH') {
    const body={...options.body};
    if(fault==='rename-ignored') delete body.name;
    if(body.name) {row.original=row.display_name;row.display_name=body.name;row.renamed=true;delete body.name;}
    Object.assign(row,body);return row;
   }
   return {...row,id:fault==='http-other-id'?'other':row.id,description:fault==='http-summary-lost'?null:row.description};
  }
  throw new Error('unexpected '+path);
 };
 const mcp=async(name,args)=>{
  if(name==='list_connectors') return page(filter(args.category,'mcp'));
  throw new Error('unexpected tool '+name);
 };
 return {request,mcp,resources,templates,read};
}
test('cases cover exactly the four QA-14487 journeys',()=>expect(ids).toEqual([
 'mcp-connector-picker-keeps-category-with-summary',
 'mcp-connector-picker-reflects-display-name-change',
 'mcp-connector-template-resolves-inventory-uri',
 'mcp-connector-unknown-category-returns-empty-inventory',
]));
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14487-mcp');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/mcp/qa14487/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'summary-replaced'],[0,'category-unlabelled'],[0,'stale-session'],[0,'stale-fresh'],[0,'http-summary-lost'],
 [1,'rename-ignored'],[1,'stale-session'],[1,'stale-fresh'],[1,'rename-new-uri'],[1,'rename-duplicate'],
 [2,'no-template'],[2,'template-without-id'],[2,'read-other-id'],[2,'read-other-uri'],[2,'read-media'],[2,'read-fresh-fails'],[2,'http-other-id'],
 [3,'empty-returns-all'],[3,'http-total-wrong'],[3,'control-missing']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
for(const index of [0,1,2,3]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
// Readbacks go out as the independent member reader; only fixtures are written by the owner.
for(const index of [0,1,2,3]) test(`AC-${index+1}: every HTTP readback runs as the independent member reader`,async()=>{
 const fixture=ports(),reads=[];
 const result=await exercise(index,{...fixture,request:async(path,options={})=>{if(options.as!=='writer') reads.push({path,as:options.as});return fixture.request(path,options);}});
 expect(result.status).toBe('passed');expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(read=>read.as!==httpPrincipal)).toEqual([]);
});
for(const index of [0,1]) test(`AC-${index+1}: the picker is reopened in a fresh MCP session after the edit`,async()=>{
 const fixture=ports(),sessions=[];
 const result=await exercise(index,{...fixture,resources:async session=>{sessions.push(session);return fixture.resources(session);}});
 expect(result.status).toBe('passed');expect(sessions).toEqual(['same','same','fresh']);
});
test('AC-3: the template is resolved in the open and in a fresh MCP session',async()=>{
 const fixture=ports(),sessions=[];
 const result=await exercise(2,{...fixture,read:async(session,uri)=>{sessions.push(session);return fixture.read(session,uri);}});
 expect(result.status).toBe('passed');expect(sessions).toEqual(['same','fresh']);
});
