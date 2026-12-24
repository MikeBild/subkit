import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,expected,ids,readers,trials} from '../chat-composer/qa14494/cases.mjs';

// In-memory Engine HTTP that follows the documented composer routes: stage, list (newest first), claim
// with or without ids (a missing id refuses the whole claim with 404), conversation attachments and file
// content. Each fault breaks one documented behaviour.
function engine(fault) {
 let next=0;
 const uuid=()=>'00000000-0000-4000-8000-'+String(++next).padStart(12,'0');
 const tray=[],chats=new Map(),files=new Map();
 const json=(status,body)=>({status,body});
 const error=(status,code)=>json(status,{code,message:code});
 const wire=file=>({id:file.id,filename:file.filename,content_type:file.content_type,size_bytes:file.bytes.length});
 const claim=(body)=>{
  const chat=chats.get(body.conversation_id);
  if(!chat) return error(404,'not_found');
  const taken=body.ids?body.ids.map(id=>tray.find(entry=>entry.id===id)):[...tray];
  if(taken.some(entry=>!entry)) return fault==='refusal-links'?(chat.push(...files.values()),error(404,'not_found')):error(404,'not_found');
  let linked=taken;
  if(fault==='bulk-takes-one'&&!body.ids) linked=taken.slice(0,1);
  if(fault==='bulk-sibling'&&!body.ids) {const other=[...chats.values()].find(list=>list!==chat);other.push(...linked.map(e=>e.file));}
  for(const entry of linked) {
   if(fault==='keeps-pending') continue;
   tray.splice(tray.indexOf(entry),1);
  }
  chat.push(...linked.map(entry=>entry.file));
  return json(200,{attachments:linked.map(entry=>wire(entry.file))});
 };
 let inflight=0;
 const call=async(path,{method='GET',body,binary}={})=>{
  if(path==='/v1/conversations'&&method==='POST') {const id=uuid();chats.set(id,[]);return json(201,{conversation:{id}});}
  if(path==='/v1/chat/composer/attachments'&&method==='POST') {
   if(!body.filename||!body.content_base64) return error(400,'bad_request');
   const bytes=Buffer.from(body.content_base64,'base64');
   const file={id:'fid_'+uuid(),filename:body.filename,content_type:body.content_type,bytes:fault==='bytes-changed'?Buffer.concat([bytes,Buffer.from('!')]):bytes};
   files.set(file.id,file);
   const entry={id:uuid(),file,staged_at:new Date(Date.now()+next).toISOString()};
   tray.unshift(entry);
   return json(201,{id:entry.id,file:wire(file),staged_at:entry.staged_at,expires_at:entry.staged_at});
  }
  if(path==='/v1/chat/composer/attachments'&&method==='GET') return json(200,{items:tray.map(entry=>({id:entry.id,file:wire(entry.file),staged_at:entry.staged_at}))});
  if(path==='/v1/chat/composer/attachments/claim'&&method==='POST') {
   // A racy Engine checks the tray, yields, then links: two overlapping claims both see the file waiting.
   if(body.ids&&fault==='race-double') {
    const waiting=body.ids.every(id=>tray.some(entry=>entry.id===id));
    const entries=body.ids.map(id=>tray.find(entry=>entry.id===id));
    await new Promise(resolve=>setTimeout(resolve,0));
    if(!waiting) return error(404,'not_found');
    for(const entry of entries) if(tray.includes(entry)) tray.splice(tray.indexOf(entry),1);
    chats.get(body.conversation_id).push(...entries.map(entry=>entry.file));
    return json(200,{attachments:entries.map(entry=>wire(entry.file))});
   }
   // An Engine whose overlapping claims refuse each other: the file stays waiting, linked nowhere.
   if(body.ids&&fault==='race-both-refused') {
    inflight++;
    await new Promise(resolve=>setTimeout(resolve,0));
    const crowded=inflight>1;
    await new Promise(resolve=>setTimeout(resolve,0));
    inflight--;
    if(crowded) return error(404,'not_found');
   }
   if(fault==='loser-500'&&body.ids&&!body.ids.every(id=>tray.some(entry=>entry.id===id))) return error(500,'internal');
   if(fault==='loser-409'&&body.ids&&!body.ids.every(id=>tray.some(entry=>entry.id===id))) return error(409,'conflict');
   return claim(body);
  }
  const links=path.match(/^\/v1\/conversations\/([^/]+)\/attachments$/);
  if(links&&method==='GET') {
   const chat=chats.get(links[1]);
   if(!chat) return error(404,'not_found');
   const listed=fault==='renamed'?chat.map(file=>({...wire(file),filename:'renamed.txt'})):chat.map(wire);
   return json(200,{attachments:listed});
  }
  const content=path.match(/^\/v1\/files\/([^/]+)\/content$/);
  if(content&&method==='GET') {
   const file=files.get(content[1]);
   if(!file) return error(404,'not_found');
   return {status:200,body:binary?Buffer.from(file.bytes):null};
  }
  throw new Error('unexpected '+method+' '+path);
 };
 return {call};
}

