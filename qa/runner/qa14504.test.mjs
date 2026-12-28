import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {germanTextLines} from '../../apps/engine/scripts/audit/german-text.ts';
import {exercise,expected,ids,readers} from '../chat-attachments/qa14504/cases.mjs';

const suite='launcher-qa14504-chat-attachments';
// In-memory Engine HTTP that follows the documented conversation attachment routes: create a chat, link
// a new file (201 with a unique slug per chat, `name`, `name-2`, …), list the chat's links, unlink one
// slug (204, 404 not_found when it is not linked) and download a stored file's bytes. Each fault breaks
// one documented behaviour.
function engine(fault) {
 let next=0;
 const uuid=()=>'00000000-0000-4000-8000-'+String(++next).padStart(12,'0');
 const chats=new Map(),files=new Map();
 const json=(status,body)=>({status,body});
 const error=(status,code)=>json(status,{code,message:code});
 const wire=(file,slug)=>({id:file.id,filename:file.filename,content_type:file.content_type,size_bytes:file.bytes.length,slug});
 const slugFor=(links,filename)=>{
  const stem=filename.replace(/\.[^.]+$/,'').toLowerCase();
  if(fault==='shared-slug') return stem;
  let slug=stem;
  for(let n=2;links.some(link=>link.slug===slug);n++) slug=stem+'-'+n;
  return slug;
 };
 const call=async(path,{method='GET',body,binary}={})=>{
  if(path==='/v1/conversations'&&method==='POST') {const id=uuid();chats.set(id,[]);return json(201,{conversation:{id}});}
  const attachments=path.match(/^\/v1\/conversations\/([^/]+)\/attachments$/);
  if(attachments) {
   const links=chats.get(attachments[1]);
   if(!links) return error(404,'not_found');
   if(method==='POST') {
    if(!body.filename||!body.content_base64) return error(400,'bad_input');
    const file={id:'fid_'+uuid(),filename:fault==='renamed'&&links.length?'dispatch (1).txt':body.filename,content_type:body.content_type,bytes:Buffer.from(body.content_base64,'base64')};
    files.set(file.id,file);
    const link={file,slug:slugFor(links,file.filename)};
    links.push(link);
    if(fault==='control-linked') for(const [id,other] of chats) if(other!==links&&!other.length&&id!==attachments[1]) other.push({file,slug:link.slug});
    return json(201,wire(file,link.slug));
   }
   if(method==='GET') {
    const listed=links.map(link=>wire(link.file,fault==='slug-renumbered'&&links.length===1?'dispatch':link.slug));
    return json(200,{attachments:listed});
   }
  }
  const one=path.match(/^\/v1\/conversations\/([^/]+)\/attachments\/([^/]+)$/);
  if(one&&method==='DELETE') {
   const links=chats.get(one[1]);
   const slug=decodeURIComponent(one[2]);
   if(fault==='prefix-unlink') {
    const before=links.length;
    for(let at=links.length-1;at>=0;at--) if(links[at].slug.startsWith(slug)) links.splice(at,1);
    return before===links.length?error(404,'not_found'):json(204,null);
   }
   const at=links.findIndex(link=>link.slug===slug);
   if(at<0) {
    if(fault==='replay-unlinks-sibling'&&links.length) {links.splice(0,1);return json(204,null);}
    if(fault==='replay-204') return json(204,null);
    if(fault==='replay-500') return error(500,'internal');
    return error(404,'not_found');
   }
   if(fault==='unlink-ignored') return json(204,null);
   const [removed]=links.splice(at,1);
   if(fault==='deletes-file') files.delete(removed.file.id);
   if(fault==='unlink-200') return json(200,null);
   return json(204,null);
  }
  const content=path.match(/^\/v1\/files\/([^/]+)\/content$/);
  if(content&&method==='GET') {
   const file=files.get(decodeURIComponent(content[1]));
   if(!file) return error(404,'not_found');
   if(fault==='download-asks') return error(409,'approval_required');
   const bytes=fault==='bytes-changed'?Buffer.concat([file.bytes,Buffer.from('!')]):file.bytes;
   return binary?json(200,bytes):json(200,null);
  }
  throw new Error('unexpected '+method+' '+path);
 };
 return {call};
}

