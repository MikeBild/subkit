import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_HISTORY_CLI: cli } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
let key, browser, operation;
const report = { release:PIN.tag, goal:'mcp-bookkeeper-applies-credit-and-reopens-exact-invoice-balance',
  expected:'Discover a remote bookkeeping tool, approve one 1,250-cent credit on INV-100, preserve INV-101, and re-read exact balances from a fresh Cockpit conversation.',
  started:new Date().toISOString(),status:'inconclusive',http:[],protocol:[],model:[],turns:[] };
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  report.http.push({ method, route: path, expected: status, actual: result.status, code: result.data?.code });
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage({ locale:'en-US', viewport:{width:1500,height:900} });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({timeout:12000});
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor({timeout:12000});
  return { page, csrf };
}

const ledger = { invoices:[{id:'INV-100',balance_cents:4200},{id:'INV-101',balance_cents:1800}], entries:[] };
const book = () => structuredClone(ledger);
const objectSchema = (properties, required) => ({type:'object',properties,required,additionalProperties:false});
const tools = [
  {name:'apply_credit',description:'Post a credit memo against a named synthetic invoice',
    inputSchema:objectSchema({invoice_id:{type:'string'},credit_cents:{type:'integer'},memo:{type:'string'}},['invoice_id','credit_cents','memo']),
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
  {name:'read_invoice',description:'Read the exact outstanding balance and credit references for an invoice',
    inputSchema:objectSchema({invoice_id:{type:'string'}},['invoice_id']),
    annotations:{readOnlyHint:true,openWorldHint:false}},
];
function* structured(value) {
  if (typeof value==='string') {
    try { yield* structured(JSON.parse(value)); } catch {}
  } else if (value && typeof value==='object') {
    yield value;
    for (const item of Object.values(value)) yield* structured(item);
  }
}
const modelKey = randomUUID();
const server = createServer(async (req,res) => {
  const json = (status,value) => res.writeHead(status,{'content-type':'application/json'}).end(value === undefined?undefined:JSON.stringify(value));
  if (req.method === 'GET' && req.url === '/ledger') return json(200,book());
  if (req.method === 'GET' && req.url === '/mcp') return json(405);
  if (req.method !== 'POST') return json(404);
  let raw='';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (req.url === '/mcp') {
    report.protocol.push({at:new Date().toISOString(),method:body.method,
      ...(body.method==='tools/call' && {tool:body.params.name,arguments:body.params.arguments})});
    if (body.id === undefined) return json(202);
    let result;
    if (body.method === 'initialize') result = {protocolVersion:body.params.protocolVersion,capabilities:{tools:{}},
      serverInfo:{name:'qa-bookkeeping',version:'1.0.0'}};
    else if (body.method === 'tools/list') result = {tools};
    else if (body.method === 'tools/call') {
      const {name,arguments:args} = body.params;
      const invoice = ledger.invoices.find(item=>item.id===args.invoice_id);
      let output;
      if (name==='apply_credit' && invoice && Number.isSafeInteger(args.credit_cents) && args.credit_cents>0 && args.credit_cents<=invoice.balance_cents) {
        const credit = {id:'CM-'+(ledger.entries.length+1),invoice_id:invoice.id,credit_cents:args.credit_cents,memo:args.memo};
        invoice.balance_cents -= args.credit_cents;
        ledger.entries.push(credit);
        output = {credit,balance_cents:invoice.balance_cents};
        appendFileSync(join(evidence,'service-ledger.jsonl'),JSON.stringify({operation:name,output,book:book()})+'\n');
      } else if (name==='read_invoice' && invoice) {
        output = {invoice_id:invoice.id,balance_cents:invoice.balance_cents,
          credits:ledger.entries.filter(entry=>entry.invoice_id===invoice.id).map(entry=>entry.id)};
      }
      result = {content:[{type:'text',text:JSON.stringify(output ?? {error:'invalid bookkeeping request'})}],
        isError:!output};
    } else return json(200,{jsonrpc:'2.0',id:body.id,error:{code:-32601,message:'Method not found'}});
    return json(200,{jsonrpc:'2.0',id:body.id,result});
  }
  if (req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer '+modelKey) return json(404);
  const messages=body.messages??[];
  const last=operation ? messages.findLastIndex(message=>message.role==='user'&&JSON.stringify(message.content).includes(operation.marker)) : -1;
  const turn=last>=0?messages.slice(last+1):[];
  const facts=[...structured(turn)];
  const prior=turn.flatMap(message=>message.tool_calls??[]).filter(call=>call.function.name===operation?.tool);
  const offered=body.tools?.some(tool=>tool.function.name===operation?.tool);
  const confirm=facts.find(fact=>fact.status==='awaiting_confirmation'&&typeof fact.confirm_id==='string')?.confirm_id;
  const granted=Boolean(facts.find(fact=>fact.granted===true&&fact.tool===operation?.tool));
  const posted=facts.find(fact=>Number.isInteger(fact.balance_cents)&&(fact.invoice_id||fact.credit));
  const canReplay=Boolean(confirm&&granted&&!prior.some(call=>call.function.arguments.includes('__policy_confirmed')));
  const args=canReplay?{...operation.args,__policy_confirmed:true,__policy_confirm_id:confirm}:operation?.args;
  const call=operation&&last>=0&&offered&&(!prior.length||canReplay)&&!posted ?
    {index:0,id:'call_'+operation.marker+(canReplay?'_approved':''),type:'function',function:{name:operation.tool,arguments:JSON.stringify(args)}} : null;
  if (operation&&last>=0) report.model.push({marker:operation.marker,offered:Boolean(offered),called:Boolean(call),
    confirmationPresented:Boolean(confirm),humanGrantPresented:granted,approvedRetry:Boolean(call&&canReplay),postedResult:Boolean(posted)});
  const meta={id:'bookkeeping-model',created:1,model:body.model};
  const content=call?null:posted?
    'Invoice '+(posted.invoice_id??posted.credit.invoice_id)+' has a balance of '+posted.balance_cents+' cents. Credit reference '+(posted.credit?.id??posted.credits?.[0])+'.':
    'Synthetic bookkeeping tool request finished.';
  const finish=call?'tool_calls':'stop';
  const usage={prompt_tokens:20,completion_tokens:10,total_tokens:30};
  if (!body.stream) return json(200,{...meta,object:'chat.completion',usage,choices:[{index:0,finish_reason:finish,
    message:{role:'assistant',content,...(call&&{tool_calls:[call]})}}]});
  res.writeHead(200,{'content-type':'text/event-stream'});
  const frame=(choices,extra)=>res.write('data: '+JSON.stringify({...meta,object:'chat.completion.chunk',choices,...extra})+'\n\n');
  frame([{index:0,delta:{role:'assistant',...(call?{tool_calls:[call]}:{content})},finish_reason:null}]);
  frame([{index:0,delta:{},finish_reason:finish}]); frame([],{usage}); res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const receiver = async () => (await fetch(origin+'/ledger')).json();
async function invokeCli(args) {
  const options={env:{...process.env,HOME:join(process.env.QA_RUNTIME,'home'),SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1'},
    encoding:'utf8',timeout:25000};
  let result;
  try {
    result={...await promisify(execFile)(cli,args,options),exit:0};
  } catch (error) {
    result={stdout:error.stdout,stderr:error.stderr,exit:error.code??error.signal??'failed'};
  }
  report.cli??=[];
  report.cli.push({args,exit:result.exit,stdout:result.stdout?.split(origin).join('<loopback-fixture>'),
    stderr:result.stderr?.split(origin).join('<loopback-fixture>')});
  assert.equal(result.exit,0,args[1]+' '+String(result.stderr).split('\n')[0]);
  return result.stdout;
}
function matchingResult(value, expected) {
  if (typeof value==='string') {
    try { return matchingResult(JSON.parse(value),expected); } catch { return false; }
  }
  if (!value || typeof value!=='object') return false;
  if (Object.keys(expected).every(k=>isDeepStrictEqual(value[k],expected[k]))) return true;
  return Object.values(value).some(item=>matchingResult(item,expected));
}
try {
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{
    token:readFileSync('bootstrap-token','utf8'),admin_email:'bookkeeping-admin@example.test',tenant_name:'Synthetic Bookkeeping QA',llm_provider:'mock',llm_api_key:'mock',
  }});
  key=boot.api_key;
  key=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic connector operator'}})).plaintext_key;
  const set=(path,value,tenant=false)=>api('/v1/settings/'+path+(tenant?'?tenant='+boot.tenant_id:''),{method:'PUT',body:{value}});
  const applied=async()=>{
    const revision=(await api('/v1/settings')).active_revision;
    for(let i=0;i<45;i++){
      if(readFileSync('engine.private.log','utf8').split('\n').some(line=>{
        try{const event=JSON.parse(line);return event.action==='revision.applied'&&event.revision===revision;}catch{return false;}
      })) return;
      await delay(250);
    }
    throw new Error('Disposable Engine setting revision did not become active');
  };
  await set('egress.mode','permissive');
  await applied();
  const spec={name:'Synthetic Bookkeeping',slug:'books',driver:'mcp',environment:'dev',auth_type:'none',
    base_url:origin+'/mcp',config:{mcp:{transport:'http',auth:{kind:'none'}}}};
  writeFileSync('connector.json',JSON.stringify(spec));
  const connector=JSON.parse(await invokeCli(['connectors','create','--file','connector.json','--json']));
  const id=connector.id??connector.connector?.id;
  assert.ok(id);
  const inspect=await invokeCli(['connectors','mcp-inspect',id]);
  assert.match(inspect,/apply_credit/);
  assert.match(inspect,/read_invoice/);
  assert.ok(report.protocol.some(event=>event.method==='initialize'));
  assert.ok(report.protocol.some(event=>event.method==='tools/list'));
  assert.equal(report.protocol.filter(event=>event.method==='tools/call').length,0);
  report.connector={id,slug:'books',transport:'http',discovered:['apply_credit','read_invoice']};

  await set('llm.providers.openai.base_url',origin+'/v1');
  await set('llm.providers.openai.api_key',modelKey);
  await set('llm.provider','openai');
  await set('llm.model','gpt-4.1-mini',true);
  await set('llm.provider','openai',true);
  await set('llm.api_key',modelKey,true);
  await applied();
  const member=await api('/v1/identity/users',{method:'POST',status:201,body:{
    email:'bookkeeper@example.test',display_name:'Synthetic bookkeeper',role:'member',invite:{},
  }});
  key=undefined;
  key=(await api('/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}})).api_key;
  const {page}=await signIn();
  async function operate(label,tool,args,expected){
    const row={label,tool,args,before:await receiver()};
    report.turns.push(row);
    operation={marker:'books-'+randomUUID().slice(0,8),tool,args};
    await page.goto(base+'/cockpit/chat/new');
    await page.getByTestId('chat-composer-input').fill('Use Synthetic Bookkeeping to '+label+'. Reference '+operation.marker);
    await page.getByTestId('chat-composer-submit').click();
    const allow=page.getByRole('button',{name:/^(Allow once|Run once)$/}).first();
    await allow.waitFor({timeout:17000});
    row.approval=await page.getByTestId('chat-workspace').innerText();
    const callsBefore=report.protocol.filter(event=>event.method==='tools/call').length;
    assert.deepEqual(await receiver(),row.before);
    await page.screenshot({path:join(evidence,label+'-approval.png'),animations:'disabled'});
    const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&/\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
    row.approvalHttp=decision.status();
    row.callsAtApproval=callsBefore;
    assert.equal(row.approvalHttp,200);
    const route='/v1/conversations/'+new URL(page.url()).pathname.split('/').at(-1);
    for(let i=0;i<35;i++){
      const detail=await api(route,{page});
      const found=detail.tool_calls.find(call=>matchingResult(call.output,expected));
      if(found){row.cockpit={route,tool:found.tool,outcome:found.outcome,output:found.output};break;}
      await delay(300);
    }
    row.after=await receiver();
    assert.ok(row.cockpit,'recorded Cockpit tool result matches the bookkeeping oracle');
    await page.getByText('Invoice INV-100 has a balance of 2950 cents. Credit reference CM-1.',{exact:true}).last().waitFor({timeout:10000});
    row.visible=(await page.getByTestId('chat-workspace').innerText()).slice(-3200);
    await page.screenshot({path:join(evidence,label+'-readback.png'),animations:'disabled'});
    return row;
  }
  const before=await receiver();
  const memo='credit for synthetic returned stock';
  await operate('post credit memo','mcp_books__apply_credit',{invoice_id:'INV-100',credit_cents:1250,memo},
    {balance_cents:2950,credit:{id:'CM-1',invoice_id:'INV-100',credit_cents:1250,memo}});
  const posted=await receiver();
  assert.deepEqual(posted,{invoices:[{id:'INV-100',balance_cents:2950},before.invoices[1]],
    entries:[{id:'CM-1',invoice_id:'INV-100',credit_cents:1250,memo}]});
  const reread=await operate('reopen invoice balance','mcp_books__read_invoice',{invoice_id:'INV-100'},
    {invoice_id:'INV-100',balance_cents:2950,credits:['CM-1']});
  assert.deepEqual(reread.after,posted);
  assert.deepEqual(report.protocol.filter(event=>event.method==='tools/call').map(event=>event.tool),['apply_credit','read_invoice']);
  report.status='passed';
}catch(error){
  report.error=String(error.message).split('\n').slice(0,7).join('\n');
  const page=browser?.contexts().flatMap(context=>context.pages()).at(-1);
  if(page) report.lastScreen=(await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(-2200);
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
