import {expect,test} from 'bun:test';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
for(const missing of [false,true]) test(`QA-5: log verification preserves individual verdicts, missing=${missing}`,()=>{
 const dir=mkdtempSync(join(tmpdir(),'qa5-log-'));
 try {
  writeFileSync(join(dir,'engine.raw'),'');
  writeFileSync(join(dir,'attempt.json'),JSON.stringify({started:'2026-01-01',finished:'2026-01-02',http:missing?[{method:'GET',path:'/v1/connectors',status:200}]:[],verdict_before_log_check:'failed',attempts:[{id:'one',status:'passed'},{id:'two',status:'failed',expected:'full count',actual:'page count'}]}));
  const run=Bun.spawnSync(['python3','qa/mcp/qa5/verify.py',join(dir,'engine.raw'),dir]);
  expect(run.exitCode).toBe(0);
  const result=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'));
  expect(result.attempts[0].status).toBe(missing?'inconclusive':'passed');
  expect(result.attempts[1].status).toBe('failed');
 } finally {rmSync(dir,{recursive:true,force:true});}
});
