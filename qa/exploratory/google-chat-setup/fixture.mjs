import {createServer} from 'node:http';

const proof='synthetic-chat-qa-bearer-value';
const journal=[];
let enabled=false;
const spaces=[{name:'spaces/QA_LOCAL',displayName:'Synthetic room',spaceType:'SPACE'}];
createServer((req,res)=>{
  const path=new URL(req.url,'http://fixture').pathname;
  const send=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if(path==='/_state'&&req.method==='GET')return send(200,{enabled,spaces,journal});
  if(path==='/_enable'&&req.method==='POST'){enabled=true;return send(200,{enabled});}
  const authenticated=req.headers.authorization==='Bearer '+proof;
  const status=req.method!=='GET'||path!=='/v1/spaces'?404:!authenticated?401:!enabled?403:200;
  const body=status===200?{spaces}:status===403?{error:{code:403,status:'PERMISSION_DENIED',
    message:'Chat API has not been used in the synthetic project before or it is disabled.',
    errors:[{domain:'usageLimits',reason:'accessNotConfigured'}]}}:
    {error:{code:status,message:status===401?'Authentication required':'Unknown fixture route'}};
  journal.push({method:req.method,path,authenticated,status,response:body});
  return send(status,body);
}).listen(8081,'0.0.0.0');