test('cases cover exactly the two QA-14494 journeys with the catalog criteria',()=>{
 expect(ids).toEqual(['chat-composer-claim-entire-tray-without-selection','chat-composer-concurrent-claim-keeps-single-destination']);
 expect(expected).toEqual(ids.map(id=>catalog.journeys.find(entry=>entry.id===id).criteria[0]));
});
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14494-chat-composer');
  expect(journey.source.path).toBe('qa/chat-composer/qa14494/journey.mjs');
  expect(catalog.suites[journey.suite].kind).toBe('launcher');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/chat-composer/qa14494/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed documented behaviour passes`,async()=>{
  const result=await exercise(index,engine());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
  expect(result.expected).toBe(expected[index]);
 });
}
const faults=[[0,'bulk-takes-one'],[0,'bulk-sibling'],[0,'keeps-pending'],[0,'bytes-changed'],[0,'renamed'],
 [1,'race-double'],[1,'race-both-refused'],[1,'loser-500'],[1,'loser-409'],[1,'refusal-links'],[1,'keeps-pending'],[1,'bytes-changed']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,engine(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBe(expected[index]);expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
test('AC-1: the claim sends no ids and the sibling chat stays empty',async()=>{
 const fixture=engine(),claims=[];
 const result=await exercise(0,{call:async(path,options={})=>{if(path.endsWith('/claim')) claims.push(options.body);return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 expect(claims).toHaveLength(1);expect(claims[0]).not.toHaveProperty('ids');
 expect(result.actual.destination).toHaveLength(3);expect(result.actual.sibling).toEqual([]);
});
test('AC-2: both claims of a trial are in flight at the same time, from two credentials',async()=>{
 const fixture=engine(),order=[];let open=0,overlap=0;
 const result=await exercise(1,{call:async(path,options={})=>{
  if(!path.endsWith('/claim')) return fixture.call(path,options);
  open++;overlap=Math.max(overlap,open);order.push(options.as);
  await new Promise(resolve=>setTimeout(resolve,1));
  try {return await fixture.call(path,options);} finally {open--;}
 }});
 expect(result.status).toBe('passed');expect(overlap).toBe(2);
 expect(new Set(order)).toEqual(new Set(['writer','rival']));
 expect(result.actual.trials).toHaveLength(trials);
 for(const row of result.actual.trials) expect(row.replies.map(reply=>reply.http).sort()).toEqual([200,404]);
});
for(const index of [0,1]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{call:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of [0,1]) test(`AC-${index+1}: a timed-out request blocks`,async()=>{
 const result=await exercise(index,{call:async()=>{throw Object.assign(new Error('timed out'),{name:'TimeoutError'});}});
 expect(result.status).toBe('blocked');
});
for(const index of [0,1]) test(`AC-${index+1}: an unexpected fixture error fails instead of blocking`,async()=>{
 const fixture=engine();
 const result=await exercise(index,{call:async(path,options={})=>options.method==='POST'&&path==='/v1/chat/composer/attachments'?{status:500,body:{code:'internal'}}:fixture.call(path,options)});
 expect(result.status).toBe('failed');expect(result.reason).toMatch(/HTTP 500/);
});
// Writes go out as the writer or the rival; every read as the independent reader.
for(const index of [0,1]) test(`AC-${index+1}: every readback runs as the independent ${readers[index]}`,async()=>{
 const fixture=engine(),seen=[];
 const result=await exercise(index,{call:async(path,options={})=>{seen.push({method:options.method??'GET',as:options.as});return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 const reads=seen.filter(row=>row.method==='GET'),writes=seen.filter(row=>row.method!=='GET');
 expect(reads.length).toBeGreaterThan(0);expect(writes.length).toBeGreaterThan(0);
 expect(reads.filter(row=>row.as!==readers[index])).toEqual([]);
 expect(writes.filter(row=>!['writer','rival'].includes(row.as))).toEqual([]);
 expect(readers[index]).not.toBe('writer');
});
