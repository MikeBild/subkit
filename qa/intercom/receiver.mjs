import http from 'node:http';
import {appendFileSync} from 'node:fs';
const now = Math.floor(Date.now() / 1000);
const contacts = [
  {type:'contact',id:'contact-copper',name:'Robin Smith',email:'robin@copper.example.test',role:'lead',created_at:now-86400},
  {type:'contact',id:'contact-cedar',name:'Robin Smith',email:'robin@cedar.example.test',role:'lead',created_at:now-3*86400},
];
const conversations = contacts.map((contact, index) => ({
  type:'conversation', id:index ? 'thread-cedar' : 'thread-copper', updated_at:1764000000-index,
  title:index ? 'Cedar invoice question' : 'Copper account access',
  contacts:{type:'contact.list',contacts:[{type:'contact',id:contact.id}]},
  source:{type:'conversation',body:index ? 'Which invoice is current?' : 'Please help with access.'},
  conversation_parts:{type:'conversation_part.list',conversation_parts:[],total_count:0},
}));
let sweep=0;
http.createServer(async (req,res) => {
  const url=new URL(req.url,'http://127.0.0.1');
  const {pathname}=url;
  const method=req.method;
  const readback=req.headers['x-qa-readback']==='yes';
  let request=null;
  try {
    let raw='';
    for await (const chunk of req) raw+=chunk;
    if(raw) request=JSON.parse(raw);
  } catch { res.writeHead(400).end(); return; }
  let status=200;
  let result;
  const contact=contacts.find((item)=>pathname==='/contacts/'+item.id);
  const thread=conversations.find((item)=>pathname==='/conversations/'+item.id);
  const reply=conversations.find((item)=>pathname==='/conversations/'+item.id+'/reply');
  if(req.headers.authorization!=='Bearer '+process.env.QA_INTERCOM_TOKEN) status=401;
  else if(method==='GET' && (pathname==='/'||pathname==='/me')) {
    result={type:'admin',id:'admin-42',name:'Synthetic Support Agent'};
  } else if(method==='GET' && pathname==='/contacts' && url.searchParams.get('per_page')==='100') {
    const date=new Date((now+sweep++)*1000).toUTCString();
    res.setHeader('Date',date);
    result={type:'list',data:contacts,pages:{type:'pages',page:1,total_pages:1},total_count:contacts.length};
  } else if(method==='POST' && pathname==='/contacts/search' &&
     request?.query?.operator==='AND' && Array.isArray(request.query.value) && !request.query.value.length &&
     request?.sort?.field==='created_at' && request.sort.order==='descending') {
    result={type:'list',data:contacts,pages:{type:'pages',page:1,total_pages:1},total_count:contacts.length};
  } else if(method==='GET' && contact) result=contact;
  else if(method==='POST' && pathname==='/conversations/search' &&
     request?.query?.operator==='AND' && Array.isArray(request.query.value) && !request.query.value.length &&
     request?.sort?.field==='updated_at' && request.sort.order==='descending') {
    result={type:'conversation.list',conversations,pages:{type:'pages',page:1,total_pages:1},total_count:conversations.length};
  } else if(method==='GET' && thread) result=thread;
  else if(method==='POST' && reply && request?.type==='admin' && request?.message_type==='comment' &&
     request?.admin_id==='admin-42' && typeof request.body==='string' && request.body.trim()) {
    const parts=reply.conversation_parts;
    parts.conversation_parts.push({type:'conversation_part',id:'part-'+(parts.total_count+1),part_type:'comment',
      author:{type:'admin',id:request.admin_id},body:'<p>'+request.body+'</p>'});
    parts.total_count++;
    result=reply;
  } else if(method==='POST' && pathname==='/messages') status=422;
  else status=404;
  appendFileSync('evidence/intercom-http.jsonl',JSON.stringify({surface:readback?'readback':'engine',method,pathname,
    query:Object.fromEntries(url.searchParams),...(status===200&&request?{request}:{}),status,date:res.getHeader('Date')??null})+'\n');
  res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(result??{type:'error.list',errors:[{code:String(status)}]}));
}).listen(Number(process.argv[2]),'127.0.0.1');
