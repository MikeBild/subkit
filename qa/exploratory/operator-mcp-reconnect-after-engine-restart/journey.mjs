import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-mcp-reconnect-after-engine-restart-[a-z0-9]+$/);
const keyPath = join(runtime, 'operator-key');
const record = data => appendFileSync(join(output, 'runtime.jsonl'),
  JSON.stringify({...data, at: new Date().toISOString()}) + '\n');
let key;
const outcomes = [];
const wire = [];

async function http(path, {auth = false, body, method, actor = key, headers = {}} = {}) {
  const resp = await fetch(base + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {...headers, connection: 'close', ...(auth && {authorization: 'Bearer ' + actor}), ...(body !== undefined && {'content-type': 'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(14000),
  });
  const trace = resp.headers.get('traceparent')?.split('-')[1] ?? null;
  wire.push({method: method ?? (body === undefined ? 'GET' : 'POST'), route: path, status: resp.status, trace});
  return {status: resp.status, cache: resp.headers.get('cache-control'),
    retry: resp.headers.get('retry-after'), body: await resp.json().catch(() => ({}))};
}

function goal(id, expected, actual, passed) {
  const verdict = passed ? 'passed' : 'failed';
  outcomes.push({id, expected, actual, status: verdict});
  record({event: 'goal', ...outcomes.at(-1)});
}

const local = await fetch(base + '/v1/identity/local-session', {
  method: 'POST',
  headers: {'content-type': 'application/json',
    'x-subkit-launch-secret': readFileSync('launch-secret', 'utf8').trim()},
  body: JSON.stringify({device_id: 'c9e07787-1ad5-44f4-b6a3-8a46e4cc9a20',
    device_label: 'QA operator launch', owner: {name: 'QA Workspace Owner'}}),
});
assert.equal(local.status, 200);
const installation = (await local.json()).installation_id;
const cookie = local.headers.getSetCookie()[0].split(';', 1)[0];
const session = async (path, body, csrf) => {
  const response = await fetch(base + '/cockpit/i/' + installation + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: {cookie, origin: base, 'content-type': 'application/json', ...(csrf && {'x-subkit-csrf': csrf})},
    body: body && JSON.stringify(body),
  });
  assert.ok(response.ok, 'Local operator session HTTP ' + response.status);
  return response.json();
};
const {csrf_token: csrf} = await session('/v1/cockpit/bootstrap');
const who = await session('/v1/identity/whoami');
key = (await session('/v1/identity/api-keys',
  {name: 'QA operator key', owner_kind: 'user', owner_id: who.id}, csrf)).plaintext_key;
assert.ok(key);
writeFileSync(keyPath, key, {mode: 0o600});

async function screenshot(name, path, actor, verify) {
  const {chromium} = await import('playwright');
  const browser = await chromium.launch({executablePath: '/usr/bin/chromium', args: ['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 720},
      extraHTTPHeaders: {authorization: 'Bearer ' + actor}});
    const response = await page.goto(base + path);
    assert.ok(verify(await response.json()), 'Screenshot must show the asserted HTTP readback');
    await page.screenshot({path: join(output, name + '.png')});
  } finally {
    await browser.close();
  }
}

const created=await http('/v1/identity/users',{auth:true,body:{email:'mcp-reconnect-reader@example.test',
  display_name:'Second readback operator',role:'admin'}});
assert.equal(created.status,201);
const issued=await http('/v1/identity/api-keys',{auth:true,body:{owner_kind:'user',
  owner_id:created.body.id,name:'MCP reconnect independent readback'}});
assert.equal(issued.status,201);
const peer=issued.body.plaintext_key;
const identities=await Promise.all([key,peer].map(actor=>http('/v1/identity/whoami',{auth:true,actor})));
assert.ok(identities.every(item=>item.status===200));
assert.notEqual(identities[0].body.id,identities[1].body.id);



const workflowName='Synthetic workflow for MCP restart readback';
const createdWorkflow=await http('/v1/workflows',{auth:true,body:{name:workflowName,slug:'qa-mcp-reconnect',
  steps:[{id:'read',kind:'transform',language:'javascript',expression:'return {marker:"reconnect-fixture"};'}]}});
assert.equal(createdWorkflow.status,201);
const id=createdWorkflow.body.id;
const workflowRoute='/v1/workflows/'+id;
const independentlyRead=await http(workflowRoute,{auth:true,actor:peer});
assert.equal(independentlyRead.status,200);
assert.ok(JSON.stringify(independentlyRead.body).includes(workflowName));
let requestId=0;
async function rpc(method,params,state) {
  const notification=method==='notifications/initialized';
  const number=notification?undefined:++requestId;
  const requestTrace=randomBytes(16).toString('hex');
  const span=randomBytes(8).toString('hex');
  const response=await fetch(base+'/mcp',{method:'POST',signal:AbortSignal.timeout(14000),
    headers:{authorization:'Bearer '+key,'content-type':'application/json',accept:'application/json, text/event-stream',traceparent:'00-'+requestTrace+'-'+span+'-01',
       ...(state.session && {'Mcp-Session-Id':state.session}),...(state.protocol && {'MCP-Protocol-Version':state.protocol})},
    body:JSON.stringify({jsonrpc:'2.0',id:number,method,params})});
  wire.push({method:'POST',route:'/mcp',status:response.status,trace:requestTrace});
  const session=response.headers.get('mcp-session-id');
  let body=null;
  if(!notification && response.headers.get('content-type')?.includes('text/event-stream')){
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer='';
    try {
      while(!body){
        const {value,done}=await reader.read();
        if(done) break;
        buffer+=value;
        const frames=buffer.split(/\r?\n\r?\n/);
        buffer=frames.pop();
        for(const frame of frames){
          const values=frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim());
          if(!values.length) continue;
          const candidate=JSON.parse(values.join('\n'));
          if(candidate.id===number) body=candidate;
        }
      }
    } finally {await reader.cancel();}
  } else if(!notification) {
    const text=await response.text();
    try {body=JSON.parse(text);} catch {body={text};}
  }
  return {status:response.status,session,body};
}
async function connect() {
  const initial=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},
    clientInfo:{name:'SubKit QA restart client',version:'1.0'}},{});
  assert.equal(initial.status,200);
  assert.ok(initial.session && initial.body.result.protocolVersion);
  const state={session:initial.session,protocol:initial.body.result.protocolVersion};
  assert.equal((await rpc('notifications/initialized',undefined,state)).status,202);
  return state;
}
const tool={name:'get_workflow',arguments:{id}};
const matches=outcome=>outcome.status===200 && !outcome.body?.error &&
  JSON.stringify(outcome.body?.result).includes(id) && JSON.stringify(outcome.body?.result).includes(workflowName);
