import {createServer} from 'node:http';
import {appendFileSync} from 'node:fs';
import {baseId,archiveBase,table,archiveTable,obsolete,sibling,formula,matchIds} from './fixture.mjs';

const record=(id,fields)=>({id,createdTime:'2025-01-01T00:00:00.000Z',fields});
const inventory=new Map([
  ...matchIds.map((id,i)=>[id,record(id,{SKU:'STOCK-'+i,Status:'Reorder',Units:i})]),
  [obsolete,record(obsolete,{SKU:'OLD-17',Status:'Obsolete',Units:0})],
  [sibling,record(sibling,{SKU:'KEEP-17',Status:'Active',Units:4})],
]);
const schema=(id,name)=>({id,name,primaryFieldId:'fldInventory00001',fields:[
  {id:'fldInventory00001',name:'SKU',type:'singleLineText'},
  {id:'fldInventory00002',name:'Status',type:'singleLineText'},
  {id:'fldInventory00003',name:'Units',type:'number',options:{precision:0}},
],views:[]});
const tables=new Map([[archiveBase,[schema(archiveTable,'Inventory Archive')]],
  [baseId,[schema(archiveTable,'Inventory Archive'),schema(table,'Inventory')]]]);
const data=new Map([[baseId+'/'+table,inventory],[baseId+'/'+archiveTable,new Map()],[archiveBase+'/'+archiveTable,new Map()]]);
let sequence=1;
const cursor='itrInventory00001/'+matchIds[99];
const error=(type,message)=>({error:{type,message}});
createServer(async (req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const [,version,base,tableId,id]=url.pathname.split('/');
  const authorized=req.headers.authorization==='Bearer '+process.env.QA_AIRTABLE_TOKEN;
  let body=null;
  function send(status,payload){
    appendFileSync('evidence/airtable-http.jsonl',JSON.stringify({
      surface:req.headers['x-qa-readback']==='yes'?'readback':'engine',method:req.method,path:url.pathname,
      query:Object.fromEntries(url.searchParams),authorized,body,status,type:payload.error?.type??null,
      result_ids:payload.records?.map((row)=>row.id)??(payload.id?[payload.id]:[]),offset:payload.offset??null,
    })+'\n');
    res.writeHead(status,{'content-type':'application/json'});
    res.end(JSON.stringify(payload));
  }
  if(!authorized) return send(401,error('AUTHENTICATION_REQUIRED','Bearer authorization required.'));
  if(version!=='v0') return send(404,error('NOT_FOUND','Unknown API path.'));
  try {
    let raw='';
    for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw new Error('oversize');}
    if(raw) body=JSON.parse(raw);
  } catch {return send(400,error('INVALID_REQUEST_BODY','Invalid JSON.'));}
  if(req.method==='GET'&&url.pathname==='/v0/meta/bases'){
    return send(200,{bases:[{id:archiveBase,name:'Warehouse Archive',permissionLevel:'edit'},{id:baseId,name:'Warehouse',permissionLevel:'edit'}]});
  }
  if(req.method==='GET'&&base==='meta'&&tableId==='bases'){
    const parts=url.pathname.split('/');
    if(parts[5]==='tables'&&tables.has(parts[4])) return send(200,{tables:tables.get(parts[4])});
  }
  const records=data.get(base+'/'+tableId);
  if(!records) return send(404,error('NOT_FOUND','Table not found.'));
  if(req.method==='GET'&&!id){
    const filter=url.searchParams.get('filterByFormula');
    if(filter!==null&&filter!==formula) return send(422,error('INVALID_FILTER_BY_FORMULA','Unsupported filter expression.'));
    const start=url.searchParams.get('offset');
    if(start!==null&&start!==cursor) return send(422,error('INVALID_OFFSET','Unknown offset.'));
    const rows=[...records.values()].filter((row)=>!filter||row.fields.Status==='Reorder');
    const index=start?100:0;
    const size=Number(url.searchParams.get('pageSize')??100);
    return send(200,{records:rows.slice(index,index+size),...(rows.length>index+size?{offset:cursor}:{})});
  }
  if(req.method==='POST'&&!id){
    if(!body?.fields||Array.isArray(body.fields)||typeof body.fields!=='object') return send(422,error('INVALID_REQUEST_BODY','Expected fields object.'));
    const created=record('recCreated'+String(sequence++).padStart(7,'0'),body.fields);
    records.set(created.id,created);
    return send(200,created);
  }
  if(!records.has(id)) return send(404,error('NOT_FOUND','Record not found.'));
  if(req.method==='GET') return send(200,records.get(id));
  if(req.method==='PATCH'){
    if(!body?.fields||Array.isArray(body.fields)||typeof body.fields!=='object') return send(422,error('INVALID_REQUEST_BODY','Expected fields object.'));
    Object.assign(records.get(id).fields,body.fields);
    return send(200,records.get(id));
  }
  if(req.method==='DELETE'){
    records.delete(id);
    return send(200,{id,deleted:true});
  }
  return send(405,error('METHOD_NOT_ALLOWED','Unsupported fixture method.'));
}).listen(Number(process.argv[2]),'127.0.0.1');
