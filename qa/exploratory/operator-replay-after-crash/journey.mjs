import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^[a-z0-9][a-z0-9_-]+$/);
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

async function screenshot(name, path, actor, verify) {
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium', args: ['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 720},
      extraHTTPHeaders: {authorization: 'Bearer ' + actor}});
    const response = await page.goto(base + path);
    assert.equal(response.status(), 200);
    assert.ok(verify(await response.json()), 'Screenshot must show the asserted HTTP readback');
    await page.screenshot({path: join(output, name + '.png')});
  } finally {
    await browser.close();
  }
}

function engineEvents() {
  return readFileSync(join(runtime, 'engine.private.log'), 'utf8').split('\n').flatMap(line => {
    try {return [JSON.parse(line)];} catch {return [];}
  });
}
const boot = await http('/v1/bootstrap/complete', {body:{
  token:readFileSync('bootstrap-token','utf8'), admin_email:'crash@subkit-qa.example',
  tenant_name:'Synthetic Crash QA', llm_provider:'mock', llm_api_key:'mock',
}});
assert.ok([200,201].includes(boot.status), 'Synthetic server bootstrap');
key = (await http('/v1/identity/api-keys', {auth:true,actor:boot.body.api_key,body:{
  owner_kind:'user',owner_id:boot.body.user_id,name:'Crash QA operator',
  expires_at:new Date(Date.now()+3600000).toISOString(),
}})).body.plaintext_key;
assert.ok(key);
writeFileSync(keyPath,key,{mode:0o600});
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const operatorBrowser = await chromium.launch({executablePath:process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
const operatorPage = await operatorBrowser.newPage();
const session = async (path, body, csrf) => {
  const response = await operatorPage.evaluate(async ({path,body,csrf}) => {
    const response = await fetch(path, {
      method:body ? 'POST':'GET',
      headers:{'content-type':'application/json',...(csrf && {'x-subkit-csrf':csrf})},
      body:body && JSON.stringify(body),
    });
    return {status:response.status,body:await response.json()};
  }, {path,body,csrf});
  assert.ok(response.status>=200 && response.status<300, 'Operator session HTTP '+response.status);
  return response.body;
};

const fixtureEvents = [];
function receive(label, phase) {
  const item = {label, phase, at: new Date().toISOString()};
  fixtureEvents.push(item);
  appendFileSync(join(output, 'receiver.jsonl'), JSON.stringify(item) + '\n');
}
const fixture = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const send = body => {
    res.writeHead(200, {'content-type':'application/json'});
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && url.pathname === '/status') return send({ok:true});
  if (req.method === 'POST' && url.pathname === '/receipt') {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      let payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { res.writeHead(400).end(); return; }
      if (!['control','restart'].includes(payload.label)) {res.writeHead(400).end();return;}
      receive(payload.label,'business-receipt');
      send({receipt:'signed-engine-restart-' + payload.label});
    });
    return;
  }
  res.writeHead(404).end();
});
await new Promise(resolve => fixture.listen(Number(process.env.QA_FIXTURE_PORT ?? 0), '127.0.0.1', resolve));
const fixtureOrigin = 'http://127.0.0.1:' + fixture.address().port;

async function execution(id,actor) {
  let read;
  for (let attempt = 0; attempt < 45; attempt++) {
    read = await http('/v1/executions/' + id, {auth:true,actor});
    if (read.status === 200 && !['running','queued'].includes(read.body.status)) return read;
    await sleep(400);
  }
  return read;
}

