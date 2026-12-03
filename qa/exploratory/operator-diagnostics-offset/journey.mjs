import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-diagnostics-offset-[a-z0-9]+$/);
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

const created=await http('/v1/identity/users',{auth:true,body:{email:'diagnostics-second-reader@example.test',
  display_name:'Second readback operator',role:'admin'}});
assert.equal(created.status,201);
const issued=await http('/v1/identity/api-keys',{auth:true,body:{owner_kind:'user',
  owner_id:created.body.id,name:'Diagnostics readback'}});
assert.equal(issued.status,201);
const peer=issued.body.plaintext_key;
const identities=await Promise.all([key,peer].map(actor=>http('/v1/identity/whoami',{auth:true,actor})));
assert.ok(identities.every(item=>item.status===200));
assert.notEqual(identities[0].body.id,identities[1].body.id);


const route='/v1/diagnostics/errors';
const query=since=>route+'?'+new URLSearchParams({since,limit:'20'});
const utc='2026-11-24T07:00:00.000Z';
const positiveOffset='2026-11-24T12:45:00.000+05:45';
const negativeOffset='2026-11-24T00:00:00.000-07:00';
assert.ok([positiveOffset,negativeOffset].every(value=>new Date(value).toISOString()===utc));
function cliRead(since) {
  const argv=['diagnostics','errors','--since',since,'--limit','20','--json'];
  const started=Date.now();
  const result=spawnSync(cli,argv,{encoding:'utf8',timeout:20000,
    env:{...process.env,HOME:join(runtime,'home'),SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1'}});
  assert.ok(!result.error,'Signed CLI process must run');
  let body=null;
  try {body=JSON.parse(result.stdout);} catch {}
  return {started,ended:Date.now(),exit:result.status,body,stdout:result.stdout,stderr:result.stderr};
}
const utcHTTP=await http(query(utc),{auth:true,actor:peer});
const utcCLI=cliRead(utc);
assert.equal(utcHTTP.status,200);
assert.ok(Array.isArray(utcHTTP.body.items));
assert.equal(utcCLI.exit,0);
assert.deepEqual(utcCLI.body,utcHTTP.body);
const malformed=await http(query('invalid-date'),{auth:true,actor:peer});
assert.ok(malformed.status===400 && typeof malformed.body.code==='string');
const offsets=[];
for (const since of [positiveOffset,negativeOffset]) {
  const observer=await http(query(since),{auth:true,actor:peer});
  const command=cliRead(since);
  offsets.push({since,http:{status:observer.status,body:observer.body},cli:command});
}
const reread=await http(query(utc),{auth:true,actor:peer});
assert.equal(reread.status,200);
assert.deepEqual(reread.body,utcHTTP.body);
await screenshot('offset-query-after-diagnostics-request',query(positiveOffset),peer,body=>
  JSON.stringify(body)===JSON.stringify(offsets[0].http.body));
const passed=offsets.every(value=>value.http.status===200 && value.cli.exit===0 &&
  JSON.stringify(value.http.body)===JSON.stringify(utcHTTP.body) &&
  JSON.stringify(value.cli.body)===JSON.stringify(utcHTTP.body));
goal('operator-reopens-error-diagnostics-with-equivalent-offset-time',
  'Equivalent ISO timestamps with UTC and numeric offsets are accepted as the diagnostic lower bound in signed CLI and HTTP. A malformed timestamp is refused.',
  {utc,utcHTTP:{status:utcHTTP.status,body:utcHTTP.body},utcCLI,offsets,
    malformed:{status:malformed.status,body:malformed.body},reread:{status:reread.status,body:reread.body}},passed);
await sleep(200);
const log=readFileSync(join(runtime,'engine.private.log'),'utf8').split('\n').flatMap(line=>{
  try {return [JSON.parse(line)];} catch {return [];}
}).filter(row=>row.path===route).map(row=>({
  at:row.ts,route:row.path,status:row.status_code ?? row.status ?? null,method:row.method ?? null,
  action:row.action,trace:row.trace_id ?? null,executionId:row.execution_id ?? null}));
const asserted=wire.filter(row=>row.route.startsWith(route));
const missing=asserted.filter(req=>!req.trace || !log.some(line=>line.trace===req.trace &&
    line.route===route && line.method===req.method && line.status===req.status));
const expectedCli=[{status:200,call:utcCLI},...offsets.map(value=>({status:value.http.status,call:value.cli}))];
const directTrace=new Set(asserted.map(row=>row.trace));
for (const {status,call} of expectedCli) {
  const row=log.find(row=>row.action==='request.telemetry' && !directTrace.has(row.trace) && row.status===status &&
    Date.parse(row.at)>=call.started && Date.parse(row.at)<=call.ended);
  assert.ok(row,'The CLI read must appear in the timestamped Engine telemetry during the CLI process');
  call.engineTrace=row.trace;
}
writeFileSync(join(output,'engine-http.jsonl'),log.map(row=>JSON.stringify(row)).join('\n')+'\n');
writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:asserted,missing},null,2)+'\n');
assert.equal(missing.length,0);
if (!passed) process.exitCode=1;
