import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,expected,ids,readers} from '../http-catalog/qa14491/cases.mjs';

// In-memory Engine HTTP that follows the OpenAPI contract of the category and inbox routes;
// each fault breaks one documented behaviour.
function engine(fault) {
 const items=new Map(),meta=new Map();let next=0;
 const members=name=>[...items.values()].filter(item=>item.category===name);
 const usage=name=>{
  const m=meta.get(name)??{purpose:null,purpose_source:null,aliases:[],revision:null};
  const total=members(name).length;
  return {category:name,total:fault==='total-doubled'&&total?total*2:total,counts:{intake:total},intake_open:{collected:total,reviewing:0},
   purpose:m.purpose,purpose_source:m.purpose_source,aliases:m.aliases,revision:m.revision};
 };
 const json=(status,body)=>({status,body});
 const error=(status,code)=>json(status,{code,message:code});
 const listed=()=>[...new Set([...items.values()].map(item=>item.category)
  .concat(fault==='old-listed'||fault==='intermediate-listed'?[...meta.keys()]:[]))];
 const call=async(path,{method='GET',body}={})=>{
  const url=new URL(path,'http://fixture');
  if(url.pathname==='/v1/categories'&&method==='GET') return json(200,{categories:listed().map(usage)});
  const rename=url.pathname.match(/^\/v1\/categories\/([^/]+)\/rename$/);
  if(rename&&method==='POST') {
   const from=decodeURIComponent(rename[1]),to=body.to;
   for(const field of ['to','purpose','aliases','expected_source_revision','expected_target_revision']) if(!(field in body)) return error(400,'bad_request');
   if(!members(from).length) return error(409,'conflict');
   const source=meta.get(from)??{purpose:null,purpose_source:null,aliases:[],revision:null};
   const target=meta.get(to);
   if(body.expected_source_revision!==source.revision) return error(409,'conflict');
   if((target?.redirect===from?null:target?.revision??null)!==body.expected_target_revision) return error(409,'conflict');
   if(from!==to&&fault==='rename-refused') return error(400,'bad_request');
   if(from!==to&&target?.redirect===from&&fault==='reverse-refused') return error(409,'conflict');
   const preserve=body.preserve_purpose&&fault!=='purpose-replaced';
   const purpose=preserve?source.purpose:body.purpose?.trim()||null;
   const purpose_source=fault==='source-dropped'&&from!==to?null:fault==='source-llm'&&from!==to?'llm':preserve?source.purpose_source:purpose?'human':null;
   const saved={purpose,purpose_source,aliases:body.aliases,revision:(target?.revision??0)+1,redirect:null};
   meta.set(to,saved);
   if(from!==to) {
    meta.set(from,{...source,redirect:to});
    for(const item of members(from)) {
     if(fault==='member-left') continue;
     if(target?.redirect===from&&fault==='new-id') {items.delete(item.id);const copy={...item,id:'i'+(++next),category:to};items.set(copy.id,copy);continue;}
     if(target?.redirect===from&&fault==='duplicate') {const copy={...item,id:'i'+(++next)};items.set(copy.id,copy);}
     item.category=to;item.version++;
    }
    if(fault==='old-listed'||fault==='intermediate-listed') meta.set(from,{...meta.get(from)});
   }
   return json(200,{from,to,total:members(to).length,moved:{intake:members(to).length},metadata:saved,purpose_generation:purpose?'not_requested':'pending'});
  }
  if(url.pathname==='/v1/intake/items'&&method==='POST') {
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(body.client_request_id)) return error(400,'bad_request');
   const item={id:'i'+(++next),title:body.title,category:body.category,state:'collected',version:1};
   items.set(item.id,item);return json(201,{...item});
  }
  if(url.pathname==='/v1/intake/items'&&method==='GET') {
   const category=url.searchParams.get('category');
   return json(200,{items:[...items.values()].filter(item=>!category||item.category===category).map(item=>({...item}))});
  }
  const one=url.pathname.match(/^\/v1\/intake\/items\/([^/]+)$/);
  if(one&&method==='GET') {
   const item=items.get(one[1]);
   return item?json(200,{...item}):error(404,'not_found');
  }
  throw new Error('unexpected '+method+' '+path);
 };
 return {call};
}

test('cases cover exactly the two QA-14491 journeys',()=>{
 expect(ids).toEqual(['category-purpose-preservation-survives-rename','category-reverse-rename-restores-original-name']);
 expect(expected).toEqual(ids.map(id=>catalog.journeys.find(entry=>entry.id===id).criteria[0]));
});
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14491-http-catalog');
  expect(journey.source.path).toBe('qa/http-catalog/qa14491/journey.mjs');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/http-catalog/qa14491/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,engine());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
  expect(result.expected).toBe(expected[index]);
 });
}
const faults=[[0,'purpose-replaced'],[0,'source-dropped'],[0,'source-llm'],[0,'rename-refused'],[0,'member-left'],[0,'old-listed'],
 [1,'rename-refused'],[1,'reverse-refused'],[1,'new-id'],[1,'duplicate'],[1,'intermediate-listed'],[1,'total-doubled'],[1,'member-left']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,engine(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBe(expected[index]);expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
test('AC-1: the replacement purpose text differs from the preserved manual purpose',async()=>{
 const result=await exercise(0,engine());
 expect(result.actual.requested).not.toBe(result.actual.purpose);
 expect(result.actual.after.purpose).toBe(result.actual.purpose);
});
test('AC-2: the original item keeps its ID through both renames',async()=>{
 const result=await exercise(1,engine());
 expect(result.actual.restored.id).toBe(result.actual.entry);
 expect(result.actual.inventory).toEqual({original:[result.actual.entry],intermediate:[]});
});
for(const index of [0,1]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{call:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of [0,1]) test(`AC-${index+1}: a timed-out request blocks`,async()=>{
 const result=await exercise(index,{call:async()=>{throw Object.assign(new Error('timed out'),{name:'TimeoutError'});}});
 expect(result.status).toBe('blocked');
});
for(const index of [0,1]) test(`AC-${index+1}: an unexpected fixture error fails instead of blocking`,async()=>{
 const fixture=engine();
 const result=await exercise(index,{call:async(path,options={})=>options.method==='POST'&&path==='/v1/intake/items'?{status:500,body:{code:'internal'}}:fixture.call(path,options)});
 expect(result.status).toBe('failed');expect(result.reason).toMatch(/HTTP 500/);
});
// Writes go out as the fixture writer; every read as the independent reader.
for(const index of [0,1]) test(`AC-${index+1}: every readback runs as the independent ${readers[index]}`,async()=>{
 const fixture=engine(),seen=[];
 const result=await exercise(index,{call:async(path,options={})=>{seen.push({method:options.method??'GET',as:options.as});return fixture.call(path,options);}});
 expect(result.status).toBe('passed');
 const reads=seen.filter(row=>row.method==='GET'),writes=seen.filter(row=>row.method!=='GET');
 expect(reads.length).toBeGreaterThan(0);expect(writes.length).toBeGreaterThan(0);
 expect(reads.filter(row=>row.as!==readers[index])).toEqual([]);
 expect(writes.filter(row=>row.as!=='writer')).toEqual([]);
 expect(readers[index]).not.toBe('writer');
});
