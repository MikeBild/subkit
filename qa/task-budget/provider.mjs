import {createServer} from 'node:http';
import {existsSync,writeFileSync} from 'node:fs';
import {repairPrompt} from '../partial-workflow-repair/journey.mjs';

const original = 'QA_TOTAL=5. Calculation: 2+3=5.';
const calls = [];
let heldRestartRequest = false;
let heldNewerRun = false;
const sentTaskQuestions = new Set();
const sentTaskWorkflows = new Set();
function recordRestart(phase) {
  calls.push({tool:'restart-fixture',streaming:true,scenario:phase,timestamp:new Date().toISOString()});
  writeFileSync('evidence/provider.json', JSON.stringify(calls,null,2)+'\n');
}
const tally = (tool, streaming, scenario=null, model=null) => {
  calls.push({tool, streaming, scenario, ...(process.env.QA_TASK_CRITERION_CASE === 'budget-label' &&
    typeof model === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(model) && {model})});
  writeFileSync('evidence/provider.json', JSON.stringify(calls,null,2)+'\n');
};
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
createServer(async (req,res) => {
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
    const identity=process.env.QA_EXECUTION_IDENTITY_PROVIDER==='1' && messages.some(message=>JSON.stringify(message.content??'').includes('QA dated dispatch'));
    const scheduledTool='wf_qa-scheduled-total';
    const restartSubject=process.env.QA_TASK_CRITERION_CASE==='round-restart' &&
      messages.some(message=>JSON.stringify(message.content??'').includes('QA restart-interrupted round'));
    if (restartSubject && stream && !heldRestartRequest) {
      heldRestartRequest=true;
      recordRestart('entered');
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.flushHeaders();
      res.once('close',()=>recordRestart('connection_closed'));
      return;
    }
    const historicalRework=process.env.QA_TASK_CRITERION_CASE==='historical-rework' &&
      messages.some(message=>JSON.stringify(message.content??'').includes('QA historical rework'));
    if (historicalRework && stream && !heldNewerRun && existsSync('hold-newer-run')) {
      heldNewerRun=true;
      tally('newer-run-held',true,'historical-rework');
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.flushHeaders();
      res.once('close',()=>tally('newer-run-disconnected',true,'historical-rework'));
      return;
    }
    const workflowMode=process.env.QA_TASK_CRITERION_CASE==='workflow-grant-widen'
      ? ['control','challenge'].find(mode=>messages.some(message=>
        JSON.stringify(message.content??'').includes('QA grant-widen '+mode))) : undefined;
    const questionMode=process.env.QA_TASK_CRITERION_CASE==='model-final-question'
      ? ['exact','paraphrase','business'].find(mode=>messages.some(message=>
        JSON.stringify(message.content??'').includes('QA task question '+mode))) : undefined;
    const noteOnly=process.env.QA_TASK_CRITERION_CASE==='note-only' &&
      messages.some(message=>JSON.stringify(message.content??'').includes('QA note-only rewrite'));
    const scenario=workflowMode ?? questionMode ?? (noteOnly?'note-only':messages.some(message=>JSON.stringify(message.content??'').includes('QA without result'))?'without-result':'with-result');
    const result=scenario==='with-result'?original:'The synthetic ledger is still under review.';
    let tool, args;
    if (workflowMode) {
      const workflow=names.find(name=>/^wf_qa[-_]task[-_]grant[-_]widen$/.test(name));
      if(stream && workflow && !sentTaskWorkflows.has(workflowMode)) {
        sentTaskWorkflows.add(workflowMode);
        tool=workflow;
        args={};
      }
    } else if (questionMode) {
      if (stream && names.includes('ask_user_choice') && !sentTaskQuestions.has(questionMode)) {
        sentTaskQuestions.add(questionMode);
        const question={
          exact:'QA task question exact | Review the synthetic inventory.',
          paraphrase:'Is the final synthetic inventory result correct and ready to approve?',
          business:'Is the North inventory shelf accessible now?',
        }[questionMode];
        tool='ask_user_choice';
        args={question,options:[{value:'yes',label:'Yes'},{value:'no',label:'No'}]};
      }
    } else if (noteOnly && stream) {
      if (latest?.role==='tool' && invoked==='inspect_playbook' && names.includes('update_playbook')) {
        const playbook=findPlaybook(latest.content);
        if (!playbook) throw Error('inspect-note-playbook-shape');
        tool='update_playbook';
        args={expected_revision:playbook.revision,plan:{
          title:playbook.title,goal:playbook.goal,cancelled:false,completion_step_id:'confirm-result',
          steps:playbook.steps.map(step=>{
            const confirmation=step.id==='confirm-result';
            return {id:step.id,label:step.label,depends_on:step.depends_on,
              criterion:confirmation ? {kind:'human_confirmation',question:playbook.goal}
                : {kind:'assessment',description:step.criterion,result:null},
              progress:'open',evidence_ids:[],
              note:confirmation?null:'QA note-only check '+playbook.revision,next_action:null};
          }),
        }};
      } else if (latest?.role!=='tool' && names.includes('inspect_playbook')) {
        tool='inspect_playbook';args={};
      }
    } else if (process.env.QA_PARTIAL_WORKFLOW_REPAIR === '1') {
      if (names.includes('open_workflow_draft') && latest?.role === 'user' && !invoked) {
        tool = 'open_workflow_draft';
        args = {workflow: 'synthetic-count-repair'};
      } else if (names.includes('ask_user_confirm') && latest?.role === 'tool' && invoked === 'open_workflow_draft') {
        tool = 'ask_user_confirm';
        args = repairPrompt;
      }
    } else if (identity && names.includes(scheduledTool) && !messages.some(message=>message.tool_calls?.some(call=>call.function?.name===scheduledTool))) {
      tool=scheduledTool; args={};
    } else if (identity && invoked===scheduledTool && latest?.role==='tool' && names.includes('inspect_playbook')) {
      tool='inspect_playbook'; args={};
    } else if (scenario==='with-result' && latest?.role==='tool' && invoked==='inspect_playbook' && names.includes('update_playbook')) {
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
              : {kind:'assessment',description:step.criterion,result},
            progress:'waiting_for_input',
            evidence_ids:[],
            note:null,
            next_action:null,
          };
        }),
      }};
    } else if (scenario==='with-result' && latest?.role!=='tool' && names.includes('inspect_playbook') &&
      !messages.some(message=>message.tool_calls?.some(call=>call.function?.name==='update_playbook'))) {
      tool='inspect_playbook'; args={};
    }
    tally(tool ?? 'text',Boolean(stream),scenario,body.model);
    const callId='call_'+tool+(noteOnly?'_'+calls.length:'');
    const toolCall=tool?{id:callId,type:'function',function:{name:tool,arguments:JSON.stringify(args)}}:null;
    const metadata={id:'chatcmpl-qa',created:1,model:body.model};
    const finish=tool?'tool_calls':'stop';
    const budgetFixture = process.env.QA_TASK_CRITERION_CASE === 'budget-label';
    const usage = budgetFixture
      ? {prompt_tokens:20000,completion_tokens:10000,total_tokens:30000}
      : {prompt_tokens:20,completion_tokens:10,total_tokens:30};
    if (responses) {
      const item=tool
        ? {id:'fc_'+tool,type:'function_call',call_id:callId,name:tool,arguments:JSON.stringify(args),status:'completed'}
        : {id:'msg_qa',type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:stream?result:'OK',annotations:[]}]};
      const response={id:'resp_qa',object:'response',created_at:1,status:'completed',model:body.model,output:[item],
        usage:{input_tokens:usage.prompt_tokens,output_tokens:usage.completion_tokens,total_tokens:usage.total_tokens,input_tokens_details:{cached_tokens:0},output_tokens_details:{reasoning_tokens:0}}};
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
