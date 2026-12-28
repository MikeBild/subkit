import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {germanTextLines} from '../../apps/engine/scripts/audit/german-text.ts';
import {exercise,expected,ids,readPrincipals,restartCase} from '../chat-composer/qa14503/cases.mjs';

const suite='launcher-qa14503-chat-composer';
// In-memory Engine HTTP that follows the documented routes: a person stages into a personal composer tray
// (a system account gets 403 person_required), the tray lists newest first and keeps a file for 24 hours,
// claim links the waiting files to a chat, file bytes download, and a conversation compacts into a summary
// message while new turns keep persisting. Each fault breaks one documented behaviour.
function engine(fault) {
 let next=0,pid=100,clock=Date.now();
 const uuid=()=>'00000000-0000-4000-8000-'+String(++next).padStart(12,'0');
 let tray=[];const files=new Map(),chats=new Map();
 const json=(status,body)=>({status,body});
 const error=(status,code)=>json(status,{code,message:code});
 const wire=file=>({id:file.id,filename:file.filename,content_type:file.content_type});
 const entry=item=>({id:item.id,file:wire(item.file),staged_at:item.staged_at,expires_at:item.expires_at});
 const turn=(chat,message)=>{chat.messages.push({id:uuid(),role:'user',parts:[{type:'text',text:message}]});if(fault!=='no-answer') chat.messages.push({id:uuid(),role:'assistant',parts:[{type:'text',text:'Acknowledged: '+message}]});};
 const restart=async()=>{
  const previousPid=pid;
  if(fault!=='no-restart') pid+=1;
  if(fault==='restart-loses-pending') tray=[];
  if(fault==='restart-new-expiry') tray=tray.map(item=>({...item,expires_at:new Date(clock+90000000).toISOString()}));
  if(fault==='restart-new-file') tray=tray.map(item=>({...item,file:{...item.file,id:'fid_'+uuid()}}));
  if(fault==='restart-fails') throw new Error('the Engine did not answer /ready');
  return {previousPid,measurementPid:pid};
 };
 const call=async(path,{as,method='GET',body,binary}={})=>{
  clock+=10;
  if(path==='/v1/chat/composer/attachments'&&method==='POST') {
   if(as==='system') {
    if(fault==='denied-creates-file') {const id='fid_'+uuid();files.set(id,{id,filename:body.filename,content_type:body.content_type,bytes:Buffer.from(body.content_base64,'base64')});}
    if(fault!=='system-staged') return error(403,fault==='wrong-code'?'forbidden':'person_required');
   }
   const bytes=Buffer.from(body.content_base64,'base64');
   const file={id:'fid_'+uuid(),filename:body.filename,content_type:body.content_type,bytes:fault==='bytes-changed'?Buffer.concat([bytes,Buffer.from('!')]):bytes};
   files.set(file.id,file);
   const item={id:uuid(),file,staged_at:new Date(clock).toISOString(),expires_at:new Date(clock+(fault==='expired'?-1000:86400000)).toISOString()};
   if(fault==='member-two-entries'&&as!=='system') tray.unshift({...item,id:uuid()});
   if(fault==='oldest-first') tray.push(item); else if(fault==='fourth-last'&&tray.length===3) tray.push(item); else tray.unshift(item);
   if(fault==='reorders'&&tray.length===4) [tray[1],tray[2]]=[tray[2],tray[1]];
   return json(201,entry(item));
  }
  if(path==='/v1/chat/composer/attachments'&&method==='GET') return json(200,{items:(fault==='drops-one'&&tray.length===3?tray.slice(0,2):tray).map(entry)});
  if(path==='/v1/chat/composer/attachments/claim'&&method==='POST') {
   if(fault==='claim-refused') return error(404,'not_found');
   const chat=chats.get(body.conversation_id);
   const taken=(body.ids??tray.map(item=>item.id)).map(id=>tray.find(item=>item.id===id));
   if(!chat||taken.some(item=>!item)) return error(404,'not_found');
   tray=tray.filter(item=>!taken.includes(item));
   chat.attachments.push(...taken.map(item=>item.file));
   return json(200,{attachments:taken.map(item=>wire(item.file))});
  }
  if(path==='/v1/files'&&method==='GET') return json(200,{items:[...files.values()].map(wire)});
  const content=path.match(/^\/v1\/files\/([^/]+)\/content$/);
  if(content&&method==='GET') {
   const file=files.get(decodeURIComponent(content[1]));
   if(!file) return error(404,'not_found');
   if(fault==='download-asks') return error(409,'approval_required');
   return json(200,binary?file.bytes:null);
  }
  if(path==='/v1/conversations'&&method==='POST') {const id=uuid();chats.set(id,{id,title:body.title,messages:[],attachments:[]});return json(201,{conversation:{id,title:body.title}});}
  const thread=path.match(/^\/v1\/conversations\/([^/]+)(\/[a-z]+)?$/);
  const chat=thread&&chats.get(thread[1]);
  if(thread&&!chat) return error(404,'not_found');
  if(thread&&!thread[2]&&method==='GET') return json(200,{conversation:{id:chat.id},messages:chat.messages.map(message=>({...message}))});
  if(thread?.[2]==='/attachments'&&method==='GET') return json(200,{attachments:chat.attachments.map(wire)});
  if(thread?.[2]==='/messages'&&method==='POST') {
   if(fault==='turn-refused'&&chat.messages.some(message=>message.role==='system')) return error(409,'conflict');
   if(!(fault==='turn-lost'&&chat.messages.some(message=>message.role==='system'))) turn(chat,body.message);
   return json(200,{ok:true});
  }
  if(thread?.[2]==='/compact'&&method==='POST') {
   const collapsed=fault==='zero-collapsed'?0:Math.max(0,chat.messages.length-body.keep_last);
   const summary='Compacted '+collapsed+' earlier message(s). Summary: synthetic.';
   if(fault==='drops-latest-exchange') chat.messages=chat.messages.slice(0,-2);
   if(fault!=='summary-not-persisted') chat.messages.push({id:uuid(),role:'system',parts:[{type:'text',text:fault==='summary-differs'?summary+' (stored)':summary}],content:{kind:'compacted',summary:fault==='summary-differs'?summary+' (stored)':summary}});
   return json(200,{conversation:{id:chat.id},summary,messages_collapsed:collapsed});
  }
  throw new Error('unexpected '+method+' '+path);
 };
 return {call,restart};
}