try {
  await operatorPage.goto(base,{waitUntil:'domcontentloaded'});
  await operatorPage.getByTestId('auth-provider-api-key').click();
  const field = operatorPage.locator('input[name="api_key"]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type="submit"]').click();
  await operatorPage.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const {csrf_token:csrf} = await session('/v1/cockpit/bootstrap');
  const who = await session('/v1/identity/whoami');
  assert.equal((await http('/v1/settings/egress.mode',{auth:true,method:'PUT',body:{value:'permissive'}})).status,200);
  const connector = await http('/v1/connectors',{auth:true,body:{
    name:'Synthetic restart receipt',slug:'qa-restart-receipt',driver:'http',auth_type:'none',
    environment:'dev',base_url:fixtureOrigin,
    config:{probe_endpoint:{method:'GET',path:'/status',expected_status:[200,200]}},
  }});
  assert.equal(connector.status,201);
  const draft = await http('/v1/workflows/drafts',{auth:true,body:{definition:{
    name:'Synthetic supervised restart delivery',slug:'qa-supervised-restart-delivery',
    execution_privacy:'sensitive',
    input_schema:{type:'object',required:['label'],properties:{label:{type:'string',enum:['control','restart']}}},
    steps:[
      {id:'receipt',kind:'request',method:'POST',connector_id:connector.body.id,path:'/receipt',
        headers:{'Content-Type':'application/json'},body:{label:'${input.label}'},
        boundary:{variables:{},max_body_bytes:1024,max_calls:1}},
    ],
  }}});
  assert.equal(draft.status,201);
  const workflow = '/v1/workflows/' + draft.body.workflow_id;
  const preview = await http(workflow + '/versions/' + draft.body.version_id + '/authority-preview?environment=dev',
    {auth:true});
  assert.equal(preview.status,200);
  const authority = await session(workflow + '/execution-authorities',{
    workflow_version_id:draft.body.version_id,execution_environment:'dev',
    expected_manifest_digest:preview.body.digest,...preview.body.suggested_bounds,max_runs:4,
    activation:{expected_current_version_id:null},
  },csrf);

  const user=await http('/v1/identity/users',{auth:true,body:{email:'crash-readback@example.test',
    display_name:'Crash readback operator',role:'admin'}});
  assert.equal(user.status,201);
  const issued=await http('/v1/identity/api-keys',{auth:true,body:{owner_kind:'user',owner_id:user.body.id,name:'Crash readback'}});
  assert.equal(issued.status,201);
  const peer=issued.body.plaintext_key;
  assert.notEqual((await http('/v1/identity/whoami',{auth:true,actor:peer})).body.id,who.id);
  const payload=label=>({source:'saved',workflow_id:draft.body.workflow_id,input:{label},
      hold_writes:false,async:true,execution_authority_id:authority.id});
  const headers=label=>({'x-subkit-environment':'dev','Idempotency-Key':'replay-after-crash-'+label});
  const direct=label=>http('/v1/executions',{auth:true,headers:headers(label),body:payload(label)});
  const control=await direct('control');
  assert.equal(control.status,202);
  assert.equal((await execution(control.body.execution_id,key)).body.status,'succeeded');
  const bootRoute='/v1/system/restart-status';
  const boot=await http(bootRoute,{auth:true,actor:peer});
  assert.equal(boot.status,200);

  let upstream;
  const proxy=createServer(async (request,response)=>{
    try {
      assert.equal(request.url,'/v1/executions');
      assert.equal(request.method,'POST');
      const parts=[];
      for await (const part of request) parts.push(part);
      upstream=await http(request.url,{auth:true,
        headers:{'Idempotency-Key':request.headers['idempotency-key'],'x-subkit-environment':'dev'},
        body:JSON.parse(Buffer.concat(parts).toString('utf8'))});
      response.destroy();
    } catch {
      response.writeHead(502).end();
    }
  });
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  let dropped=false;
  try {
    await fetch('http://127.0.0.1:'+proxy.address().port+'/v1/executions',{
      method:'POST',body:JSON.stringify(payload('restart')),headers:headers('restart'),signal:AbortSignal.timeout(18000)});
  } catch (error) {
    dropped=error.cause?.code==='UND_ERR_SOCKET';
    assert.ok(dropped,'The caller must experience the intentional response loss');
  } finally {
    proxy.closeAllConnections();
    await new Promise(resolve=>proxy.close(resolve));
  }
  assert.ok(dropped && upstream?.status===202);
  const id=upstream.body.execution_id;
  const settled=await execution(id,peer);
  assert.equal(settled.body.status,'succeeded');
  assert.equal(fixtureEvents.filter(row=>row.label==='restart').length,1);
  const killAt=new Date().toISOString();
  process.kill(Number(process.env.QA_OPERATOR_PID),'SIGKILL');
  let afterBoot;
  for (let i=0;i<100;i++) {
    try {
      const candidate=await http(bootRoute,{auth:true,actor:peer});
      if (candidate.status===200 && candidate.body.boot_id!==boot.body.boot_id) {
        afterBoot=candidate;
        break;
      }
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await sleep(250);
  }
  assert.ok(afterBoot,'Launcher must report a new reachable Engine boot');
  const replay=await direct('restart');
  const readback=await execution(id,peer);
  const peerResult=await http('/v1/executions/'+id+'/result',{auth:true,actor:peer});
  const result=await http('/v1/executions/'+id+'/result',{auth:true,actor:key});
  const historyRoute='/v1/executions?workflow_id='+draft.body.workflow_id+'&limit=10';
  const history=await http(historyRoute,{auth:true,actor:peer});
  assert.equal(history.status,200);
  const launcher=JSON.parse(readFileSync(join(output,'launcher.json')));
  if (replay.body.execution_id && replay.body.execution_id!==id) await execution(replay.body.execution_id,key);
  const final=await http(historyRoute,{auth:true,actor:peer});
  assert.equal(final.status,200);
  const executions=final.body.items.map(row=>({id:row.id,status:row.status}));
  await screenshot('history-after-crash-replay',historyRoute,peer,data=>data.items.length===executions.length);
  const effects=fixtureEvents.filter(row=>row.label==='restart').length;
  const actual={upstreamStatus:upstream.status,id,dropped,killAt,oldBoot:boot.body.boot_id,newBoot:afterBoot.body.boot_id,
    launcher,replay:{status:replay.status,id:replay.body.execution_id,replayed:replay.body.idempotent_replay,code:replay.body.code},
    readback:{status:readback.status,state:readback.body.status},result:{status:result.status,peerStatus:peerResult.status,peerCode:peerResult.body.code,
      receipt:JSON.stringify(result.body).includes('signed-engine-restart-restart')},executions,effects};
  const passed=launcher.observedOldExit===137 && [200,202].includes(replay.status) && replay.body.execution_id===id &&
    replay.body.idempotent_replay===true && readback.body.status==='succeeded' && peerResult.status===403 && typeof peerResult.body.code==='string' && result.status===200 && actual.result.receipt &&
    executions.length===2 && executions.some(record=>record.id===id) && effects===1;
  goal('api-caller-replays-accepted-execution-after-lost-response-and-engine-crash',
    'After an accepted execution loses its response and the Engine crashes, sending the same Idempotency-Key to the recovered Engine returns the original ID and does not start a second execution or dispatch.',
    actual,passed);
  await sleep(200);
  const logs=engineEvents().filter(row=>row.execution_id===id || row.path?.startsWith('/v1/executions') || row.path===bootRoute)
    .map(row=>({at:row.ts,route:row.path ?? null,status:row.status_code ?? row.status ?? null,method:row.method ?? null,
      executionId:row.execution_id ?? null,action:row.action,trace:row.trace_id ?? null}));
  const claimed=wire.filter(row=>row.route.startsWith('/v1/executions') || row.route===bootRoute);
  const missing=claimed.filter(row=>!row.trace || !logs.some(event=>event.trace===row.trace && event.status===row.status &&
    event.route===row.route.split('?')[0] && event.method===row.method));
  writeFileSync(join(output,'engine-http.jsonl'),logs.map(row=>JSON.stringify(row)).join('\n')+'\n');
  writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:claimed,missing},null,2)+'\n');
  assert.equal(missing.length,0);
  assert.ok(logs.some(row=>row.executionId===id));
  if (!passed) process.exitCode=1;
} finally {
  await operatorBrowser.close();
  fixture.closeAllConnections();
  await new Promise(resolve=>fixture.close(resolve));
}
