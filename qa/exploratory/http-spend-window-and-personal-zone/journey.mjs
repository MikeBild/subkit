import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
let cookie, prefix, csrf;
async function api(path, options = {}) {
  const { method = 'GET', body, key, session, headers, binary } = options;
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path,base).pathname, query: new URL(path,base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
}
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic setup preferences',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session={session:true};
  const signedInOwner=await ok(prefix+'/v1/identity/whoami',session);
  const owner=(await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
    owner_kind:'user',owner_id:signedInOwner.id,name:'Setup preferences write key',
  }},201)).plaintext_key;
  const route='/v1/identity/me/setup';
  const put=body=>ok(route,{method:'PUT',key:owner,body});
  const read=()=>ok(prefix+route,session);
  await goal('http-workspace-spend-window-follows-fractional-zone',
    'apps/engine/src/api/operations/spend-limit.ts:20-32; apps/engine/src/api/operations/identity-workspace.ts:95-153',
    'The monthly spend interval starts at the workspace’s local midnight and uses an exclusive next-month boundary.',async row=>{
    const path=prefix+'/v1/workspace/spend-limit';
    const patch=timezone=>ok('/v1/identity/workspace',{method:'PATCH',key:owner,body:{timezone}});
    const readWindow=async()=>{
      const {month,timezone,from,to}=await ok(path,session);
      return {month,timezone,from,to};
    };
    await patch('UTC');
    const utc=await readWindow();
    const zone='Asia/Kathmandu';
    await patch(zone);
    const stamp=new Date();
    const local=await readWindow();
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:zone,year:'numeric',month:'2-digit'})
      .formatToParts(stamp).map(({type,value})=>[type,value]));
    const boundary=(year,month)=>new Date(Date.UTC(year,month,1)-345*60000).toISOString();
    const expected={month:parts.year+'-'+parts.month,timezone:zone,
      from:boundary(+parts.year,+parts.month-1),to:boundary(+parts.year,+parts.month)};
    row.actual={utc,local,expected};
    assert.equal(utc.timezone,'UTC');
    assert.match(utc.from,/T00:00:00\.000Z$/);
    assert.deepEqual(local,expected);
    assert.notEqual(local.from,utc.from);
  });
  await goal('http-setup-personal-zones-are-per-account',
    'apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-62,161-169',
    'Two people in one workspace can save and read back distinct personal notification timezones.',async row=>{
    const user=await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
      email:'zone-reader@example.test',display_name:'Fixture member',role:'member',invite:{},
    }},201);
    await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
    async function credential(name) {
      return (await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
        owner_kind:'user',owner_id:user.id,name,
      }},201)).plaintext_key;
    }
    const writer=await credential('Personal zone write');
    const reader=await credential('Personal zone read');
    await put({timezone:'Europe/Berlin'});
    const before=(await read()).timezone;
    await ok(route,{method:'PUT',key:writer,body:{timezone:'America/St_Johns'}});
    const ownerZone=(await read()).timezone;
    const memberZone=(await ok(route,{key:reader})).timezone;
    row.actual={before,ownerZone,memberZone};
    assert.deepEqual(row.actual,{before:'Europe/Berlin',ownerZone:'Europe/Berlin',memberZone:'America/St_Johns'});
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
