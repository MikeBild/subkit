import http from 'node:http';
import {appendFileSync} from 'node:fs';
import {account,wanted,unrelated,callSid,from,to,other,root} from './fixture.mjs';
const time='Tue, 24 Nov 2026 08:00:00 +0000';
const message=(sid,destination,status,body)=>({sid,account_sid:account,from,to:destination,status,body,date_created:time,direction:'outbound-api'});
const messages=[message(unrelated,other,'failed','Separate fixture'),message(wanted,to,'delivered','Support delivery')];
const calls=[{sid:callSid,to:other,from,status:'completed',date_created:time,account_sid:account}];
const expected='Basic '+Buffer.from(account+':'+process.env.QA_TWILIO_TOKEN).toString('base64');
let sent=0;
http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const path=url.pathname;
  const readback=req.headers['x-qa-readback']==='yes';
  let status=200,result,form=null;
  if(req.headers.authorization!==expected)status=401;
  else if(req.method==='GET'&&path==='/')result={ok:true};
  else if(req.method==='GET'&&path===root+'/Messages.json')result={messages,page:0,page_size:50,next_page_uri:null};
  else if(req.method==='GET'&&path===root+'/Calls.json')result={calls,page:0,page_size:50,next_page_uri:null};
  else if(req.method==='GET'&&path===root+'/Balance.json')result={account_sid:account,balance:'37.42',currency:'EUR'};
  else if(req.method==='GET'&&path.startsWith(root+'/Messages/')){
    result=messages.find(row=>path===root+'/Messages/'+row.sid+'.json');
    if(!result)status=404;
  }else if(req.method==='POST'&&path===root+'/Messages.json'){
    let payload=''; for await(const chunk of req)payload+=chunk;
    form=[...new URLSearchParams(payload).entries()];
    const fields=Object.fromEntries(form);
    if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')||
      form.length!==3||fields.From!==from||fields.To!==to||!fields.Body)status=400;
    else{
      result=message('SM'+String(++sent).padStart(32,'0'),fields.To,'queued',fields.Body);
      messages.push(result);
      status=201;
    }
  }else status=404;
  appendFileSync('evidence/twilio-http.jsonl',JSON.stringify({surface:readback?'readback':'engine',method:req.method,path,
    query:Object.fromEntries(url.searchParams),status,form,sid:status===201?result.sid:null})+'\n');
  res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(result??{code:status===400?21211:status,message:'Synthetic Twilio receiver refusal'}));
}).listen(Number(process.argv[2]),'127.0.0.1');
