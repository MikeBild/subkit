import {test,expect} from 'bun:test';
import {mkdtemp,readFile,rm,writeFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ids,restartCase} from '../chat-composer/qa14503/cases.mjs';

// journey.mjs runs in two phases around the Engine restart local.sh performs; these run the real script.
async function phase(name,dir,extra={}) {
 const child=Bun.spawn(['node','qa/chat-composer/qa14503/journey.mjs'],{env:{...process.env,QA_PHASE:name,QA_RUNTIME:dir,QA_RESULTS:dir,QA_BASE:'http://127.0.0.1:1',QA_BOOTSTRAP_KEY:'synthetic',...extra},stdout:'pipe',stderr:'pipe'});
 const [status,stderr]=await Promise.all([child.exited,new Response(child.stderr).text()]);
 return {status,stderr};
}
const exists=path=>access(path).then(()=>true,()=>false);

test('Edge: an unreachable Engine blocks every selected journey and requests no restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'qa14503-phases-'));
 try {
  expect((await phase('prepare',dir)).status).toBe(0);
  expect(await exists(join(dir,'qa14503-restart-requested'))).toBe(false);
  expect((await phase('resume',dir)).status).toBe(0);
  const receipt=JSON.parse(await readFile(join(dir,'attempt.json'),'utf8'));
  expect(receipt.verdict_before_log_check).toBe('blocked');
  expect(receipt.attempts.map(row=>[row.id,row.status])).toEqual(ids.map(id=>[id,'blocked']));
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('AC-2: without a restart receipt the pending journey fails instead of passing',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'qa14503-phases-'));
 try {
  const pending={chat:'c1',staged:{http:201,code:null,id:'p1',file:'f1'},before:[{id:'p1',file:'f1',expires:'2099-01-01T00:00:00.000Z'}],restart_requested_at:new Date().toISOString(),expected_sha256:'x'};
  const keys={owner:'o',system:'s',members:ids.map((_,index)=>({id:'u'+index,writer:'w'+index,reader:'r'+index})),principals:{owner:null,system:'sys'}};
  await writeFile(join(dir,'qa14503-state.json'),JSON.stringify({started:new Date().toISOString(),http:[],secrets:[],attempts:[],keys,pending}));
  expect((await phase('resume',dir,{QA_ONLY:ids[restartCase]})).status).toBe(0);
  const receipt=JSON.parse(await readFile(join(dir,'attempt.json'),'utf8'));
  expect(receipt.verdict_before_log_check).toBe('failed');
  expect(receipt.attempts).toEqual([expect.objectContaining({id:ids[restartCase],status:'failed',diagnostic:expect.stringContaining('/ready')})]);
 } finally {await rm(dir,{recursive:true,force:true});}
});