test('cases cover exactly the QA-14504 journey with the catalog criterion',()=>{
 expect(ids).toEqual(['chat-member-unlinks-only-selected-same-name-attachment']);
 expect(expected).toEqual(ids.map(id=>catalog.journeys.find(entry=>entry.id===id).criteria[0]));
});
for(const [index,id] of ids.entries()) {
 test(`AC-1: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe(suite);
  expect(journey.source.path).toBe('qa/chat-attachments/qa14504/journey.mjs');
  expect(catalog.suites[suite].kind).toBe('launcher');
  expect(catalog.suites[suite].cases).toEqual(ids);
  expect(catalog.suites[suite].command).toEqual(['bash','qa/chat-attachments/qa14504/local.sh']);
  expect(catalog.suites[suite].subjects).toContain('main');
  expect(selectedCases(catalog,suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-1: the catalog text of ${id} is English`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  for(const field of ['goal','action','expected','readback']) expect(germanTextLines(journey[field])).toEqual([]);
 });
 test(`AC-1: observed documented behaviour passes`,async()=>{
  const result=await exercise(index,engine());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
  expect(result.expected).toBe(expected[index]);
 });
}
const faults=['shared-slug','renamed','control-linked','slug-renumbered','prefix-unlink','replay-unlinks-sibling','replay-204',
 'replay-500','unlink-ignored','deletes-file','unlink-200','download-asks','bytes-changed'];
for(const fault of faults) test(`AC-1: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(0,engine(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBe(expected[0]);expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
test('AC-1: the unlink targets the selected slug of two same-name links, and the repeat targets it again',async()=>{
 const fixture=engine(),deletes=[];
 const result=await exercise(0,{call:async(path,options={})=>{if(options.method==='DELETE') deletes.push(path);return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 expect(result.actual.before).toHaveLength(2);
 expect(new Set(result.actual.before.map(link=>link.filename))).toEqual(new Set(['dispatch.txt']));
 expect(deletes).toHaveLength(2);expect(deletes[0]).toBe(deletes[1]);
 expect(deletes[0].endsWith('/attachments/'+encodeURIComponent(result.actual.selected.slug))).toBe(true);
 expect(result.actual.selected.slug).not.toBe(result.actual.sibling.slug);
});
test('AC-1: the stored bytes of both files are downloaded after the unlink',async()=>{
 const fixture=engine(),order=[];
 const result=await exercise(0,{call:async(path,options={})=>{order.push((options.method??'GET')+' '+path);return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 const firstDelete=order.findIndex(row=>row.startsWith('DELETE '));
 const downloads=order.map((row,at)=>[row,at]).filter(([row])=>row.endsWith('/content'));
 expect(downloads).toHaveLength(2);
 for(const [,at] of downloads) expect(at).toBeGreaterThan(firstDelete);
});
test('AC-1: unreachable Engine blocks',async()=>{
 const result=await exercise(0,{call:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
test('AC-1: a timed-out request blocks',async()=>{
 const result=await exercise(0,{call:async()=>{throw Object.assign(new Error('timed out'),{name:'TimeoutError'});}});
 expect(result.status).toBe('blocked');
});
test('AC-1: an unexpected fixture error fails instead of blocking',async()=>{
 const fixture=engine();
 const result=await exercise(0,{call:async(path,options={})=>options.method==='POST'&&path.endsWith('/attachments')?{status:500,body:{code:'internal'}}:fixture.call(path,options)});
 expect(result.status).toBe('failed');expect(result.reason).toMatch(/HTTP 500/);
});
// Writes go out as the writer; every read as the independent reader.
test('AC-1: every readback runs as the independent reader',async()=>{
 const fixture=engine(),seen=[];
 const result=await exercise(0,{call:async(path,options={})=>{seen.push({method:options.method??'GET',as:options.as});return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 const reads=seen.filter(row=>row.method==='GET'),writes=seen.filter(row=>row.method!=='GET');
 expect(reads.length).toBeGreaterThan(0);expect(writes.length).toBeGreaterThan(0);
 expect(reads.filter(row=>row.as!==readers[0])).toEqual([]);
 expect(writes.filter(row=>row.as!=='writer')).toEqual([]);
 expect(readers[0]).not.toBe('writer');
});
