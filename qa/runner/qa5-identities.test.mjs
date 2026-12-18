import {expect,test} from 'bun:test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('AC-3/4: integration HTTP and MCP readbacks use distinct principals',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'qa5-identities-'));
 const keys=new Map(),reads=[],connectors=[];
 let users=0;
 const server=Bun.serve({port:0,async fetch(req){
  const url=new URL(req.url),body=req.method==='POST'?await req.json():{};
  const principal=keys.get(req.headers.get('authorization')?.replace('Bearer ',''));
  const json=value=>Response.json(value);
  if(url.pathname==='/v1/bootstrap/complete') return json({api_key:'admin',user_id:'owner'});
  if(url.pathname==='/v1/identity/users') return json({id:'member-'+ ++users,invite:{plaintext_token:'invite-'+users}});
  if(url.pathname==='/v1/identity/invites/redeem') return json({});
  if(url.pathname==='/v1/identity/api-keys') {const key='key-'+keys.size;keys.set(key,body.owner_id);return json({plaintext_key:key});}
  if(url.pathname==='/v1/connectors') {
   if(req.method==='POST') {const item={...body,id:body.slug};connectors.push(item);return json(item);}
   reads.push({channel:'http',principal});
   if(url.searchParams.has('q')) return json({items:connectors.filter(c=>c.description?.includes('Zephyr')),total:1});
   return json({items:connectors.slice(0,1),categories:[{category:'north',count:2},{category:'south',count:1}]});
  }
  if(url.pathname==='/mcp') {
   if(body.method==='notifications/initialized') return new Response(null,{status:202});
   let result;
   if(body.method==='initialize') result={protocolVersion:'2025-03-26'};
   if(body.method==='tools/list') result={tools:['list_connectors','get_connector'].map(name=>({name}))};
   if(body.method==='tools/call') {
    reads.push({channel:'mcp',principal});
    const args=body.params.arguments;
    result={structuredContent:{ok:true,data:body.params.name==='list_connectors'?{items:connectors.filter(c=>c.category===args.category)}:{connector:connectors.find(c=>c.id===args.id)}}};
   }
   return json({jsonrpc:'2.0',id:body.id,result});
  }
  return new Response('Unexpected route',{status:500});
 }});
 try {
  const child=Bun.spawn(['node','qa/mcp/qa5/journey.mjs'],{env:{...process.env,QA_BASE:server.url.origin,QA_RESULTS:dir,QA_BOOTSTRAP_KEY:'fixture',QA_ONLY:'integration-catalog-category-counts-cover-full-inventory integration-connector-description-search-reconciles-mcp-detail'},stdout:'pipe',stderr:'pipe'});
  expect(await child.exited).toBe(0);
  const receipt=JSON.parse(await readFile(join(dir,'attempt.json'),'utf8'));
  expect(receipt.attempts.map(row=>row.status)).toEqual(['passed','passed']);
  const http=new Set(reads.filter(r=>r.channel==='http').map(r=>r.principal));
  const mcp=new Set(reads.filter(r=>r.channel==='mcp').map(r=>r.principal));
  expect(http.size).toBe(1);expect(mcp.size).toBe(1);
  expect([...http][0]).toBeTruthy();expect([...mcp][0]).toBeTruthy();
  expect([...http][0]).not.toBe([...mcp][0]);
 } finally {server.stop(true);await rm(dir,{recursive:true,force:true});}
});