test('cases cover exactly the four QA-14503 journeys with the catalog criteria',()=>{
 expect(ids).toEqual(['chat-composer-member-can-stage-while-system-principal-cannot','chat-composer-recovers-pending-file-after-engine-restart','chat-composer-reopen-files-in-newest-first-order','chat-member-reopen-explicit-compaction-summary']);
 expect(expected).toEqual(ids.map(id=>catalog.journeys.find(entry=>entry.id===id).criteria[0]));
 expect(ids[restartCase]).toBe('chat-composer-recovers-pending-file-after-engine-restart');
});
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe(suite);
  expect(journey.source.path).toBe('qa/chat-composer/qa14503/journey.mjs');
  expect(catalog.suites[suite].kind).toBe('launcher');
  expect(catalog.suites[suite].cases).toContain(id);
  expect(catalog.suites[suite].command).toEqual(['bash','qa/chat-composer/qa14503/local.sh']);
  expect(selectedCases(catalog,suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: the catalog text of ${id} is English`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  for(const field of ['goal','action','expected','readback']) expect(germanTextLines(journey[field])).toEqual([]);
 });
 test(`AC-${index+1}: observed documented behaviour passes`,async()=>{
  const result=await exercise(index,engine());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
  expect(result.expected).toBe(expected[index]);
 });
}
const faults=[
 [0,'system-staged'],[0,'wrong-code'],[0,'denied-creates-file'],[0,'member-two-entries'],[0,'bytes-changed'],[0,'download-asks'],
 [1,'restart-loses-pending'],[1,'restart-new-expiry'],[1,'restart-new-file'],[1,'no-restart'],[1,'restart-fails'],[1,'expired'],[1,'claim-refused'],[1,'bytes-changed'],
 [2,'oldest-first'],[2,'fourth-last'],[2,'reorders'],[2,'drops-one'],
 [3,'zero-collapsed'],[3,'summary-not-persisted'],[3,'summary-differs'],[3,'drops-latest-exchange'],[3,'turn-lost'],[3,'turn-refused'],[3,'no-answer'],
];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,engine(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBe(expected[index]);expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
test('AC-2: the restart happens between the reads before and after it, and the claim names the pending id',async()=>{
 const fixture=engine(),order=[];
 const result=await exercise(restartCase,{
  call:async(path,options={})=>{order.push((options.method??'GET')+' '+path);if(path.endsWith('/claim')) order.push(options.body);return fixture.call(path,options);},
  restart:async()=>{order.push('restart');return fixture.restart();},
 });
 expect(result.status).toBe('passed');
 const at=order.indexOf('restart');
 expect(order.slice(0,at)).toContain('GET /v1/chat/composer/attachments');
 expect(order.slice(at+1)).toContain('GET /v1/chat/composer/attachments');
 expect(order.slice(at+1).find(step=>typeof step==='object')).toEqual({conversation_id:result.actual.chat,ids:[result.actual.staged.id]});
});
test('AC-3: the four files are staged at different times, the fourth after the reopened read',async()=>{
 const fixture=engine(),order=[];
 const result=await exercise(2,{call:async(path,options={})=>{order.push(options.method??'GET');return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 expect(order).toEqual(['GET','POST','POST','POST','GET','POST','GET']);
 expect(new Set(result.actual.writes.map(entry=>entry.staged_at)).size).toBe(3);
});
test('AC-4: the compaction keeps the last message only',async()=>{
 const fixture=engine(),bodies=[];
 const result=await exercise(3,{call:async(path,options={})=>{if(path.endsWith('/compact')) bodies.push(options.body);return fixture.call(path,options);}});
 expect(result.status).toBe('passed');expect(bodies).toEqual([{keep_last:1}]);
});
for(const index of ids.keys()) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{call:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});},restart:async()=>({previousPid:1,measurementPid:2})});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of ids.keys()) test(`AC-${index+1}: a timed-out request blocks`,async()=>{
 const result=await exercise(index,{call:async()=>{throw Object.assign(new Error('timed out'),{name:'TimeoutError'});},restart:async()=>({previousPid:1,measurementPid:2})});
 expect(result.status).toBe('blocked');
});
for(const index of ids.keys()) test(`AC-${index+1}: an unexpected fixture error fails instead of blocking`,async()=>{
 const fixture=engine();
 const result=await exercise(index,{...fixture,call:async(path,options={})=>options.method==='POST'&&path==='/v1/conversations'||options.method==='POST'&&path==='/v1/chat/composer/attachments'&&options.as==='writer'?{status:500,body:{code:'internal'}}:fixture.call(path,options)});
 expect(result.status).toBe('failed');expect(result.diagnostic??result.reason).toMatch(/500/);
});
// Writes go out as the member's writer key or the system account; every read through an independent principal.
for(const index of ids.keys()) test(`AC-${index+1}: every readback runs through an independent principal`,async()=>{
 const fixture=engine(),seen=[];
 const result=await exercise(index,{...fixture,call:async(path,options={})=>{seen.push({method:options.method??'GET',as:options.as});return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 const reads=seen.filter(row=>row.method==='GET'),writes=seen.filter(row=>row.method!=='GET');
 expect(reads.length).toBeGreaterThan(0);expect(writes.length).toBeGreaterThan(0);
 expect(reads.filter(row=>!readPrincipals.includes(row.as))).toEqual([]);
 expect(writes.filter(row=>!['writer','system'].includes(row.as))).toEqual([]);
});
test('AC-1: the system account and the member stage the same file',async()=>{
 const fixture=engine(),stages=[];
 const result=await exercise(0,{call:async(path,options={})=>{if(options.method==='POST'&&path==='/v1/chat/composer/attachments') stages.push(options);return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 expect(stages.map(row=>row.as)).toEqual(['system','writer']);
 expect(stages[0].body).toEqual(stages[1].body);
});
