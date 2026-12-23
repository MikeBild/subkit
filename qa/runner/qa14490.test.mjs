import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,ids,httpPrincipal,auditPrincipal,multibyte,csv,sameFile} from '../mcp/qa14490/cases.mjs';
const member='member-1';
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 const files=new Map(),audit=[];let next=0;
 const reopened=session=>session==='fresh';
 const download=(row,source,actor)=>audit.push({action:'file.downloaded',resource_type:'file',resource_id:row.uuid,actor_id:actor,metadata:{request_source:source}});
 const resources=async session=>{
  const items=[];
  for(const row of files.values()) {
   const stale=(fault==='size-stale-fresh'&&reopened(session))||(fault==='size-stale-open'&&!reopened(session));
   const size=fault==='size-characters'||stale?[...row.text].length:Buffer.byteLength(row.text);
   const media=fault==='media-template'||(fault==='media-template-fresh'&&reopened(session))?'application/octet-stream':row.content_type;
   const name=fault==='name-generic'?'File':row.filename;
   const title=fault==='title-missing'?undefined:row.filename;
   if(fault==='picker-hides-fresh'&&reopened(session)) continue;
   items.push({uri:'file://'+row.uuid,name,title,mimeType:media,size});
   if(fault==='browse-audits') download(row,'mcp',member);
  }
  return items;
 };
 const read=async(session,uri)=>{
  const row=[...files.values()].find(item=>sameFile(uri,item.id));
  if(!row) throw new Error('resource not found '+uri);
  if(fault==='read-audit-http') download(row,'http',member);
  else if(fault==='read-audit-other-actor') download(row,'mcp','owner');
  else if(fault==='read-audit-twice') {download(row,'mcp',member);download(row,'mcp',member);}
  else if(fault!=='read-unaudited') download(row,'mcp',member);
  return {uri,mimeType:row.content_type,text:fault==='read-wrong-text'?'':row.text};
 };
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture');
  if(options.method==='POST'&&url.pathname==='/v1/files/inline') {
   const uuid='0000000'+(++next),text=Buffer.from(options.body.content_base64,'base64').toString('utf8');
   const row={id:'fid_'+uuid,uuid,filename:options.body.filename,content_type:options.body.content_type,text};
   files.set(row.id,row);return {id:row.id,filename:row.filename,content_type:row.content_type};
  }
  if(url.pathname==='/v1/audit-log') {
   if(options.as!==auditPrincipal) throw new Error('members cannot read the audit log');
   return {items:audit.filter(item=>item.resource_type===url.searchParams.get('resource_type'))};
  }
  if(url.pathname.startsWith('/v1/files/')) {
   const row=files.get(url.pathname.split('/')[3]);
   return {id:row.id,filename:row.filename,content_type:fault==='http-media-lost'?'application/octet-stream':row.content_type,status:'ready'};
  }
  throw new Error('unexpected '+path);
 };
 const fetchBytes=async(path)=>{
  const row=files.get(path.split('/')[3]);
  const body=Buffer.from(row.text,'utf8');
  return fault==='http-truncated'?body.subarray(0,body.length-1):body;
 };
 return {request,download:fetchBytes,resources,read,member};
}
test('cases cover exactly the three QA-14490 journeys',()=>expect(ids).toEqual([
 'mcp-file-picker-counts-multibyte-content-bytes',
 'mcp-file-picker-presents-upload-media-type',
 'mcp-file-resource-read-records-client-source',
]));
test('the byte-count fixture has more bytes than characters',()=>{
 expect(Buffer.byteLength(multibyte.text)).toBeGreaterThan([...multibyte.text].length);
 expect(csv.content_type).toBe('text/csv');
});
test('a picker URI with the bare UUID and the HTTP fid_ id name the same file',()=>{
 expect(sameFile('file://0000-1','fid_0000-1')).toBe(true);
 expect(sameFile('file://fid_0000-1','fid_0000-1')).toBe(true);
 expect(sameFile('file://0000-2','fid_0000-1')).toBe(false);
 expect(sameFile('connector://0000-1','fid_0000-1')).toBe(false);
});
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14490-mcp');
  expect(journey.source.path).toBe('qa/mcp/qa14490/journey.mjs');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/mcp/qa14490/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'size-characters'],[0,'size-stale-open'],[0,'size-stale-fresh'],[0,'picker-hides-fresh'],[0,'http-truncated'],
 [1,'media-template'],[1,'media-template-fresh'],[1,'name-generic'],[1,'title-missing'],[1,'picker-hides-fresh'],[1,'http-media-lost'],
 [2,'browse-audits'],[2,'read-unaudited'],[2,'read-audit-http'],[2,'read-audit-other-actor'],[2,'read-audit-twice'],[2,'read-wrong-text']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
for(const index of [0,1,2]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
// Readbacks go out as the independent member reader or the auditor; only fixtures are written by the owner.
for(const index of [0,1,2]) test(`AC-${index+1}: every readback runs as an independent person, never as the writer or the MCP member`,async()=>{
 const fixture=ports(),reads=[];
 const result=await exercise(index,{...fixture,
  request:async(path,options={})=>{if(options.as!=='writer') reads.push(options.as);return fixture.request(path,options);},
  download:async(path,options={})=>{reads.push(options.as);return fixture.download(path,options);}});
 expect(result.status).toBe('passed');expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(as=>as!==(index===2?auditPrincipal:httpPrincipal))).toEqual([]);
});
for(const index of [0,1,2]) test(`AC-${index+1}: the picker is browsed in the open and in a fresh MCP session`,async()=>{
 const fixture=ports(),sessions=[];
 const result=await exercise(index,{...fixture,resources:async session=>{sessions.push(session);return fixture.resources(session);}});
 expect(result.status).toBe('passed');expect(sessions).toEqual(['same','fresh']);
});
test('AC-3: the audit is read before and after the MCP read',async()=>{
 const fixture=ports(),order=[];
 const result=await exercise(2,{...fixture,
  request:async(path,options={})=>{if(path.startsWith('/v1/audit-log')) order.push('audit');return fixture.request(path,options);},
  read:async(session,uri)=>{order.push('read:'+session);return fixture.read(session,uri);}});
 expect(result.status).toBe('passed');expect(order).toEqual(['audit','read:same','audit']);
});
