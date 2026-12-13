import {createServer} from 'node:http';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
const readJsonOr = (path, fallback) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch (error) { if (error?.code === 'ENOENT') return fallback; throw error; } };

const original = 'QA_TOTAL=5. Calculation: 2+3=5.';
const calls = [];
const requested = new Set();
const received = [];
const tally = (tool, streaming, scenario, creationContext) => {
  calls.push({tool, streaming, ...(scenario&&{scenario}), ...creationContext});
  writeFileSync('evidence/provider.json', JSON.stringify(calls,null,2)+'\n');
};
createServer(async (req,res) => {
  // The offline Cockpit suite also uses this listener as its HTTP proxy.
  // Serve only requests addressed to this fixture; never forward a request.
  if (!req.url.startsWith('/')) {
    const origin = 'http://127.0.0.1:' + req.socket.localPort;
    if (!URL.canParse(req.url) || new URL(req.url).origin !== origin) {
      res.writeHead(403);
      return res.end();
    }
    const local = new URL(req.url);
    req.url = local.pathname + local.search;
  }
  if (req.method === 'GET' && ['/qa-environment/test','/qa-environment/live'].includes(req.url)) {
    received.push({method:req.method,path:req.url});
    writeFileSync('evidence/environment-sink.json',JSON.stringify(received,null,2)+'\n');
    res.setHeader('content-type','application/json');
    return res.end(JSON.stringify({environment:req.url.split('/').at(-1)}));
  }
  const target = new URL(req.url,'http://127.0.0.1');
  if (req.method === 'GET' && target.pathname === '/qa-sku-validation') {
    const sku=target.searchParams.get('sku');
    const accepted=sku==='R-204';
    const receipt={sku,status:accepted?200:422,code:accepted?'SKU_VALIDATED':'SKU_MISSING',field:'sku'};
    received.push(receipt);
    writeFileSync('evidence/delivery.json',JSON.stringify(received,null,2)+'\n');
    res.writeHead(receipt.status,{'content-type':'application/json'});
    return res.end(JSON.stringify(receipt));
  }
  if (req.method === 'GET' && target.pathname === '/qa-stop-checkpoint') {
    const label=target.searchParams.get('label');
    received.push({label,status:200});
    writeFileSync('evidence/delivery.json',JSON.stringify(received,null,2)+'\n');
    res.writeHead(200,{'content-type':'application/json'});
    return res.end(JSON.stringify({label,count:7}));
  }
  if (req.method === 'GET' && req.url === '/qa-receiver') {
    res.setHeader('content-type','application/json');
    return res.end(JSON.stringify(received));
  }
  if (req.method === 'POST' && req.url === '/qa-receiver/notice') {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks));
    if (!['QA-ALLOW-74','QA-DECLINE-74','QA-DRIVER-75'].includes(body.reference)) {
      res.writeHead(400); return res.end();
    }
    received.push({method:'POST',path:req.url,body});
    res.writeHead(201,{'content-type':'application/json'});
    return res.end(JSON.stringify({received:body.reference}));
  }
  if (req.method === 'GET' && req.url === '/v1/models') {
    res.setHeader('content-type','application/json');
    return res.end(JSON.stringify({object:'list',data:[{id:'qa-offline',object:'model',created:0,owned_by:'qa'}]}));
  }
  const route=new URL(req.url,'http://127.0.0.1').pathname;
  const responses=route.endsWith('/responses');
  if (req.method !== 'POST' || (!responses && !route.endsWith('/chat/completions'))) {
    tally('unexpected-provider-route:'+req.method+':'+route.replace(/[^a-zA-Z0-9_./-]/g,'').slice(0,80),false);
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
    const userText = messages.filter(message => message.role === 'user').flatMap(message =>
      typeof message.content === 'string' ? [message.content] :
        Array.isArray(message.content) ? message.content.map(part => part.text ?? '') : []);
    const markerText = 'Create this manual agent without running or scheduling it. QA agent request: ';
    // The conversation loop prefixes its last user turn with the conversation UUID.
    const envelope = /^\[conv:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\] /i;
    const creationPrompt = userText.map(text => text.replace(envelope, '')).findLast(text => text.startsWith(markerText));
    const rework = messages.some(message=>JSON.stringify(message.content ?? '').includes('QA rework |'));
    const rejected = rework && messages.some(message=>JSON.stringify(message.content ?? '').includes('The person rejected the result.'));
    const conversion = messages.some(message=>JSON.stringify(message.content ?? '').includes('QA conversion-same-task |'));
    const marker = conversion && existsSync('conversion-variant') ? readFileSync('conversion-variant','utf8') : '';
    if (conversion && !names.includes('inspect_playbook')) {
      writeFileSync('evidence/conversion-model-context.json',JSON.stringify({
        fixture:'Synthetic model reports whether the conversion request supplied either run result',
        selectedResult:JSON.stringify(messages).includes('QA_BATCH_NORTH'),
        otherResult:JSON.stringify(messages).includes('QA_BATCH_SOUTH'),
      },null,2)+'\n');
    }
    const memberTask = process.env.QA_MCP_MEMBER_TASK === '1';
    const questionAnswered = memberTask && messages.some(message=>message.role==='tool' &&
      /"(?:value|choice)"\s*:\s*"north"/.test(JSON.stringify(message.content).replaceAll('\\','')));
    const stockReview=messages.some(message=>JSON.stringify(message.content??'').includes('QA STOCK REVIEW'));
    // Opt-in only: test the product-provided prompt instruction, not a
    // fixture-selected language. Persist just the observed instruction token.
    const workspaceLanguageTask = process.env.QA_WORKSPACE_LANGUAGE_TASK === '1'
      && messages.some(message => JSON.stringify(message.content ?? '').includes('QA WORKSPACE LANGUAGE TASK'));
    const promptText = JSON.stringify(messages);
    const instructedLanguage = promptText.includes('Language: German.') ? 'de'
      : promptText.includes('Language: English.') ? 'en' : 'unknown';
    if (workspaceLanguageTask) {
      const prior = readJsonOr('evidence/workspace-language-provider.json', []);
      const taskLanguage = promptText.includes('QA language de') ? 'de'
        : promptText.includes('QA language en') ? 'en' : 'unknown';
      prior.push({task_language: taskLanguage, instruction: instructedLanguage});
      writeFileSync('evidence/workspace-language-provider.json', JSON.stringify(prior, null, 2)+'\n');
    }
    const corrected=stockReview&&messages.some(message=>message.role==='user'&&JSON.stringify(message.content??'').includes('Use SKU R-204'));
    const returned=stockReview&&messages.some(message=>JSON.stringify(message.content??'').includes('The person rejected the result.'));
    const sku=corrected?'R-204':'';
    const stockReceipt=received.findLast(item=>item.sku===sku);
    const stockCode=stockReceipt?.code;
    const stockResult=stockCode==='SKU_VALIDATED'
      ? 'SKU_VALIDATED: field sku R-204 accepted in the synthetic provider.'
      : stockCode==='SKU_MISSING'
        ? 'SKU_MISSING: field sku was blank and the provider rejected validation (HTTP 422). No accepted validation.'
        : 'No provider response has been observed.';
    const stopCase=messages.some(message=>JSON.stringify(message.content??'').includes('QA STOP CHECKPOINT'));
    const stopReply=messages.filter(message=>message.role==='user').map(message=>JSON.stringify(message.content??''));
    const checkpoint=stopReply.some(message=>message.includes('Resume checkpoint alpha'))?'alpha':
      stopReply.some(message=>message.includes('Run revised checkpoint beta'))?'beta':null;
    const stopScenario=stopCase&&['round interruption','terminal stop','standing permission']
      .find(label=>messages.some(message=>JSON.stringify(message.content??'').includes('QA STOP CHECKPOINT '+label)));
    const slowRound=stopCase&&!checkpoint&&stopReply.some(message=>message.includes('Begin slow round'))&&
      !requested.has('slow-round:'+stopScenario);
    const checkpointReceipt=received.some(item=>item.label===checkpoint);
    const recovery=messages.some(message=>JSON.stringify(message.content??'').includes('QA PROVIDER RECOVERY'));
    const pre=received.some(item=>item.label==='before-outage');
    const post=received.some(item=>item.label==='after-restoration');
    if(recovery&&stream&&pre&&!post&&!existsSync('provider-restored')){
      tally('provider-429',true,'task-recovery');
      res.writeHead(429,{'content-type':'application/json','retry-after':'8'});
      return res.end(JSON.stringify({error:{message:'Synthetic provider temporarily overloaded',type:'rate_limit_error',code:'rate_limit_exceeded'}}));
    }
    const languageResult = instructedLanguage === 'de'
      ? 'SPRACHKONTROLLE=DE. Die sichtbare Aufgabe wurde auf Deutsch ausgeführt.'
      : instructedLanguage === 'en'
        ? 'LANGUAGE_CONTROL=EN. The visible task ran in English.'
        : 'LANGUAGE_CONTROL_UNKNOWN.';
    const result = workspaceLanguageTask ? languageResult
      : recovery?'RECOVERY VERIFIED: both checkpoint reads returned seven.':stopCase?(checkpointReceipt?'CHECKPOINT '+checkpoint+': verified count 7.':'Waiting for the operator checkpoint.')
      : stockReview ? (returned&&!corrected?'Waiting for the reviewer to supply the corrected SKU.':stockResult)
      : questionAnswered
      ? 'QA_ROUTE=NORTH; 2+3=5.'
      : conversion && names.includes('inspect_playbook')
      ? marker+' QA_TOTAL=5. Calculation: 2+3=5.'
      : conversion ? 'Please provide the selected task run and its steps before I draft a workflow.'
      : rejected ? 'QA_REVISED_TOTAL=6. Calculation: 2+3+1=6.' : original;
    const heldTool=names.find(name=>/^wf_qa[-_]held[-_](permit|decline)$/.test(name));
    let tool, args;
    const stockTool=names.find(name=>/^wf_qa[-_]sku[-_]review$/.test(name));
    const stockKey='stock:'+sku;
    const checkpointTool=names.find(name=>/^wf_qa[-_]stop[-_]checkpoint$/.test(name));
    if (creationPrompt) {
      const searchKey = 'search-save:' + creationPrompt;
      if (!names.includes('save_task') && names.includes('search_available_tools') && !requested.has(searchKey)) {
        requested.add(searchKey);
        tool = 'search_available_tools';
        args = { query: 'save_task' };
      } else if (names.includes('save_task') && !requested.has(creationPrompt)) {
        const { name, goal, done_when, workflow_ids, environment } = JSON.parse(creationPrompt.slice(markerText.length));
        requested.add(creationPrompt);
        tool = 'save_task';
        args = { name, goal, done_when, workflow_ids, environment, plan: {
          title: name, goal, cancelled: false, completion_step_id: null,
          steps: [{ id: 'check-result', label: 'Check the requested result',
            criterion: { kind: 'assessment', description: done_when, result: null },
            depends_on: [], evidence_ids: [], note: null, progress: 'open', next_action: null }],
        } };
      }
    } else if(recovery&&checkpointTool&&!post&&(!pre||existsSync('provider-restored'))){
      const label=pre?'after-restoration':'before-outage';
      const key='recovery-tool:'+label;
      if(!requested.has(key)){requested.add(key);tool=checkpointTool;args={label};}
    } else if(recovery&&post&&names.includes('inspect_playbook')&&!requested.has('recovery-inspected')){
      requested.add('recovery-inspected');tool='inspect_playbook';args={};
    } else if(slowRound&&checkpointTool){
      tool=checkpointTool;args={label:'gamma'};
    } else if(stopCase&&checkpoint&&checkpointTool&&!requested.has('checkpoint:'+checkpoint)){
      requested.add('checkpoint:'+checkpoint);
      tool=checkpointTool;args={label:checkpoint};
    } else if(stopCase&&checkpointReceipt&&names.includes('inspect_playbook')&&
      !requested.has('checkpoint-inspect:'+checkpoint)){
      requested.add('checkpoint-inspect:'+checkpoint);tool='inspect_playbook';args={};
    } else if(stockReview && stockTool && !requested.has(stockKey) && (!returned||corrected)){
      requested.add(stockKey);
      tool=stockTool;
      args={sku};
    } else if (memberTask && names.includes('ask_user_choice') && !requested.has('member-question')) {
      requested.add('member-question');
      tool='ask_user_choice';
      args={question:'Which workbook should contain the inventory total?',
        options:[{value:'north',label:'North workbook'},{value:'south',label:'South workbook'}]};
    } else if (heldTool && !requested.has(heldTool)) {
      requested.add(heldTool);
      tool=heldTool;
      args={};
    } else if (latest?.role==='tool' && invoked==='inspect_playbook' && names.includes('update_playbook')) {
      function findPlaybook(value, depth = 0) {
        if (depth > 12 || value == null) return null;
        if (typeof value === 'string') {
          try { return findPlaybook(JSON.parse(value),depth+1); } catch { return null; }
        }
        if (typeof value !== 'object') return null;
        if (Array.isArray(value.steps) && Number.isInteger(value.revision)) return value;
        for (const child of Object.values(value)) {
          const found=findPlaybook(child,depth+1);
          if (found) return found;
        }
        return null;
      }
      const playbook=findPlaybook(latest.content);
      if (!playbook) throw Error('inspect-playbook-shape');
      tool='update_playbook';
      args={expected_revision:playbook.revision, plan:{
        title:playbook.title,
        goal:playbook.goal,
        cancelled:false,
        completion_step_id:'confirm-result',
        steps:playbook.steps.map(step=>{
          const confirmation=step.id==='confirm-result';
          return {
            id:step.id,
            label:step.label,
            depends_on:step.depends_on,
            criterion:confirmation
              ? {kind:'human_confirmation',question:playbook.goal}
              : {kind:'assessment',description:step.criterion,result:stockReview&&step.id==='inspect-record'?'Synthetic stock record SYN-71 read.':result},
            progress:'waiting_for_input',
            evidence_ids:[],
            note:null,
            next_action:null,
          };
        }),
      }};
    } else if (stockReview && stockReceipt && (!returned||corrected) && names.includes('inspect_playbook') &&
      !requested.has(stockKey+':inspect')) {
      requested.add(stockKey+':inspect');
      tool='inspect_playbook';args={};
    } else if (!stockReview && !stopCase && !recovery && latest?.role!=='tool' && names.includes('inspect_playbook') &&
      (!messages.some(message=>message.tool_calls?.some(call=>call.function?.name==='update_playbook')) ||
        (rejected && !messages.some(message=>JSON.stringify(message).includes('QA_REVISED_TOTAL'))))) {
      tool='inspect_playbook'; args={};
    }
    tally(slowRound?'slow-round':tool ?? 'text',Boolean(stream),slowRound?stopScenario:null, {
      creation: Boolean(creationPrompt), offeredSaveTask: names.includes('save_task'),
    });
    if(slowRound&&stream)requested.add('slow-round:'+stopScenario);
    if(slowRound&&stream)await new Promise(resolve=>setTimeout(resolve,15000));
    if (stream && messages.some(message=>JSON.stringify(message.content ?? '').match(/QA (?:retry|withdraw) \|/))) {
      await new Promise(resolve=>setTimeout(resolve,8000));
    }
    const callId='call_'+tool+(rework || stockReview || stopCase || recovery ? '_'+calls.length : '');
    const toolCall=tool?{id:callId,type:'function',function:{name:tool,arguments:JSON.stringify(args)}}:null;
    const metadata={id:'chatcmpl-qa',created:1,model:body.model};
    const finish=tool?'tool_calls':'stop';
    const usage={prompt_tokens:20,completion_tokens:10,total_tokens:30};
    if (responses) {
      const item=tool
        ? {id:'fc_'+tool,type:'function_call',call_id:'call_'+tool,name:tool,arguments:JSON.stringify(args),status:'completed'}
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
    tally('fixture-error:'+error.name,false);
    res.writeHead(500,{'content-type':'application/json'}); res.end(JSON.stringify({error:{message:'Offline QA fixture could not interpret provider request'}}));
  }
}).listen(0,'127.0.0.1', function () {
  writeFileSync('evidence/provider.json','[]\n');
  writeFileSync(process.argv[2],String(this.address().port));
});
