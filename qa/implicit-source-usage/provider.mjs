import {createServer} from 'node:http';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';

const calls=[];
const record=(value)=>{calls.push(value);writeFileSync('evidence/provider.json',JSON.stringify(calls,null,2)+'\n');};
createServer(async(req,res)=>{
  if (req.method === 'GET' && req.url === '/v1/models') {
    res.setHeader('content-type','application/json');
    return res.end(JSON.stringify({object:'list',data:[{id:'qa-offline',object:'model',created:0,owned_by:'qa'}]}));
  }
  const route=new URL(req.url,'http://127.0.0.1').pathname;
  const responses=route.endsWith('/responses');
  if (req.method !== 'POST' || (!responses && !route.endsWith('/chat/completions'))) {
    record({unexpected_method:req.method});
    res.writeHead(404); return res.end();
  }
  try {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks));
    const {stream}=body;
    const messages=body.messages ?? (Array.isArray(body.input) ? body.input.map(item => {
      if (item.type==='function_call') return {role:'assistant',tool_calls:[{function:{name:item.name}}]};
      if (item.type==='function_call_output') return {role:'tool',content:item.output};
      return item;
    }) : [{role:'user',content:body.input}]);
    const tools=body.tools ?? [];
    const names=tools.map(tool=>tool.function?.name ?? tool.name);
    const latest=messages.at(-1);
    const invoked=messages.findLast(message=>message.tool_calls?.length)?.tool_calls.at(-1).function.name;
    const prompt=messages.filter(message=>message.role==='user').map(message=>JSON.stringify(message.content)).join(' ');
    const gate=/handoff code for the (Alder|Birch) gate/i.exec(prompt)?.[1];
    let tool,args,result='Fixture needs a policy question.';
    const parse=(input,depth=0)=>{
      if(depth>8||input==null)return null;
      if(typeof input==='string'){try{return parse(JSON.parse(input),depth+1);}catch{return null;}}
      if(typeof input!=='object')return null;
      if(Array.isArray(input.hits)||Array.isArray(input.chunks))return input;
      for(const value of Object.values(input)){const found=parse(value,depth+1);if(found)return found;}
      return null;
    };
    if(gate&&latest?.role==='tool'){
      const actual=parse(latest.content);
      if(invoked==='search_knowledge'&&names.includes('read_knowledge')){
        const hit=actual?.hits?.find(item=>item.source_name?.includes(gate));
        if(hit&&/^[a-f0-9-]{36}$/.test(hit.knowledge_source_id)){
          tool='read_knowledge';
          args={knowledge_source_id:hit.knowledge_source_id};
          record({gate,tool:'search_knowledge',hit:true,source_id:hit.knowledge_source_id,found_source_ids:actual.hits.map(item=>item.knowledge_source_id)});
        }
      }else if(invoked==='read_knowledge'){
        const value=actual?.chunks?.map(item=>item.content).join(' ');
        const code=/Handoff code: ([A-Z]+-[0-9a-f]{8})/.exec(value??'')?.[1];
        record({gate,tool:'read_knowledge',read:!!code,source_id:actual?.source?.id});
        if(code)result='The handoff code is '+code+'.';
      }
    }else if(gate&&names.includes('search_knowledge')){
      tool='search_knowledge'; args={query:gate,limit:5};
    }
    record({gate,requested:tool??null,reply_from_read:result.startsWith('The handoff code is '),
      latest_role:latest?.role,previous_tool:invoked,
      knowledge_tools:names.filter(name=>name==='search_knowledge'||name==='read_knowledge')});
    const callId='call_'+tool+'_'+calls.length;
    const toolCall=tool?{id:callId,type:'function',function:{name:tool,arguments:JSON.stringify(args)}}:null;
    const metadata={id:'chatcmpl-qa',created:1,model:body.model};
    const finish=tool?'tool_calls':'stop';
    const usage={prompt_tokens:20,completion_tokens:10,total_tokens:30};
    if (responses) {
      const item=tool
        ? {id:'fc_'+tool,type:'function_call',call_id:callId,name:tool,arguments:JSON.stringify(args),status:'completed'}
        : {id:'msg_qa',type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:stream?result:'OK',annotations:[]}]};
      const response={id:'resp_qa',object:'response',created_at:1,status:'completed',model:body.model,output:[item],
        usage:{input_tokens:20,output_tokens:10,total_tokens:30,input_tokens_details:{cached_tokens:0},output_tokens_details:{reasoning_tokens:0}}};
      if (!stream) {
        res.setHeader('content-type','application/json');
        return res.end(JSON.stringify(response));
      }
      res.writeHead(200,{'content-type':'text/event-stream'});
      const event=(type,payload)=>res.write('data: '+JSON.stringify({type,...payload})+'\n\n');
      event('response.created',{response:{...response,output:[],status:'in_progress'}});
      event('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',...(tool?{arguments:''}:{content:[]})}});
      if (tool) {
        event('response.function_call_arguments.delta',{item_id:item.id,output_index:0,delta:item.arguments});
        event('response.function_call_arguments.done',{item_id:item.id,output_index:0,arguments:item.arguments});
      } else {
        event('response.content_part.added',{item_id:item.id,output_index:0,content_index:0,part:{type:'output_text',text:'',annotations:[]}});
        event('response.output_text.delta',{item_id:item.id,output_index:0,content_index:0,delta:result});
        event('response.output_text.done',{item_id:item.id,output_index:0,content_index:0,text:result});
      }
      event('response.output_item.done',{output_index:0,item});
      event('response.completed',{response});
      return res.end('data: [DONE]\n\n');
    }
    if (!stream) {
      res.setHeader('content-type','application/json');
      return res.end(JSON.stringify({...metadata,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:tool?null:result,...(toolCall?{tool_calls:[toolCall]}:{})},finish_reason:finish}],usage}));
    }
    res.writeHead(200,{'content-type':'text/event-stream'});
    function frame(choice, extras={}) {
      res.write('data: '+JSON.stringify({...metadata,object:'chat.completion.chunk',choices:choice,...extras})+'\n\n');
    }
    frame([{index:0,delta:{role:'assistant',...(toolCall?{tool_calls:[{index:0,...toolCall}]}:{content:result})},finish_reason:null}]);
    frame([{index:0,delta:{},finish_reason:finish}]);
    frame([],{usage});
    res.end('data: [DONE]\n\n');
  } catch (error) {
    record({error:error.name});
    res.writeHead(500,{'content-type':'application/json'}); res.end(JSON.stringify({error:{message:'Offline QA fixture could not interpret provider request'}}));
  }
}).listen(0,'127.0.0.1', function () {
  writeFileSync('evidence/provider.json','[]\n');
  writeFileSync(process.argv[2],String(this.address().port));
});
