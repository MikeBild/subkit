import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-restart-active-[a-z0-9]+$/);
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
  const {chromium} = await import('playwright');
  const browser = await chromium.launch({executablePath: '/usr/bin/chromium', args: ['--no-sandbox']});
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

const path = '/v1/system/restart-status';
const restartPath = '/v1/system/restart';
const state = async actor => {
  const result = await http(path, {auth: true, actor});
  assert.equal(result.status, 200);
  return result.body;
};
const patch = (expected_revision, changes) => http('/v1/settings', {auth:true, method:'PATCH',
  body: {scope:'global', expected_revision, changes}});
const revisionActivate = revision => http('/v1/settings/revisions/' + revision + '/activate',
  {auth:true, method:'POST'});
const parse = value => JSON.parse(String(value));
function runCli(...args) {
  const child = spawn(cli,args, {env:{...process.env,HOME:join(runtime,'home'), SUBKIT_ENGINE_URL:base,
    SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1'}, stdio:['ignore','pipe','pipe']});
  let bytes = '';
  child.stdout.on('data', part => {bytes += part;});
  child.stderr.resume();
  const ended = new Promise((resolve,reject) => {
    const timer = setTimeout(() => child.kill('SIGTERM'), 250000);
    child.once('error',reject);
    child.once('close',(exit,signal) => {
      clearTimeout(timer);
      try {resolve({exit,signal,body:parse(bytes)});} catch {resolve({exit,signal,body:{}});}
    });
  });
  return ended;
}
function engineEvents() {
  return readFileSync(join(runtime, 'engine.private.log'), 'utf8').split('\n').flatMap(line => {
    try {return [JSON.parse(line)];} catch {return [];}
  });
}
async function firstAcceptance(after) {
  for (let attempt=0; attempt<500; attempt++) {
    const hit=engineEvents().slice(after).find(line=>line.action==='request.completed' &&
        line.path===restartPath && line.method==='POST' && line.status===202);
    if (hit) return hit;
    await sleep(12);
  }
  throw new Error('A CLI restart acceptance was not observed');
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
  const data = await response.json();
  if (!response.ok) record({event:'setup-refusal',route:path,status:response.status,
    code:typeof data.code==='string' && /^[a-z_]+$/.test(data.code) ? data.code : null});
  assert.ok(response.ok, 'Local operator session HTTP ' + response.status);
  return data;
};
const {csrf_token: csrf} = await session('/v1/cockpit/bootstrap');
const who = await session('/v1/identity/whoami');
key = (await session('/v1/identity/api-keys',
  {name: 'QA operator key', owner_kind: 'user', owner_id: who.id}, csrf)).plaintext_key;
assert.ok(key);
writeFileSync(keyPath, key, {mode: 0o600});



const fixtureEvents = [];
let openTarget;
function receive(label, phase) {
  const item = {label, phase, at: new Date().toISOString()};
  fixtureEvents.push(item);
  appendFileSync(join(output, 'receiver.jsonl'), JSON.stringify(item) + '\n');
}
const fixture = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const label = url.searchParams.get('label');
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
  if (!['control','restart'].includes(label)) {res.writeHead(400).end();return;}
  if (req.method === 'GET' && url.pathname === '/gate') {
    receive(label, 'entered');
    if (label === 'control') return send({stage:'before'});
    if (openTarget) {res.writeHead(409).end();return;}
    openTarget = () => {
      receive(label, 'released');
      openTarget = null;
      send({stage:'before'});
    };
    return;
  }
  res.writeHead(404).end();
});
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const fixtureOrigin = 'http://127.0.0.1:' + fixture.address().port;

async function execution(id) {
  let read;
  for (let attempt = 0; attempt < 45; attempt++) {
    read = await http('/v1/executions/' + id, {auth:true});
    if (read.status === 200 && !['running','queued'].includes(read.body.status)) return read;
    await sleep(400);
  }
  return read;
}

try {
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
      {id:'gate',kind:'request',method:'GET',connector_id:connector.body.id,path:'/gate',
        query:{label:'${input.label}'}},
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
  const launch = label => http('/v1/executions',{auth:true,headers:{'x-subkit-environment':'dev'},
    body:{source:'saved',workflow_id:draft.body.workflow_id,
      input:{label},hold_writes:false,async:true,idempotency_key:'restart-active-' + label,
      execution_authority_id:authority.id}});
  const control = await launch('control');
  if (control.status !== 202) record({event:'setup-refusal',route:'/v1/executions',status:control.status,code:control.body.code});
  assert.equal(control.status,202);
  assert.equal((await execution(control.body.execution_id)).body.status,'succeeded');
  const controlResult=await http('/v1/executions/' + control.body.execution_id + '/result',{auth:true});
  assert.equal(controlResult.status,200);
  assert.ok(JSON.stringify(controlResult.body).includes('signed-engine-restart-control'));
  const baselineReceipts = fixtureEvents.filter(row => row.label === 'control' && row.phase === 'business-receipt').length;
  assert.equal(baselineReceipts,1);

  const boot=await state(key);
  const pending=await patch(boot.saved_revision,{'errors.ring_size':101,'server.restart_supervised':true});
  assert.equal(pending.status,200);
  assert.equal((await revisionActivate(pending.body.saved_revision)).body.activation_status,'restart_required');
  const accepted=await launch('restart');
  assert.equal(accepted.status,202);
  const id=accepted.body.execution_id;
  assert.match(id,/^[0-9a-f-]{36}$/);
  for (let attempt=0; !openTarget && attempt<100; attempt++) await sleep(100);
  assert.ok(openTarget,'The target step must be in flight before restart');
  const logStart=engineEvents().length;
  const waiting=runCli('system','restart','--wait','--json');
  const acceptance=await firstAcceptance(logStart);
  assert.ok(openTarget,'The accepted restart must overlap the open step');
  openTarget();

  const waited=await waiting;
  const after=await state(key);
  const reopened=await execution(id);
  const finished=await http('/v1/executions/' + id + '/result',{auth:true});
  const trace=engineEvents().filter(row => row.execution_id === id);
  const requests=fixtureEvents.filter(row => row.label==='restart');
  const effects=requests.filter(row=>row.phase==='business-receipt').length;
  const firstOpenAt=requests.find(row=>row.phase==='entered').at;
  const releaseAt=requests.find(row=>row.phase==='released').at;
  const activeDuringRestart=firstOpenAt<=acceptance.ts && acceptance.ts<=releaseAt;
  const launcher=parse(readFileSync(join(output,'launcher.json')));
  await screenshot('reopened-execution','/v1/executions/' + id,key,body=>body.id===id);
  const actual={executionId:id,baselineReceipts,activeDuringRestart,
    engineAcceptedAt:acceptance.ts,enteredAt:firstOpenAt,releasedAt:releaseAt,received:effects,
    cliExit:waited.exit,cliOutcome:waited.body.outcome,reopenedHttp:reopened.status,
    reopenedStatus:reopened.body.status,resultHttp:finished.status,
    resultReceipt:JSON.stringify(finished.body).includes('signed-engine-restart-restart'),
    newBoot:after.boot_id!==boot.boot_id,launcher,executionEngineEvents:trace.length};
  goal('operator-reopen-in-flight-workflow-effect-after-supervised-restart',
    'The in-flight execution survives a supervised restart with the same ID and exactly one downstream receipt.',
    actual, actual.activeDuringRestart && waited.exit===0 && waited.body.outcome==='restarted' &&
    actual.newBoot && launcher.observedOldExit===75 && effects===1 && reopened.status===200 &&
    reopened.body.id===id && reopened.body.status==='succeeded' && finished.status===200 &&
    actual.resultReceipt && trace.length>0);

  const events=engineEvents();
  const logs=events.filter(row => row.execution_id===id || (
    row.action==='request.completed' && row.module==='http' &&
    (row.path?.startsWith('/v1/executions') || row.path?.startsWith('/v1/system/restart'))))
    .map(row=>({at:row.ts,route:row.path ?? null,status:row.status ?? null,method:row.method ?? null,
      executionId:row.execution_id ?? (row.path?.includes(id) ? id : null),action:row.action,
      trace:row.trace_id ?? null}));
  const claimed=wire.filter(row=>row.route.startsWith('/v1/executions') || row.route.startsWith('/v1/system/restart'));
  const missing=claimed.filter(row=>!row.trace || !logs.some(event=>event.trace===row.trace &&
    event.status===row.status && event.route===row.route && event.method===row.method));
  writeFileSync(join(output,'engine-http.jsonl'),logs.map(row=>JSON.stringify(row)).join('\n')+'\n');
  writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:claimed,missing},null,2)+'\n');
  assert.equal(missing.length,0);
} finally {
  openTarget?.();
  fixture.closeAllConnections();
  await new Promise(resolve => fixture.close(resolve));
}
