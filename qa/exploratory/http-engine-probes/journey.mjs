import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';

const {QA_BASE:base, QA_RESULTS:out, QA_RUNTIME:runtime, QA_PROBE_PROJECT:project}=process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
assert.match(project,/^qa-engine-probes-[a-f0-9]+$/);
const version=JSON.parse(readFileSync(out+'/release.json','utf8')).version;
const now=()=>new Date().toISOString();
const report={started:now(),surface:'Engine HTTP',http:[],attempts:[]};
async function get(path) {
  const response=await fetch(base+path,{signal:AbortSignal.timeout(15000),cache:'no-store'});
  const kind=response.headers.get('content-type');
  const data=kind?.includes('json')?await response.json():await response.text();
  const event={at:now(),path,method:'GET',status:response.status};
  if(path==='/health') report.livenessResponse={...event,logPolicy:'Engine logging middleware suppresses /health'};
  else report.http.push(event);
  return {status:response.status,data,cache:response.headers.get('cache-control')};
}
function postgres(...args) {
  execFileSync('docker',['compose','-p',project,'-f',runtime+'/evidence/docker-compose.yml',...args,'postgres'],
    {timeout:60000,stdio:'pipe'});
}
async function goal(id,contract,expected,check) {
  const row={id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try {await check(row);row.status='passed';}
  catch(error){row.error=String(error.message).slice(0,700);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}

await goal('http-engine-openapi-describes-public-probes',
  'http-api.en.md:28-46,229-235; apps/engine/src/http/routes/health.ts:25-78',
  'The public OpenAPI document declares both probes and the readiness failure response, and the public docs link it.',async row=>{
    const [spec,docs]=await Promise.all([get('/openapi.json'),get('/docs')]);
    const health=spec.data.paths?.['/health']?.get;
    const ready=spec.data.paths?.['/ready']?.get;
    row.actual={spec:spec.status,docs:docs.status,version:spec.data.info?.version,health,ready,
      docsLinksSpec:typeof docs.data==='string'&&docs.data.includes('/openapi.json')};
    assert.deepEqual([spec.status,docs.status],[200,200]);
    assert.equal(spec.data.info.version,version);
    assert.ok(row.actual.docsLinksSpec);
    assert.ok(health?.responses?.['200']?.content?.['application/json']);
    assert.ok(ready?.responses?.['200']?.content?.['application/json']);
    assert.ok(ready?.responses?.['503']?.content?.['application/json']);
  });

await goal('http-engine-readiness-fails-and-recovers-with-database',
  'apps/engine/src/http/routes/health.ts:62-77,95-148',
  'During isolated database downtime liveness stays 200, readiness reports 503 and database failure, and readiness recovers after PostgreSQL starts.',async row=>{
    const before=await get('/ready');
    let live,down;
    postgres('stop');
    try {
      live=await get('/health');
      down=await get('/ready');
    } finally {
      postgres('up','-d','--wait','--wait-timeout','40');
    }
    const mapping=execFileSync('docker',['compose','-p',project,'-f',runtime+'/evidence/docker-compose.yml',
      'port','postgres','5432'],{encoding:'utf8'}).trim();
    row.actual={before,live,down,mapping};
    assert.equal(mapping,'127.0.0.1:'+process.env.SUBKIT_DB_PORT);
    let after;
    for(let attempt=0;attempt<12;attempt++){
      after=await get('/ready');
      if(after.status===200) break;
      await pause(250);
    }
    row.actual.after=after;
    assert.equal(before.status,200);
    assert.equal(before.data.checks.database,'pass');
    assert.equal(live.status,200);
    assert.deepEqual(live.data,{status:'ok',service:'subkit',version});
    assert.equal(live.cache,'no-store');
    assert.equal(down.status,503);
    assert.equal(down.data.status,'not_ready');
    assert.equal(down.data.checks.database,'fail');
    assert.deepEqual(down.data.failing,['database']);
    assert.equal(after.status,200);
    assert.equal(after.data.checks.database,'pass');
    assert.deepEqual(after.data.failing,[]);
  });

report.finished=now();
report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
  report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
