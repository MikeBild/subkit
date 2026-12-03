import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';

const receipt = [];
const model = 'gpt-4.1-mini';
const cases = {
  'QA-HEAVY-CACHED': {input:100000,output:40000,cached:25000},
  'QA-LIGHT-NO-CACHE': {input:20000,output:10000,cached:0},
  'QA-UNCACHED-WORKFLOW': {input:15000,output:5000},
  'QA-FAIL-KEY': {status:401,code:'invalid_api_key'},
};
const save=()=>writeFileSync('evidence/provider.json',JSON.stringify(receipt,null,2)+'\n');
const server=createServer(async (req,res)=>{
  const json=(status,value)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));};
  if(req.url==='/v1/models') return json(200,{object:'list',data:[{id:model,object:'model'}]});
  if (req.method!=='POST'||!['/v1/responses','/v1/chat/completions'].includes(req.url)) return json(404,{error:{message:'Unknown fixture route'}});
  let raw='';
  for await(const chunk of req) raw+=chunk;
  const body=JSON.parse(raw);
  const marker=Object.keys(cases).find(name=>raw.includes(name)) ?? 'background';
  const caseMeter=marker!=='background'&&marker!=='QA-UNCACHED-WORKFLOW'&&!body.stream ? {} : cases[marker];
  const {input=0,output=0,cached,status=200,code}=caseMeter ?? {};
  const id='qa-meter-'+(receipt.length+1);
  receipt.push({id,marker,model:body.model,route:req.url,status,code,input,output,cached:cached??null,reportedCachedTokens:cached!==undefined,stream:Boolean(body.stream),at:new Date().toISOString()});
  save();
  if(status!==200) return json(status,{error:{message:'Synthetic provider rejected this fixture call.',type:'invalid_request_error',code}});
  const titles={'QA-HEAVY-CACHED':'Inventory count review','QA-LIGHT-NO-CACHE':'Dispatch handoff check','QA-FAIL-KEY':'Packing exception review'};
  const content=body.stream?'Synthetic finance receipt '+marker:titles[marker]??'Synthetic fixture';
  const epoch=Math.floor(Date.now()/1000);
  const head={id,created:epoch,model:body.model};
  if(req.url==='/v1/responses'){
    const item={id:'msg-'+id,type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:content,annotations:[]}]};
    const response={...head,object:'response',created_at:epoch,status:'completed',output:[item],
      usage:{input_tokens:input,output_tokens:output,total_tokens:input+output,
        ...(cached===undefined?{}:{input_tokens_details:{cached_tokens:cached}}),output_tokens_details:{reasoning_tokens:0}}};
    if(!body.stream)return json(200,response);
    res.writeHead(200,{'content-type':'text/event-stream'});
    const frame=(type,values)=>res.write('data: '+JSON.stringify({type,...values})+'\n\n');
    frame('response.created',{response:{...response,output:[],status:'in_progress'}});
    frame('response.output_item.added',{output_index:0,item:{...item,content:[],status:'in_progress'}});
    frame('response.content_part.added',{item_id:item.id,output_index:0,content_index:0,part:{type:'output_text',text:'',annotations:[]}});
    frame('response.output_text.delta',{item_id:item.id,output_index:0,content_index:0,delta:content});
    frame('response.output_text.done',{item_id:item.id,output_index:0,content_index:0,text:content});
    frame('response.output_item.done',{output_index:0,item});
    frame('response.completed',{response});
    return res.end('data: [DONE]\n\n');
  }
  const usage={prompt_tokens:input,completion_tokens:output,total_tokens:input+output,
    ...(cached===undefined?{}:{prompt_tokens_details:{cached_tokens:cached}})};
  if(!body.stream)return json(200,{...head,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}],usage});
  res.writeHead(200,{'content-type':'text/event-stream'});
  const frame=(choices,more={})=>res.write('data: '+JSON.stringify({...head,object:'chat.completion.chunk',choices,...more})+'\n\n');
  frame([{index:0,delta:{role:'assistant',content},finish_reason:null}]);
  frame([{index:0,delta:{},finish_reason:'stop'}]);
  frame([],{usage});
  res.end('data: [DONE]\n\n');
});
server.listen(0,'127.0.0.1',()=>{
  save();
  writeFileSync(process.argv[2],String(server.address().port));
});
