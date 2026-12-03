import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP + CLI', cli: [], executions: [], http: [], attempts: [] };
const route = '/v1/workflows';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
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
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
}
async function identity(label) {
  const session = true;
  const user = await ok(prefix+'/v1/identity/users',{session,method:'POST',body:{
    email:label+'@example.test',display_name:label,role:'member',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
  return { id:user.id, key:(await ok(prefix+'/v1/identity/api-keys',{session,method:'POST',body:{
    owner_kind:'user',owner_id:user.id,name:label+' fixture key',
  }},201)).plaintext_key };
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP workflow checks',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session = { session: true };
  const owner = await ok(prefix+'/v1/identity/whoami', session);
  const authorKey = (await ok(prefix+'/v1/identity/api-keys', {
    ...session, method:'POST', body:{owner_kind:'user',owner_id:owner.id,name:'Workflow fixture author'},
  },201)).plaintext_key;
  const independent = await identity('reader');
  assert.notEqual(owner.id, independent.id);
  const reader = {key: independent.key};
  const author = {key: authorKey};
  const endpoint='/v1/executions';
  const create = slug => ok(route, { ...author, method: 'POST', body: {
    name: slug, slug, steps: [{kind:'transform', id:'report', language:'javascript',
      expression:slug.includes('failure') ? 'throw new Error("Synthetic workflow rejection");' :
        'return { marker: "synthetic execution stats" };'}],
  }}, 201);
  async function execute(workflow, terminal='succeeded') {
    const result = await ok(endpoint, { ...author, method:'POST', body:{
      source:'saved', workflow_id:workflow.id, input:{},
    }});
    assert.equal(result.status,terminal);
    const id = result.execution_id;
    report.executions.push(id);
    const args = ['executions', 'show', id, '--json'];
    const cli = spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
      PATH:env.PATH, HOME:env.QA_RUNTIME+'/home', SUBKIT_ENGINE_URL:base,
      SUBKIT_API_KEY:reader.key, NO_COLOR:'1', NO_UPDATE_CHECK:'1',
    }});
    report.cli.push({args, exit:cli.status, stdout:cli.stdout, stderr:cli.stderr});
    if (cli.status !== 0) throw new Error('Independent CLI execution read failed.');
    report.http.push({at:now(),path:endpoint+'/'+id,method:'GET',status:200,surface:'CLI'});
    const stored = JSON.parse(cli.stdout);
    assert.equal(stored.workflow_id,workflow.id);
    assert.equal(stored.status,terminal);
    assert.ok(Number.isFinite(Date.parse(stored.started_at)));
    assert.ok(Date.parse(stored.finished_at)>=Date.parse(stored.started_at));
    return {id,workflow_id:stored.workflow_id,status:stored.status,started_at:stored.started_at,finished_at:stored.finished_at};
  }
  const reportPath = params => '/v1/stats/executions?' + new URLSearchParams({fill:'none',...params});
  const alpha = await create('qa-count-inventory');
  const bravo = await create('qa-count-shipments');
  const failure = await create('qa-status-failure');
  const from = new Date(Date.now()-60000).toISOString();
  const receipts = [await execute(alpha),await execute(bravo),await execute(failure,'failed')];
  assert.equal(new Set(receipts.map(item=>item.id)).size,3);
  const to = new Date(Date.now()+60000).toISOString();


  await goal('http-execution-stats-isolate-known-runs-by-window',
    'packages/cli-core/src/engine-api/openapi.json:52665-52708',
    'A window beginning between the first and second runs and ending between the second and third counts only the second run.',async row=>{
      const stamps=receipts.map(x=>Date.parse(x.started_at));
      assert.ok(stamps[1]-stamps[0]>10 && stamps[2]-stamps[1]>10);
      const iso=ms=>new Date(ms).toISOString();
      const innerFrom=iso(Math.floor((stamps[0]+stamps[1])/2));
      const innerTo=iso(Math.floor((stamps[1]+stamps[2])/2));
      const query=(from,to)=>reportPath({from,to,bucket:'hour'});
      const full=await api(query(from,to),author);
      const inside=await api(query(innerFrom,innerTo),author);
      row.actual={receipts,innerFrom,innerTo,
        full:{status:full.status,counts:full.result?.totals?.executions},
        inside:{status:inside.status,counts:inside.result?.totals?.executions}};
      assert.deepEqual(row.actual.full,{status:200,counts:{count:3,by_status:{failed:1,succeeded:2}}});
      assert.deepEqual(row.actual.inside,{status:200,counts:{count:1,by_status:{succeeded:1}}});
    });

  await goal('http-execution-stats-local-calendar-date-crosses-utc-midnight',
    'packages/cli-core/src/engine-api/openapi.json:52665-52691,52710-52725',
    'A daily report places one run under the requested local calendar date, even when that date differs from UTC, without changing the count.',async row=>{
      const receipt=receipts.find(r=>r.workflow_id===bravo.id);
      const started=new Date(receipt.started_at);
      const date=tz=>new Intl.DateTimeFormat('sv-SE',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(started);
      const tz=started.getUTCHours()<10?'Pacific/Honolulu':'Pacific/Kiritimati';
      const params={from,to,bucket:'day',workflow_id:bravo.id};
      const read=async tz=>{
        const res=await api(reportPath({...params,tz}),author);
        return {status:res.status,tz:res.result?.tz,count:res.result?.totals?.executions?.count,
          days:res.result?.groups?.flatMap(g=>g.buckets.map(b=>[b.ts.slice(0,10),b.executions]))};
      };
      row.actual={receipt,expectedDates:{UTC:date('UTC'),[tz]:date(tz)},utc:await read('UTC'),local:await read(tz)};
      assert.notEqual(date('UTC'),date(tz));
      assert.deepEqual(row.actual.utc,{status:200,tz:'UTC',count:1,days:[[date('UTC'),1]]});
      assert.deepEqual(row.actual.local,{status:200,tz,count:1,days:[[date(tz),1]]});
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