const beforeSession=await connect();
const before=await rpc('tools/call',tool,beforeSession);
assert.ok(matches(before),'The prior MCP session must open the saved fixture before restart');
const bootRoute='/v1/system/restart-status';
const beforeBoot=await http(bootRoute,{auth:true,actor:peer});
assert.equal(beforeBoot.status,200);
process.kill(Number(process.env.QA_OPERATOR_PID),'SIGTERM');
let afterBoot;
for(let i=0;i<100;i++){
  try {
    const observed=await http(bootRoute,{auth:true,actor:peer});
    if(observed.status===200 && observed.body.boot_id!==beforeBoot.body.boot_id){afterBoot=observed;break;}
  } catch(error){if(!(error instanceof TypeError)) throw error;}
  await sleep(250);
}
assert.ok(afterBoot,'The new Engine boot must be independently reachable');
const stale=await rpc('tools/call',tool,beforeSession);
const reopenedSession=await connect();
const reopened=await rpc('tools/call',tool,reopenedSession);
const after=await http(workflowRoute,{auth:true,actor:peer});
assert.equal(after.status,200);
const sameWorkflow=JSON.stringify(after.body).includes(workflowName) && JSON.stringify(after.body).includes(id);
await screenshot('workflow-after-mcp-reconnect',workflowRoute,peer,body=>JSON.stringify(body).includes(workflowName));
const actual={oldBoot:beforeBoot.body.boot_id,newBoot:afterBoot.body.boot_id,stale:{status:stale.status,error:stale.body?.error},
  freshSession:beforeSession.session!==reopenedSession.session,reopened:{status:reopened.status,sameFixture:matches(reopened)},sameWorkflow};
const passed=stale.status===404 && stale.body?.error?.code===-32001 &&
  stale.body.error.message==='Session not found' && actual.freshSession && matches(reopened) && sameWorkflow;
goal('mcp-client-reconnects-after-stale-session-refusal-on-engine-restart',
  'After a new boot, the old MCP session receives 404 Session not found. A new connection under the same authorized identity can read the original saved workflow.',
  actual,passed);
await sleep(200);
const log=readFileSync(join(runtime,'engine.private.log'),'utf8').split('\n').flatMap(line=>{
  try {return [JSON.parse(line)];} catch {return [];}
}).filter(row=>row.path==='/mcp' || row.path===workflowRoute || row.path===bootRoute)
  .map(row=>({at:row.ts,route:row.path,status:row.status_code ?? row.status ?? null,
    action:row.action,method:row.method ?? null,trace:row.trace_id ?? null,executionId:row.execution_id ?? null}));
const asserted=wire.filter(row=>['/mcp',workflowRoute,bootRoute].includes(row.route) && row.status===200 || row.route==='/mcp');
const missing=asserted.filter(req=>!req.trace || !log.some(line=>line.trace===req.trace &&
  line.route===req.route && line.method===req.method && line.status===req.status));
writeFileSync(join(output,'engine-http.jsonl'),log.map(row=>JSON.stringify(row)).join('\n')+'\n');
writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:asserted,missing},null,2)+'\n');
assert.equal(missing.length,0);
if(!passed) process.exitCode=1;
