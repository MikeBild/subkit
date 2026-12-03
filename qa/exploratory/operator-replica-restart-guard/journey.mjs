import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';

const origins = {primary: process.env.QA_BASE, peer: process.env.QA_PEER_BASE};
const output = process.env.QA_OPERATOR_OUTPUT;
const wire = [];
const statusRoute = '/v1/system/restart-status';
const restartRoute = '/v1/system/restart';

async function call(replica, method, route, key, body) {
  const response = await fetch(origins[replica] + route, {
    method, signal: AbortSignal.timeout(12000),
    headers: {'content-type':'application/json', ...(key && {authorization:'Bearer '+key})},
    ...(body !== undefined && {body:JSON.stringify(body)}),
  });
  const data = await response.json();
  if (key && route !== '/v1/identity/api-keys' && route !== '/v1/identity/users') {
    wire.push({replica,method,route,status:response.status,code:data.code,
      trace:response.headers.get('traceparent')?.split('-')[1] ?? null});
  }
  return {status:response.status,data};
}

const boot = await call('primary','POST','/v1/bootstrap/complete',null,{
  token:readFileSync('bootstrap-token','utf8'),admin_email:'replica@subkit-qa.example',
  tenant_name:'Synthetic two-replica QA',llm_provider:'mock',llm_api_key:'mock',
});
assert.ok([200,201].includes(boot.status));
async function issueFor(user, label) {
  const issue = await call('primary','POST','/v1/identity/api-keys',boot.data.api_key,{
    owner_kind:'user',owner_id:user,name:label,expires_at:new Date(Date.now()+3600000).toISOString(),
  });
  assert.ok([200,201].includes(issue.status));
  return issue.data.plaintext_key;
}
const key = await issueFor(boot.data.user_id,'First operator');
const user = await call('primary','POST','/v1/identity/users',key,{
  email:'peer@subkit-qa.example',display_name:'Second operator',role:'admin',
});
assert.equal(user.status,201);
const peer = await issueFor(user.data.id,'Second operator');
const status = async (replica, actor) => {
  const response = await call(replica,'GET',statusRoute,actor);
  assert.equal(response.status,200);
  return response.data;
};
const first = await status('primary',key);
const second = await status('peer',peer);
assert.notEqual(first.boot_id,second.boot_id);
const saved = await call('primary','PATCH','/v1/settings',key,{
  scope:'global',expected_revision:first.saved_revision,
  changes:{'server.restart_supervised':true,'errors.ring_size':107},
});
assert.equal(saved.status,200);
const revision = saved.data.saved_revision;
const activated = await call('primary','POST','/v1/settings/revisions/'+revision+'/activate',key);
assert.equal(activated.status,200);
assert.equal(activated.data.activation_status,'restart_required');
const before = await status('peer',peer);
assert.ok(before.restart_supervised && before.saved_revision === revision && before.saved_revision !== before.active_revision);
assert.ok(before.pending_restart_fields.includes('errors.ring_size'));
const refused = await call('primary','POST',restartRoute,key);
const read = async (replica, actor) => {
  try {return await status(replica,actor);}
  catch (error) {return {unavailable:error.name};}
};
const after = {primary:await read('primary',peer),peer:await read('peer',peer)};
const unchanged = (actual, previous) => actual.boot_id === previous.boot_id &&
  actual.saved_revision === revision && actual.active_revision === before.active_revision &&
  actual.pending_restart_fields?.includes('errors.ring_size');
const passed = refused.status === 409 && refused.data.code === 'multiple_replicas' &&
  unchanged(after.primary,first) && unchanged(after.peer,second);
const result = {journeys:[{id:'operator-preserves-live-replicas-when-self-restart-is-refused',
  expected:'With a supervised revision pending and two live Engines, requesting restart returns HTTP 409 multiple_replicas. Both boot IDs and the pending revision remain intact.',
  actual:{refusal:{status:refused.status,code:refused.data.code},first,second,before,after},
  status:passed?'passed':'failed'}],wire};

const browser = await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try {
  const page = await browser.newPage({extraHTTPHeaders:{authorization:'Bearer '+peer}});
  const response = await page.goto(origins.peer+statusRoute);
  assert.equal(response.status(),200);
  assert.equal((await response.json()).boot_id,after.peer.boot_id);
  await page.screenshot({path:output+'/peer-status-after-restart-request.png'});
} finally {await browser.close();}
await delay(200);
const rawLogs = {
  primary: execFileSync('docker',['compose','-p',process.env.QA_REPLICA_PROJECT,
    '-f','evidence/docker-compose.yml','logs','--no-color','--no-log-prefix','engine'],{encoding:'utf8'}),
  peer: execFileSync('docker',['logs',process.env.QA_REPLICA_PEER],{encoding:'utf8'}),
};
const logs = Object.keys(origins).flatMap(replica => rawLogs[replica].split('\n')
  .flatMap(line=>{try {return [JSON.parse(line)];} catch {return [];}})
  .filter(line=>line.path?.startsWith('/v1/system/restart') || line.path?.startsWith('/v1/settings'))
  .map(line=>({replica,at:line.ts,route:line.path,status:line.status_code ?? line.status ?? null,
    method:line.method ?? null,trace:line.trace_id ?? null,executionId:line.execution_id ?? null,action:line.action})));
result.missing = wire.filter(call=>!call.trace || !logs.some(line=>line.replica===call.replica &&
  line.route===call.route && line.method===call.method && line.status===call.status && line.trace===call.trace));
writeFileSync(output+'/engine-http.jsonl',logs.map(row=>JSON.stringify(row)).join('\n')+'\n');
writeFileSync(output+'/result.json',JSON.stringify(result,null,2)+'\n');
assert.equal(result.missing.length,0);
if (!passed) process.exitCode=1;
