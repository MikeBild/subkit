import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli, QA_OPERATOR_PID: pid} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-doctor-readiness-[a-z0-9]+$/);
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
  wire.push({method: method ?? (body === undefined ? 'GET' : 'POST'), route: path, status: resp.status, trace, auth});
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


function compose(...args) {
  execFileSync('docker',['compose','-p',project,'-f',join(runtime,'evidence/docker-compose.yml'),...args],
    {stdio:'ignore',timeout:80000});
}

function doctor(phase) {
  const run=spawnSync(cli,['doctor','--json'],{
    env:{...process.env,HOME:join(runtime,'home'),SUBKIT_ENGINE_URL:base,
      SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1'},encoding:'utf8',timeout:50000,
  });
  assert.equal(run.error,undefined);
  const payload=JSON.parse(run.stdout);
  const check=payload.checks.find(row=>row.name==='reachability');
  assert.ok(check);
  const sanitize = text => String(text ?? '').replaceAll(base,'[isolated engine]')
    .replace(/postgres(?:ql)?:\/\/\S+/gi,'[database address]');
  const observed={phase,exit:run.status,overall:payload.overall,
    reachable:check.status,detail:sanitize(check.detail),hint:sanitize(check.hint),keySet:payload.profile.api_key_set};
  appendFileSync(join(output,'cli-trace.jsonl'),JSON.stringify(observed)+'\n');
  return observed;
}

async function snapshot(phase) {
  const [live,ready]=await Promise.all([http('/health'),http('/ready')]);
  process.kill(Number(pid),0);
  return {phase,health:live.status,healthState:live.body.status,ready:ready.status,
    database:ready.body.checks?.database,failing:ready.body.failing};
}

async function screenshot(name, status, database) {
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    const response=await page.goto(base+'/ready');
    assert.equal(response.status(),status);
    assert.equal((await response.json()).checks.database,database);
    await page.screenshot({path:join(output,name+'.png')});
  } finally {
    await browser.close();
  }
}

const before=await snapshot('baseline');
assert.deepEqual([before.health,before.ready,before.database],[200,200,'pass']);
const cliBefore=doctor('baseline');
assert.equal(cliBefore.reachable,'ok');
assert.equal(cliBefore.keySet,true);
let outage, cliDuring, authenticatedDuring;
try {
  compose('stop','postgres');
  outage=await snapshot('database stopped');
  assert.deepEqual([outage.health,outage.ready,outage.database],[200,503,'fail']);
  assert.deepEqual(outage.failing,['database']);
  cliDuring=doctor('database stopped');
  const [authHealth,authReady]=await Promise.all([http('/health',{auth:true}),http('/ready',{auth:true})]);
  authenticatedDuring={health:authHealth.status,healthCode:authHealth.body.code,ready:authReady.status,
    readyCode:authReady.body.code,readyDatabase:authReady.body.checks?.database};
  await screenshot('readiness-during-outage',503,'fail');
} finally {
  compose('up','-d','--wait','--wait-timeout','60','postgres');
}
let after=await snapshot('database restored');
for (let attempt=0; after.ready!==200 && attempt<8; attempt++) {
  await sleep(500);
  after=await snapshot('database restored');
}
assert.deepEqual([after.health,after.ready,after.database],[200,200,'pass']);
const cliAfter=doctor('database restored');
assert.equal(cliAfter.reachable,'ok');
await screenshot('readiness-after-recovery',200,'pass');
const recognizesDatabase=cliDuring.exit===2 && cliDuring.reachable==='blocked' &&
  /live=ok/.test(cliDuring.detail) && /database=fail/.test(cliDuring.detail) &&
  /DATABASE_URL.*PostgreSQL/.test(cliDuring.hint);
goal('operator-doctor-identifies-database-behind-live-engine-as-not-ready',
  'Doctor identifies a live Engine with a failed database readiness check, advises DATABASE_URL and PostgreSQL, then reopens as reachable after recovery.',
  {before,outage,after,cliBefore,cliDuring,cliAfter,authenticatedDuring,sameEngineProcess:true},
  recognizesDatabase);
await sleep(200);
const proof = readFileSync(join(runtime,'engine.private.log'),'utf8').split('\n').flatMap(line=>{
  try {return [JSON.parse(line)];} catch {return [];}
}).filter(row=>row.module==='http' && ['/health','/ready'].includes(row.path) &&
  Number.isInteger(row.status_code ?? row.status)).map(row=>({at:row.ts,route:row.path,
    status:row.status_code ?? row.status,method:row.method,action:row.action,
    trace:row.trace_id ?? null,executionId:row.execution_id ?? null}));
const claimed=wire.filter(row=>['/health','/ready'].includes(row.route));
const missing=claimed.filter(row=>!row.trace || !proof.some(event=>event.trace===row.trace &&
  event.route===row.route && event.status===row.status && event.method===row.method));
writeFileSync(join(output,'engine-http.jsonl'),proof.map(row=>JSON.stringify(row)).join('\n')+'\n');
writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:claimed,missing},null,2)+'\n');
assert.equal(missing.length,0);
if (!recognizesDatabase) process.exitCode=1;
