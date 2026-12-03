import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {appendFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const {QA_OPERATOR_RUNTIME: runtime, QA_OPERATOR_OUTPUT: output, QA_STORAGE_BINARY: binary,
  QA_STORAGE_PORT: port, QA_STORAGE_DB_URL: database, QA_STORAGE_MASTER: master} = process.env;
const expected = 'A missing parent produces root_parent_missing. An existing regular file in place of the directory produces root_not_directory. Both starts are refused and a corrected binding reaches readiness.';
const evidencePath = join(output, 'engine-start-and-http.jsonl');

function emit(row) {
  appendFileSync(evidencePath, JSON.stringify(row) + '\n');
}

function launch(phase, root) {
  const child = spawn(binary, [], {cwd: runtime, env: {
    PATH: process.env.PATH, HOME: join(runtime,'home'), CONFIGURATION_DIRECTORY: join(runtime,'config'),
    STATE_DIRECTORY: join(runtime,'state'), NODE_ENV:'production', ENGINE_LISTEN_HOST:'127.0.0.1',
    SUBKIT_DEPLOYMENT_MODE:'local_workspace', SUBKIT_LOCAL_PORT:port, DATABASE_URL:database,
    MASTER_KEY:master, LLM_PROVIDER:'mock', OBJECT_STORAGE_BACKEND:'filesystem', OBJECT_STORAGE_ROOT:root,
  }, stdio: ['pipe','pipe','pipe']});
  const records = [];
  let exited;
  const done = new Promise((resolve, reject) => {
    child.once('error',reject);
    child.once('close',(code,signal) => {exited={code,signal};resolve(exited);});
  });
  for (const stream of [child.stdout,child.stderr]) {
    let pending='';
    stream.on('data',chunk => {
      const lines=(pending+chunk).split('\n');
      pending=lines.pop();
      for (const line of lines) {
        let item;
        try {item=JSON.parse(line);} catch {continue;}
        if (item.event==='preflight.refused') {
          const safeDetail=String(item.detail).split(runtime).join('[fixture]');
          const row={at: new Date().toISOString(), phase,event:item.event,code:item.code,
            detail:safeDetail, route:null,status:null,executionId:null};
          records.push(row);
          emit(row);
        } else if (item.event==='subkit.local_workspace.ready') {
          const row={at:new Date().toISOString(),phase,event:item.event,port:item.port,
            route:null,status:null,executionId:null};
          records.push(row);
          emit(row);
        } else if (item.module==='http' && item.action==='request.completed' && item.path==='/ready') {
          const row={at:item.ts,phase,event:item.action,route:item.path,status:item.status,
            trace:item.trace_id ?? null,executionId:null};
          records.push(row);
          emit(row);
        }
      }
    });
  }
  child.stdin.on('error', () => {});
  return {child,records,done,exited:()=>exited};
}

async function waitFor(check, ms) {
  const deadline=Date.now()+ms;
  while (Date.now()<deadline) {
    const found=check();
    if (found) return found;
    await sleep(100);
  }
  return null;
}

async function refused(phase,root) {
  const running=launch(phase,root);
  try {
    const ended=await waitFor(running.exited,30000);
    assert.ok(ended,'Refused startup must end under its own control');
    const reasons=running.records.filter(row=>row.event==='preflight.refused');
    assert.equal(reasons.length,1);
    assert.notEqual(ended.code,0);
    assert.ok(!running.records.some(row=>row.event==='subkit.local_workspace.ready'));
    return {exit:ended.code,reason:reasons[0]};
  } finally {
    if (!running.exited()) {running.child.kill('SIGKILL'); await running.done;}
  }
}

const missing = await refused('missing parent', join(runtime,'missing-parent','objects'));
const fileRoot = join(runtime,'file-root');
writeFileSync(fileRoot,'synthetic file used as an invalid storage root\n',{mode:0o600});
const wrongType = await refused('file instead of directory',fileRoot);

const healthy = launch('corrected binding',join(runtime,'objects'));
try {
  const selected=await waitFor(()=>healthy.records.find(row=>row.event==='subkit.local_workspace.ready'),40000);
  assert.ok(selected,'Corrected binding must launch the Engine');
  assert.match(String(selected.port),/^\d{4,5}$/);
  healthy.child.stdin.write(JSON.stringify({launch_secret:randomBytes(32).toString('hex')})+'\n');
  const base='http://127.0.0.1:'+selected.port;
  let response;
  for (let attempt=0; attempt<35; attempt++) {
    response=await fetch(base+'/ready',{signal:AbortSignal.timeout(4000)}).catch(()=>null);
    if (response?.status===200) break;
    await sleep(500);
  }
  assert.equal(response?.status,200);
  const readiness=await response.json();
  const trace=response.headers.get('traceparent')?.split('-')[1];
  assert.ok(await waitFor(()=>healthy.records.some(row=>row.route==='/ready' && row.status===200 &&
    row.trace===trace),3000),'Readiness response must match a timestamped Engine log event');
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    const verified=await page.goto(base+'/ready');
    assert.equal(verified.status(),200);
    assert.equal((await verified.json()).status,'ready');
    await page.screenshot({path:join(output,'readiness-after-correction.png')});
  } finally {
    await browser.close();
  }
  const observed={missing,wrongType,healthy:{http:response.status,state:readiness.status,trace}};
  const explicit=(diagnostic,code)=>diagnostic.reason.code===code ||
    new RegExp('\\b'+code+'\\b').test(diagnostic.reason.detail);
  const passed=explicit(missing,'root_parent_missing') && explicit(wrongType,'root_not_directory') &&
    readiness.status==='ready';
  const result={id:'operator-distinguishes-filesystem-startup-failures-by-documented-code',
    expected,actual:observed,status:passed?'passed':'failed'};
  writeFileSync(join(output,'result.json'),JSON.stringify({journeys:[result]},null,2)+'\n');
  if (!passed) process.exitCode=1;
} finally {
  healthy.child.kill('SIGTERM');
  if (!await waitFor(healthy.exited,8000)) healthy.child.kill('SIGKILL');
  const exit=await healthy.done;
  writeFileSync(join(output,'engine-process-cleanup.json'),JSON.stringify(exit)+'\n');
}
