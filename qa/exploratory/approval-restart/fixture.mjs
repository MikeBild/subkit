import {createServer} from 'node:http';
const effects=[];
createServer(async(req,res)=>{
  const send=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if(req.method==='GET'&&req.url==='/effects')return send(200,{effects});
  if(req.method!=='POST'||!['/handoff/control','/handoff/restart'].includes(req.url))return send(404,{error:'unknown route'});
  let raw='';
  for await(const part of req)raw+=part;
  let body;
  try{body=JSON.parse(raw);}catch{return send(400,{error:'invalid JSON'});}
  if(body.handoff!==req.url.split('/').at(-1))return send(400,{error:'unexpected handoff'});
  const effect={id:'effect-'+(effects.length+1),path:req.url,body};
  effects.push(effect);
  return send(201,effect);
}).listen(8081,'0.0.0.0');
