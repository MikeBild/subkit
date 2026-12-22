import {test,expect} from 'bun:test';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {exercise,ids,png,readers,aliasKey} from '../http-catalog/qa14488/cases.mjs';

const LIMIT=4_000_000;
const dimensions=bytes=>({width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// In-memory Engine HTTP; each fault breaks one documented behaviour.
function engine(fault) {
 const branding={revision:0,subtitle:null,palette:null,logo:null};
 const items=new Map(),meta=new Map();let next=0;
 const members=name=>[...items.values()].filter(item=>item.category===name);
 const usage=name=>{
  const rows=members(name),collected=rows.filter(row=>row.state==='collected').length,reviewing=rows.filter(row=>row.state==='reviewing').length;
  const m=meta.get(name)??{purpose:null,purpose_source:null,aliases:[],revision:null};
  return {category:name,total:fault==='total-changes'?collected:rows.length,counts:{intake:rows.length},
   intake_open:fault==='counters-unchanged'?{collected:rows.length,reviewing:0}:{collected,reviewing},...m};
 };
 const normalize=aliases=>{
  const seen=new Map();
  for(const alias of aliases) {
   const key=fault==='case-duplicate'?alias.normalize('NFKC').trim():fault==='unicode-duplicate'?alias.trim().toLowerCase():aliasKey(alias);
   if(!seen.has(key)) seen.set(key,alias.normalize('NFKC').trim());
  }
  const kept=[...seen.values()];
  return fault==='distinct-dropped'?kept.filter(alias=>alias!=='express'):kept;
 };
 const json=(status,body)=>({status,body});
 const error=(status,code)=>json(status,{code,message:code});
 const call=async(path,{method='GET',body}={})=>{
  const url=new URL(path,'http://fixture');
  if(url.pathname==='/v1/tenant/branding') {
   if(method==='GET') return json(200,{configured:branding.revision>0,revision:branding.revision,subtitle:branding.subtitle,palette:branding.palette,
    logos:{light:Boolean(branding.logo),dark:false},logo_urls:{light:null,dark:null}});
   if(body.revision!==branding.revision) return error(409,'conflict');
   const light=body.logos.light;let logo=branding.logo;
   if(light.operation==='replace') {
    const bytes=Buffer.from(light.content_base64,'base64'),{width,height}=dimensions(bytes);
    const tooLarge=fault==='over-limit-accepted'?false:fault==='boundary-rejected'?width*height>=LIMIT:width*height>LIMIT;
    if(tooLarge) {
     if(fault==='rejected-bumps-revision') branding.revision++;
     if(fault==='rejected-changes-logo') branding.logo=bytes;
     if(fault==='rejected-changes-subtitle') branding.subtitle=body.subtitle;
     return error(400,fault==='wrong-code'?'bad_request':'branding_image_invalid');
    }
    logo=bytes;
   }
   Object.assign(branding,{revision:branding.revision+1,subtitle:body.subtitle,palette:body.palette,logo});
   return json(200,{revision:branding.revision});
  }
  if(url.pathname==='/v1/categories') return json(200,{categories:[...new Set([...items.values()].map(item=>item.category)
   .concat(fault==='recreated'?[...meta.keys()]:[]))].map(usage)});
  const rename=url.pathname.match(/^\/v1\/categories\/([^/]+)\/rename$/);
  if(rename) {
   const name=decodeURIComponent(rename[1]);
   if(!members(name).length&&fault!=='edit-accepted') return error(fault==='wrong-status'?400:409,fault==='wrong-status'?'bad_request':'conflict');
   const current=meta.get(name)??{revision:null};
   if(members(name).length&&body.expected_source_revision!==current.revision) return error(409,'conflict');
   const saved={purpose:body.purpose,purpose_source:body.purpose===null?null:'human',aliases:normalize(body.aliases),revision:(current.revision??0)+1};
   meta.set(name,saved);
   if(fault==='edit-accepted') items.set('ghost',{id:'ghost',category:name,state:'collected',version:1});
   return json(200,{from:name,to:body.to,total:members(name).length,metadata:saved});
  }
  if(url.pathname==='/v1/intake/items'&&method==='POST') {
   // OpenAPI: client_request_id is a UUID.
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(body.client_request_id)) return error(400,'bad_request');
   const item={id:'i'+(++next),title:body.title,category:body.category,state:'collected',version:1};
   items.set(item.id,item);return json(201,{...item});
  }
  const one=url.pathname.match(/^\/v1\/intake\/items\/([^/]+)$/);
  if(one) {
   const item=items.get(one[1]);
   if(!item) return error(404,'not_found');
   if(method==='GET') return json(200,{...item});
   if(body.expected_version!==item.version) return error(409,'conflict');
   if(body.state&&fault==='transition-refused') return error(400,'bad_request');
   if(body.state&&fault!=='state-not-saved') item.state=body.state;
   if(body.category&&fault!=='move-ignored') item.category=body.category;
   item.version++;return json(200,{...item});
  }
  throw new Error('unexpected '+method+' '+path);
 };
 const asset=async path=>{
  const url=new URL(path,'http://fixture');
  if(url.pathname!=='/v1/tenant/branding/logo') throw new Error('unexpected asset '+path);
  if(Number(url.searchParams.get('revision'))!==branding.revision||!branding.logo) return {status:404,type:'application/json',sha256:null,png:false};
  return {status:200,type:'image/png',sha256:sha(branding.logo),png:true};
 };
 return {call,asset};
}

test('cases cover exactly the four QA-14488 journeys',()=>expect(ids).toEqual([
 'branding-administrator-rejects-over-limit-pixel-count',
 'catalog-category-open-intake-counters-track-review-transition',
 'category-alias-normalization-collapses-equivalent-labels',
 'category-last-member-removal-invalidates-edit',
]));
test('png builds a decodable PNG of the requested size within the 2 MiB upload limit',()=>{
 for(const [width,height] of [[2000,2000],[2001,2000],[3,2]]) {
  const bytes=png(width,height);
  expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(dimensions(bytes)).toEqual({width,height});
  expect(bytes.length).toBeLessThan(2*1024*1024);
  // IDAT holds one filter byte and three RGB bytes per pixel and row.
  const idat=bytes.subarray(33+8,bytes.length-12-4);
  expect(inflateSync(idat).length).toBe(height*(1+3*width));
 }
 expect(png(2000,2000).length).toBeGreaterThan(0);
});
test('aliasKey folds Unicode compatibility forms, combining marks and letter case',()=>{
 expect(aliasKey('  \uff32oute  ')).toBe(aliasKey('route'));
 expect(aliasKey('N\u00f6rd')).toBe(aliasKey('No\u0308rd'));
 expect(aliasKey('N\u00d6RD')).toBe(aliasKey('n\u00f6rd'));
 expect(aliasKey('express')).not.toBe(aliasKey('route'));
});
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is automated in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.status).toBe('automated');expect(journey.suite).toBe('launcher-qa14488-http-catalog');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/http-catalog/qa14488/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,engine());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
 });
}
const faults=[[0,'over-limit-accepted'],[0,'boundary-rejected'],[0,'wrong-code'],[0,'rejected-bumps-revision'],[0,'rejected-changes-logo'],[0,'rejected-changes-subtitle'],
 [1,'counters-unchanged'],[1,'total-changes'],[1,'transition-refused'],[1,'state-not-saved'],
 [2,'case-duplicate'],[2,'unicode-duplicate'],[2,'distinct-dropped'],
 [3,'edit-accepted'],[3,'wrong-status'],[3,'recreated'],[3,'move-ignored']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,engine(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
for(const index of [0,1,2,3]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...engine(),call:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of [0,1,2,3]) test(`AC-${index+1}: a timed-out request blocks`,async()=>{
 const result=await exercise(index,{...engine(),call:async()=>{throw Object.assign(new Error('timed out'),{name:'TimeoutError'});}});
 expect(result.status).toBe('blocked');
});
// Writes go out as the fixture writer; every read as the independent principal of the journey.
for(const index of [0,1,2,3]) test(`AC-${index+1}: every readback runs as the independent ${readers[index]}`,async()=>{
 const fixture=engine(),seen=[];
 const result=await exercise(index,{
  call:async(path,options={})=>{seen.push({method:options.method??'GET',as:options.as});return fixture.call(path,options);},
  asset:async(path,options={})=>{seen.push({method:'GET',as:options.as});return fixture.asset(path,options);},
 });
 expect(result.status).toBe('passed');
 const reads=seen.filter(row=>row.method==='GET'),writes=seen.filter(row=>row.method!=='GET');
 expect(reads.length).toBeGreaterThan(0);expect(writes.length).toBeGreaterThan(0);
 expect(reads.filter(row=>row.as!==readers[index])).toEqual([]);
 expect(writes.filter(row=>row.as!=='writer')).toEqual([]);
 expect(readers[index]).not.toBe('writer');
});
