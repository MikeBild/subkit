import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';

const date = '2026-11-23T08:00:00.000Z';
const object = (id, properties) => ({id: String(id), properties, createdAt: date, updatedAt: date, archived: false});
const contacts = [object(501, {email:'existing@example.invalid', firstname:'Existing', lastname:'Contact'})];
const tickets = Array.from({length:101}, (_,i)=>object(1001+i,{
  subject:'Synthetic ticket '+(i+1), hs_pipeline:'support',
  hs_pipeline_stage:[0,100].includes(i)?'open':'closed',
}));
const now = Date.now();
const inDays = days => new Date(now + days * 86400000).toISOString();
const deals = [
  object(701,{dealname:'Near lost deal',amount:'100',dealstage:'closedlost',closedate:inDays(2),hubspot_owner_id:'801',pipeline:'default'}),
  object(702,{dealname:'Won deal',amount:'300',dealstage:'closedwon',closedate:inDays(2),hubspot_owner_id:'802',pipeline:'default'}),
  object(703,{dealname:'Far lost deal',amount:'400',dealstage:'closedlost',closedate:inDays(30),hubspot_owner_id:'802',pipeline:'default'}),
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
export function fixtureServer() {
  return createServer(handleRequest);
}

async function handleRequest(req,res){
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
    if (path==='/crm/v3/objects/deals' || path==='/crm/v3/objects/deals/search') event.response=data;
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
  if(method==='POST'&&path===objects+'deals/search') {
    const filters = body?.filterGroups?.[0]?.filters;
    const stage = Array.isArray(filters) && filters.find(f=>f?.propertyName==='dealstage');
    const range = Array.isArray(filters) && filters.find(f=>f?.propertyName==='closedate');
    const from = Number(range?.value);
    const until = Number(range?.highValue);
    if (!Array.isArray(body?.filterGroups) || body.filterGroups.length!==1 || filters?.length!==2 ||
        stage?.operator!=='EQ' || typeof stage.value!=='string' || range?.operator!=='BETWEEN' ||
        !/^\d+$/.test(range.value) || !/^\d+$/.test(range.highValue) ||
        !Number.isSafeInteger(from) || !Number.isSafeInteger(until) || from>until ||
        !Array.isArray(body.properties) || !body.properties.every(k=>typeof k==='string'))
      return fail(400,'Expected a stage and a bounded close date');
    const rows = deals.filter(({properties})=>{
      const ms = Date.parse(properties.closedate);
      return properties.dealstage===stage.value && ms>=from && ms<=until;
    });
    const offset = Number(body.after??0);
    const limit = Number(body.limit??10);
    if (!Number.isInteger(offset) || offset<0 || offset>rows.length ||
        !Number.isInteger(limit) || limit<1 || limit>100) return fail(400,'Invalid page');
    const results = rows.slice(offset,offset+limit).map(row=>project(row,body.properties.join(',')));
    const next = offset+results.length;
    return reply(200,{total:rows.length,results,...(next<rows.length && {paging:{next:{after:String(next)}}})});
  }
  if(method==='GET'&&path===objects+'deals') return page(deals);
  if(method==='GET'&&path==='/crm/v3/pipelines/deals') return reply(200,{results:pipelines});
  if(method==='GET'&&path==='/crm/v3/owners') return page(owners);
  fail(404,'Unknown fixture route');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  fixtureServer().listen(8081,'0.0.0.0');
