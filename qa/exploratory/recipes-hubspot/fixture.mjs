import { createServer } from 'node:http';

const date = '2026-11-23T08:00:00.000Z';
const object = (id, properties) => ({id: String(id), properties, createdAt: date, updatedAt: date, archived: false});
const contacts = [object(501, {email:'existing@example.invalid', firstname:'Existing', lastname:'Contact'})];
const tickets = Array.from({length:101}, (_,i)=>object(1001+i,{
  subject:'Synthetic ticket '+(i+1), hs_pipeline:'support',
  hs_pipeline_stage:[0,100].includes(i)?'open':'closed',
}));
const deals = [
  object(701,{dealname:'Near lost deal',amount:'100',dealstage:'closedlost',closedate:'2026-11-24T08:00:00.000Z',hubspot_owner_id:'801',pipeline:'default'}),
  object(702,{dealname:'Won deal',amount:'300',dealstage:'closedwon',closedate:'2026-11-24T08:00:00.000Z',hubspot_owner_id:'802',pipeline:'default'}),
  object(703,{dealname:'Far lost deal',amount:'400',dealstage:'closedlost',closedate:'2027-04-23T08:00:00.000Z',hubspot_owner_id:'802',pipeline:'default'}),
];
const pipelines=[{id:'default',label:'Sales Pipeline',displayOrder:0,archived:false,stages:[
  {id:'closedlost',label:'Closed Lost',displayOrder:0,metadata:{probability:'0',isClosed:'true'},archived:false},
  {id:'closedwon',label:'Closed Won',displayOrder:1,metadata:{probability:'1',isClosed:'true'},archived:false},
]}];
const owners=[{id:'801',firstName:'Alex',lastName:'Fixture',archived:false},{id:'802',firstName:'Jo',lastName:'Fixture',archived:false}];
const journal=[];
function project(row, selection) {
  if (!selection) return row;
  return {...row,properties:Object.fromEntries(selection.split(',').filter(k=>k in row.properties).map(k=>[k,row.properties[k]]))};
}
createServer(async (req,res)=>{
  const u=new URL(req.url,'http://fixture');
  const {pathname:path,searchParams:q}=u;
  const method=req.method;
  const send=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if (path==='/_state' && method==='GET') return send(200,{contacts,tickets,deals,pipelines,owners,journal});
  let raw='';
  for await (const part of req) raw+=part;
  let body=null;
  try { if(raw) body=JSON.parse(raw); } catch { return send(400,{status:'error',message:'Invalid JSON'}); }
  const event={method,path,query:Object.fromEntries(q),body,
    headers:{authorization:req.headers.authorization?'[redacted]':'absent',content_type:req.headers['content-type']?'[redacted]':'absent'}};
  journal.push(event);
  const reply=(status,data)=>{
    event.status=status;
    if (path==='/crm/v3/objects/deals') event.response=data;
    return send(status,data);
  };
  const fail=(status,message)=>reply(status,{status:'error',message,category:status===400?'VALIDATION_ERROR':'OBJECT_NOT_FOUND'});
  const objects='/crm/v3/objects/';
  function page(rows) {
    const after=q.get('after');
    const start=after===null?0:rows.findIndex(row=>row.id===after)+1;
    const limit=Number(q.get('limit')??10);
    if (!Number.isInteger(limit)||limit<1||limit>100||(after!==null&&start===0)) return fail(400,'Invalid paging input');
    const results=rows.slice(start,start+limit).map(row=>row.properties?project(row,q.get('properties')):row);
    const last=results.at(-1)?.id;
    return reply(200,{results,...(start+results.length<rows.length&&{paging:{next:{after:last,link:path+'?after='+last}}})});
  }
  if (path===objects+'contacts' && method==='POST') {
    const p=body?.properties;
    if (!p || !/^.+@example\.invalid$/.test(p.email)||typeof p.firstname!=='string'||typeof p.lastname!=='string') return fail(400,'Invalid contact properties');
    if(contacts.some(row=>row.properties.email===p.email)) return fail(409,'Contact already exists');
    const row=object(501+contacts.length,p);
    contacts.push(row);
    return reply(201,row);
  }
  if (path===objects+'contacts/search' && method==='POST') {
    const filter=body?.filterGroups?.[0]?.filters?.[0];
    if(filter?.propertyName!=='email'||filter?.operator!=='EQ'||typeof filter.value!=='string') return fail(400,'Expected email EQ filter');
    const rows=contacts.filter(row=>row.properties.email.toLowerCase()===filter.value.toLowerCase());
    return reply(200,{total:rows.length,results:rows.slice(0,body.limit??10)});
  }
  if (path.startsWith(objects+'contacts/') && method==='GET') {
    const id=path.split('/').at(-1);
    const row=contacts.find(item=>q.get('idProperty')==='email'?item.properties.email===id:item.id===id);
    return row?reply(200,project(row,q.get('properties'))):fail(404,'Contact not found');
  }
  if(method==='GET'&&path===objects+'tickets') return page(tickets);
  if(method==='GET'&&path===objects+'deals') return page(deals);
  if(method==='GET'&&path==='/crm/v3/pipelines/deals') return reply(200,{results:pipelines});
  if(method==='GET'&&path==='/crm/v3/owners') return page(owners);
  fail(404,'Unknown fixture route');
}).listen(8081,'0.0.0.0');
