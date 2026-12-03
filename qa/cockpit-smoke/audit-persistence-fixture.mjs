import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const { QA_BASE, QA_RUNTIME, SUBKIT_BOOTSTRAP_KEY } = process.env;
assert.equal(new URL(QA_BASE).hostname, '127.0.0.1');
const nonce = crypto.randomUUID().slice(0, 8);
async function api(method, path, expected, key, body) {
  const response = await fetch(QA_BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json();
  if (![].concat(expected).includes(response.status)) {
    throw new Error(method + ' ' + new URL(path, QA_BASE).pathname + ' returned ' + response.status + ' (' + (result.code || 'unknown') + ')');
  }
  return result;
}

const boot = await api('POST','/v1/bootstrap/complete',200,null,{
  token:SUBKIT_BOOTSTRAP_KEY, admin_email:'audit-admin@subkit-qa.example',
  tenant_name:'Cloud Audit QA', llm_provider:'mock', llm_api_key:'mock',
});
const operator = boot.api_key;
const role = await api('POST','/v1/rbac/roles',201,operator,{name:'qa-auditor-'+nonce});
await api('POST','/v1/rbac/roles/'+role.id+'/permissions',200,operator,{permission:'audit:read'});
const user = await api('POST','/v1/identity/users',201,operator,{
  email:'auditor-'+nonce+'@subkit-qa.example',display_name:'QA Auditor',role:'member',invite:{},
});
await api('POST','/v1/identity/invites/redeem',200,null,{token:user.invite.plaintext_token});
await api('POST','/v1/rbac/users/'+user.id+'/role',200,operator,{role_id:role.id});
const { plaintext_key: auditorKey } = await api('POST','/v1/identity/api-keys',201,operator,{
  owner_kind:'user',owner_id:user.id,name:'QA Auditor browser',expires_at:new Date(Date.now()+3600000).toISOString(),
});
const seedStart = new Date().toISOString();
const workflow = await api('POST','/v1/workflows',201,operator,{
  name:'QA Audit Control '+nonce,slug:'qa-audit-control-'+nonce,input_schema:{type:'object'},
  steps:[{id:'result',kind:'transform',language:'javascript',expression:'return 1;'}],
});
const day = new Date(Date.now()+3*86400000);
const cron = [day.getUTCMinutes(),day.getUTCHours(),day.getUTCDate(),day.getUTCMonth()+1,'*'].join(' ');
const schedule = await api('POST','/v1/schedules',[200,201],operator,{
  workflow_id:workflow.id,cron,timezone:'UTC',execution_mode:'dev',paused:true,input:{},
});
assert.equal(schedule.paused,true);
const original = await api('GET','/v1/settings/log.level',200,operator);
const changed = original.value === 'warn' ? 'info' : 'warn';
const written = await api('PUT','/v1/settings/log.level',200,operator,{value:changed});
assert.equal(written.value,changed);
const readBack = await api('GET','/v1/settings/log.level',200,operator);

const expected = [
  ['settings.changed','log.level'],
  ['schedule.created',schedule.id],
  ['workflow.created',workflow.id],
];
const events = {};
const clean = ({id,ts,action,resource_type,resource_id,result,changed_fields}) =>
  ({id,ts,action,resource_type,resource_id,result,changed_fields});
for (const [action, resource] of expected) {
  const query = new URLSearchParams({action,ts_from:seedStart});
  const found = await api('GET','/v1/audit-log?'+query,200,auditorKey);
  const entry = found.items.find(item => item.action === action && (resource === null || item.resource_id === resource));
  assert.ok(entry, action + ' absent from individual auditor API read (' + found.items.length + ' rows)');
  assert.equal(entry.result,'success');
  const detail = await api('GET','/v1/audit-log/'+entry.id,200,auditorKey);
  assert.deepEqual(clean(detail),clean(entry));
  events[action] = clean(entry);
}
writeFileSync(QA_RUNTIME+'/audit-fixture.json',JSON.stringify({auditorKey,events},null,2),{mode:0o600});
writeFileSync(QA_RUNTIME+'/evidence/seed-audit-api.json',JSON.stringify({seedStart,events,repeatable_detail_reads:true,setting:{path:'log.level',original:original.value,acknowledged:written.value,immediate_read_back:readBack.value},schedule:{id:schedule.id,paused:schedule.paused,cron}},null,2)+'\n');
console.log('Verified individual API events:',Object.keys(events).join(', '));
