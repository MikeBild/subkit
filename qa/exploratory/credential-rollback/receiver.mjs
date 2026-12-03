import {createServer} from 'node:http';
import {appendFileSync,writeFileSync} from 'node:fs';
const server=createServer((req,res)=>{
  const lane=req.url==='/dev/records'?'dev':req.url==='/prod/records'?'prod':null;
  if(req.method!=='GET'||!lane) return res.writeHead(404).end();
  const observed=['A','B','PROD'].find(k=>req.headers.authorization==='Bearer '+process.env['QA_FIXTURE_'+k])??'other';
  const status=(lane==='dev'&&observed==='A'||lane==='prod'&&observed==='PROD')?200:401;
  appendFileSync(process.argv[3],JSON.stringify({lane,generation:observed,status})+'\n');
  res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify({lane,generation:observed}));
});
server.listen(0,'127.0.0.1',()=>writeFileSync(process.argv[2],String(server.address().port)));
