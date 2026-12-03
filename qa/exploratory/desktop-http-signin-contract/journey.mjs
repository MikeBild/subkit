import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';

const env=process.env, base=env.QA_BASE;
assert.equal(new URL(base).hostname,'127.0.0.1');
const now=()=>new Date().toISOString();
const report={started:now(),surface:'HTTP requests for Desktop sign-in',http:[],attempts:[]};
const doc='apps/engine/src/http/reference/desktop-sign-in.en.md';
const descriptorPath='/.well-known/service-descriptor.json';
const startPath='/v1/identity/desktop-login/start';
const production='subkit://callback';
const development='subkit-dev://callback';
let cookie, csrf, root, owner;
async function api(path,{method='GET',body,session=false,key,headers,query}={}) {
  const endpoint=new URL(base+path);
  if(query)endpoint.search=new URLSearchParams(query);
  const res=await fetch(endpoint,{method,redirect:'manual',signal:AbortSignal.timeout(15000),
    headers:{...(body?{'content-type':'application/json'}:{}),...(session?{cookie,origin:base,'x-subkit-csrf':csrf??''}:{}),
      ...(key?{authorization:'Bearer '+key}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  const isJson=res.headers.get('content-type')?.includes('application/json');
  const data=isJson?await res.json():await res.text();
  const record={at:now(),path,method,status:res.status,traceId:res.headers.get('x-trace-id'),
    code:isJson?data?.code??null:res.headers.get('x-subkit-error')};
  report.http.push(record);
  return {res,data,record};
}
async function ok(path,options,status=200){
  const result=await api(path,options);
  assert.equal(result.res.status,status,path+' '+(result.record.code??''));
  return result.data;
}
async function goal(id,contract,expected,check){
  const row={id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try{await check(row);row.status='passed';}
  catch(error){row.error=String(error.message).slice(0,800);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
const descriptor=async()=> (await ok(descriptorPath)).clients.desktop;
const installations=async()=> (await ok(root+'/v1/cockpit/installations',{session:true})).installations.map(x=>x.id).sort();
const boot=async()=> (await ok('/v1/system/restart-status',{key:owner})).boot_id;
const set=async(path,value)=>ok('/v1/settings/'+path,{method:'PUT',body:{value},key:owner});
async function advertised(assertion){
  for(let i=0;i<20;i++){
    const item=await descriptor();
    if(assertion(item))return item;
    await pause(150);
  }
  return descriptor();
}
async function start(version,callback){
  const verifier=randomBytes(32).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const result=await api(startPath,{query:{code_challenge:challenge,code_challenge_method:'S256',
    state:randomBytes(24).toString('base64url'),device_id:randomUUID(),device_label:'Synthetic desktop device',
    redirect_uri:callback,app_version:version}});
  const location=result.res.headers.get('location');
  return {
    status:result.res.status,code:result.record.code,
    redirectPath:location?new URL(location,base).pathname:null,
    updatePage:typeof result.data==='string'&&result.data.includes('SubKit Desktop')&&result.data.includes('out of date'),
  };
}
try{
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic desktop policy operator',owner:{name:'Fixture owner'}}});
  assert.equal(local.res.status,200);
  cookie=local.res.headers.getSetCookie()[0].split(';')[0];
  root='/cockpit/i/'+local.data.installation_id+'/api';
  csrf=(await ok(root+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const who=await ok(root+'/v1/identity/whoami',{session:true});
  owner=(await ok(root+'/v1/identity/api-keys',{session:true,method:'POST',
    body:{owner_kind:'user',owner_id:who.id,name:'Synthetic desktop settings writer'}},201)).plaintext_key;
  await goal('desktop-http-raise-minimum-and-refuse-older-signin-without-restart',doc+':63-84',
    'The advertised minimum updates without restart. The former version gets 426 desktop_app_outdated; the exact new minimum still redirects to confirmation. Neither start creates an installation.',async row=>{
    const before=await installations();
    const initial=await descriptor();
    const initialBoot=await boot();
    assert.ok(initialBoot);
    const initialStart=await start(initial.min_version,production);
    assert.equal(initialStart.status,302);
    const [major,minor,patch]=initial.min_version.split('.').map(Number);
    assert.ok([major,minor,patch].every(Number.isInteger));
    const raised=[major,minor,patch+1].join('.');
    await set('server.desktop_min_version',raised);
    const published=await advertised(value=>value.min_version===raised);
    const older=await start(initial.min_version,production);
    const exact=await start(raised,production);
    const after=await installations();
    const afterBoot=await boot();
    row.actual={initial:initial.min_version,raised,published:published.min_version,initialStart,older,exact,before,after,
      initialBoot,afterBoot};
    assert.equal(published.min_version,raised);
    assert.equal(older.status,426);
    assert.equal(older.code,'desktop_app_outdated');
    assert.equal(older.updatePage,true);
    assert.equal(older.redirectPath,null);
    assert.equal(exact.status,302);
    assert.equal(exact.redirectPath,'/v1/identity/desktop-login/confirm');
    assert.equal(afterBoot,initialBoot);
    assert.deepEqual(after,before);
  });
  await goal('desktop-http-toggle-development-callback-without-affecting-production-callback',doc+':63-68,86; apps/engine/src/http/routes/identity/desktop-login.ts:74-88,252-260',
    'In production the dev callback starts only while enabled. Both the published allowlist and accepted callbacks change live, while stable sign-in stays available and no installation is created.',async row=>{
    const before=await installations();
    const initialBoot=await boot();
    assert.ok(initialBoot);
    const initial=await descriptor();
    const denied=await start(initial.min_version,development);
    const stableBefore=await start(initial.min_version,production);
    await set('server.desktop_dev_callback',true);
    const enabled=await advertised(value=>value.login.callbacks.includes(development));
    const allowed=await start(enabled.min_version,development);
    const stableEnabled=await start(enabled.min_version,production);
    await set('server.desktop_dev_callback',false);
    const disabled=await advertised(value=>!value.login.callbacks.includes(development));
    const deniedAgain=await start(disabled.min_version,development);
    const stableAfter=await start(disabled.min_version,production);
    const after=await installations();
    const afterBoot=await boot();
    row.actual={initial:initial.login.callbacks,enabled:enabled.login.callbacks,disabled:disabled.login.callbacks,
      denied,allowed,deniedAgain,stableBefore,stableEnabled,stableAfter,before,after,initialBoot,afterBoot};
    assert.deepEqual(row.actual.initial,[production]);
    assert.deepEqual([...row.actual.enabled].sort(),[production,development].sort());
    assert.deepEqual(row.actual.disabled,[production]);
    for(const rejected of [denied,deniedAgain]){
      assert.equal(rejected.status,400);
      assert.equal(rejected.code,'invalid_redirect_uri');
      assert.equal(rejected.redirectPath,null);
    }
    for(const accepted of [allowed,stableBefore,stableEnabled,stableAfter]){
      assert.equal(accepted.status,302);
      assert.equal(accepted.redirectPath,'/v1/identity/desktop-login/confirm');
    }
    assert.equal(afterBoot,initialBoot);
    assert.deepEqual(after,before);
  });
}catch(error){report.setup_error=String(error.message).slice(0,800);}
finally{
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
