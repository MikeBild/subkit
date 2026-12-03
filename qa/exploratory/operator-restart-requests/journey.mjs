import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-restart-requests-[a-z0-9]+$/);
const keyPath = join(runtime, 'operator-key');
const record = data => appendFileSync(join(output, 'runtime.jsonl'),
  JSON.stringify({...data, at: new Date().toISOString()}) + '\n');
let key;
const outcomes = [];
const wire = [];

async function http(path, {auth = false, body, method, actor = key} = {}) {
  const resp = await fetch(base + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {connection: 'close', ...(auth && {authorization: 'Bearer ' + actor}), ...(body !== undefined && {'content-type': 'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(14000),
  });
  const trace = resp.headers.get('traceparent')?.split('-')[1] ?? null;
  wire.push({method: method ?? (body === undefined ? 'GET' : 'POST'), route: path, status: resp.status, trace});
  return {status: resp.status, cache: resp.headers.get('cache-control'),
    retry: resp.headers.get('retry-after'), body: await resp.json().catch(() => ({}))};
}

function subkit(...args) {
  return execFileSync(cli, args, {
    env: {...process.env, HOME: join(runtime, 'home'), SUBKIT_ENGINE_URL: base,
      SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1'},
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
  });
}

function goal(id, expected, actual, passed) {
  const verdict = passed ? 'passed' : 'failed';
  outcomes.push({id, expected, actual, status: verdict});
  record({event: 'goal', ...outcomes.at(-1)});
}

async function exercise(label, execute) {
  try {
    await execute();
  } catch (error) {
    record({event: 'interrupted', label, kind: error.name, code: error.code ?? null});
  }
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
function save(name, value) {
  writeFileSync(join(runtime,name),JSON.stringify(value,null,2)+'\n',{mode:0o600});
}
function load(name) {return parse(readFileSync(join(runtime,name)));}

if (process.argv[2] === 'before') {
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


  const created=await http('/v1/identity/users',{auth:true,body:{email:'second-restart-operator@example.test',
    display_name:'Second restart operator',role:'admin'}});
  assert.equal(created.status,201);
  const issued=await http('/v1/identity/api-keys',{auth:true,body:{owner_kind:'user',
    owner_id:created.body.id,name:'Restart operator peer'}});
  assert.equal(issued.status,201);
  const peer=issued.body.plaintext_key;
  writeFileSync(join(runtime,'peer-key'),peer,{mode:0o600});
  const boot=await state(key);
  const pending=await patch(boot.saved_revision,{'errors.ring_size':101});
  assert.equal(pending.status,200);
  const activated=await revisionActivate(pending.body.saved_revision);
  assert.equal(activated.body.activation_status,'restart_required');

  const refused=await runCli('system','restart','--wait','--json');
  const peerUnchanged=await state(peer);
  await screenshot('refused-restart-retains-pending',path,peer,data=>
    data.boot_id===boot.boot_id && data.saved_revision===pending.body.saved_revision);
  goal('operator-keeps-pending-settings-when-unsupervised-restart-is-refused',
    'The unsupervised CLI restart is refused with not_supervised. The pending revision and boot identity remain unchanged.',
    {cliExit:refused.exit,cliCode:refused.body.code,accepted:refused.body.accepted,
     sameBoot:peerUnchanged.boot_id===boot.boot_id, savedRevision:peerUnchanged.saved_revision,
     activeRevision:peerUnchanged.active_revision,pending:peerUnchanged.pending_restart_fields},
    refused.exit===1 && refused.body.accepted===false && refused.body.code==='not_supervised' &&
    peerUnchanged.boot_id===boot.boot_id && peerUnchanged.saved_revision===pending.body.saved_revision &&
    peerUnchanged.active_revision===boot.active_revision && peerUnchanged.pending_restart_fields.includes('errors.ring_size'));

  const supervised=await patch(peerUnchanged.saved_revision,{'server.restart_supervised':true});
  assert.equal(supervised.status,200);
  assert.equal((await revisionActivate(supervised.body.saved_revision)).body.activation_status,'restart_required');
  const chosen=await state(peer);
  assert.equal(chosen.restart_supervised,true);
  const logStart=engineEvents().length;
  const waiting=runCli('system','restart','--wait','--json');
  await firstAcceptance(logStart);
  let duplicate;
  try {
    duplicate=await http(restartPath,{auth:true,method:'POST',actor:peer});
  } catch (error) {
    record({event:'interrupted',label:'concurrent request did not receive an Engine response',kind:error.name});
    duplicate={status:null,body:{}};
  }
  const cliWait=await waiting;
  save('before.json',{outcomes,wire,chosen:{boot:chosen.boot_id,saved:chosen.saved_revision},
    duplicate:{http:duplicate.status,code:duplicate.body.code},cliWait});
} else {
  key=readFileSync(keyPath,'utf8');
  const peer=readFileSync(join(runtime,'peer-key'),'utf8');
  const before=load('before.json');
  outcomes.push(...before.outcomes);
  wire.push(...before.wire);
  const after=await state(peer);
  const effective=parse(subkit('settings','get','errors.ring_size','--json')).value;
  const launch=parse(readFileSync(join(output,'launcher.json')));
  const newerBoot=after.boot_id!==before.chosen.boot;
  const postEvents=engineEvents().filter(line=>line.module==='http' && line.action==='request.completed' &&
      line.path===restartPath && line.method==='POST');
  await screenshot('new-boot-has-active-revision',path,peer,data=>
    data.boot_id===after.boot_id && data.active_revision===after.active_revision);
  goal('operators-concurrent-restart-requests-produce-a-single-boot',
    'The second operator receives restart_in_progress. The accepted request ends the old process with code 75 and the CLI succeeds after the new process applies the saved revision.',
    {duplicate:before.duplicate,cliExit:before.cliWait.exit,cliAccepted:before.cliWait.body.accepted,
     cliOutcome:before.cliWait.body.outcome,expectedRevision:before.chosen.saved,activeRevision:after.active_revision,
     savedRevision:after.saved_revision,newerBoot,effective,launcher:launch,restartResponses:postEvents.map(event=>event.status)},
    before.duplicate.http===409 && before.duplicate.code==='restart_in_progress' &&
    before.cliWait.exit===0 && before.cliWait.body.accepted===true && before.cliWait.body.outcome==='restarted' &&
    launch.observedOldExit===75 && launch.starts===2 && newerBoot &&
    after.active_revision===before.chosen.saved && after.saved_revision===after.active_revision &&
    effective===101 && postEvents.filter(event=>event.status===202).length===1);
  await sleep(200);
  const rows=engineEvents().filter(line=>line.module==='http' && line.action==='request.completed' &&
     (line.path?.startsWith('/v1/settings') || line.path?.startsWith('/v1/system/restart')))
    .map(line=>({at:line.ts,route:line.path,method:line.method,status:line.status,
      trace:line.trace_id ?? null,executionId:line.execution_id ?? null}));
  writeFileSync(join(output,'engine-http.jsonl'),rows.map(line=>JSON.stringify(line)).join('\n')+'\n');
  const assertions=wire.filter(row=>row.route.startsWith('/v1/settings') || row.route.startsWith('/v1/system/restart'));
  const missing=assertions.filter(row=>!row.trace || !rows.some(line=>line.trace===row.trace &&
    line.route===row.route && line.method===row.method && line.status===row.status));
  writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:assertions,missing},null,2)+'\n');
  assert.equal(missing.length,0);
}
