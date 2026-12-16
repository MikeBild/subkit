import {expect,test} from 'bun:test';
import {mkdtemp,cp,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';

test('AC-5: ordinary QA-only Linux installation loads all four cases without root dependencies',async()=>{
 const dir=await mkdtemp(join(process.env.SOFAKIT_WORK??'/tmp','qa5-install-'));
 try {
  await mkdir(join(dir,'qa/mcp/qa5'),{recursive:true});
  for(const name of ['package.json','package-lock.json']) await cp('qa/'+name,join(dir,'qa',name));
  await cp('qa/mcp/qa5/cases.mjs',join(dir,'qa/mcp/qa5/cases.mjs'));
  const env={...process.env};delete env.NODE_PATH;
  const install=Bun.spawn(['npm','ci','--no-audit','--no-fund','--prefix','qa'],{cwd:dir,env,stdout:'pipe',stderr:'pipe'});
  const errors=new Response(install.stderr).text();
  await new Response(install.stdout).text();
  expect({exit:await install.exited,errors:await errors}).toMatchObject({exit:0});
  const probe=Bun.spawn(['node','--input-type=module','-e',"import {ids} from './qa/mcp/qa5/cases.mjs'; if(ids.length!==4) process.exit(1)"],{cwd:dir,env,stdout:'pipe',stderr:'pipe'});
  expect({exit:await probe.exited,error:await new Response(probe.stderr).text()}).toEqual({exit:0,error:''});
 } finally {await rm(dir,{recursive:true,force:true});}
},60000);
