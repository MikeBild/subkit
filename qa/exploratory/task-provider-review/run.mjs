import assert from 'node:assert/strict';
import { mkdirSync, existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const mode=process.env.QA_REVIEW_MODE??'scheduled';
assert.ok(['scheduled','provider','stop-edit','provider-recovery','dst'].includes(mode));
mkdirSync('evidence',{recursive:true});
writeFileSync('bootstrap-token',process.env.QA_FIRST_BOOTSTRAP,{mode:0o600});
const entry=mode==='scheduled'?'../../task-budget/provider.mjs':'../../task-personas/provider.mjs';
const fixture=spawn(process.execPath,[new URL(entry,import.meta.url).pathname,'provider-port'],{env:process.env,stdio:'ignore'});
try{
  for(let i=0;i<100&&!existsSync('provider-port');i++)await delay(100);
  process.env.QA_OPENAI_URL='http://127.0.0.1:'+readFileSync('provider-port','utf8').trim()+'/v1';
  await import('./'+mode+'.mjs');
}finally{
  if(fixture.exitCode===null){fixture.kill();await new Promise(resolve=>fixture.once('exit',resolve));}
  for(const path of ['observations.json','provider.json','delivery.json','dst-ambiguous.json',...readdirSync('evidence').filter(p=>p.endsWith('.png'))]){
    if(existsSync('evidence/'+path))copyFileSync('evidence/'+path,process.env.QA_FIRST_OUTPUT+'/'+path);
  }
}
