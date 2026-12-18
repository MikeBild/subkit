import { expect, test } from 'bun:test';
const moduleUrl = new URL('../mcp/qa5/cases.mjs', import.meta.url);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQ80sGAAFFAMiXBDxvAAAAAElFTkSuQmCC', 'base64');
const good = [
 {previousRevision:1,writeRevision:2,revision:2,meta:{configured:true,revision:2,display_name:null,subtitle:'QA MCP logo',palette:'teal',logos:{light:true,dark:false},logo_urls:{light:'/v1/tenant/branding/logo?theme=light&revision=2',dark:null},app_icon:false,app_icon_urls:{icon_192:null,icon_512:null}},asset:{content_base64:png.toString('base64')},http:png},
 {id:'chat',selected:'a',excluded:'b',excludedTitle:'South',before:{messages:[],conversation:{id:'chat'},draft:{session:{intake_item_ids:['a'],intake_review_locked:true}}},after:{conversation:{id:'chat'},draft:{session:{intake_item_ids:['a'],intake_review_locked:true}},messages:[{id:'new-message',role:'user',parts:[{type:'text',text:'followup'}]}]},message:'followup',other:{id:'b',title:'South'}},
 {fixtureIds:{north:['a','b'],south:['c']},page:{items:[{id:'a',category:'north'}],categories:[{category:'north',count:2},{category:'south',count:1}]},north:[{id:'a'},{id:'b'}],south:[{id:'c'}]},
 {comparison:'b',comparisonDescription:'Archive',comparisonDetail:{id:'b',description:'Archive'},target:'a',description:'Synthetic Zephyr ledger',page:{items:[{id:'a'}],total:1},detail:{id:'a',description:'Synthetic Zephyr ledger'}}
];
const bad = [
 [{meta:{...good[0].meta,logos:{light:false,dark:false}}},{http:Buffer.from('different')},{meta:{...good[0].meta,content_base64:png.toString('base64')}}],
 [{other:{id:'a'}},{after:{...good[1].after,messages:[]}},{after:{...good[1].after,draft:{session:{intake_item_ids:['a','b'],intake_review_locked:true}}}},{before:{...good[1].before,draft:{session:{intake_item_ids:['a'],intake_review_locked:false}}}}],
 [{page:{items:[{}],categories:[{category:'north',count:1},{category:'south',count:1}]}},{north:[{id:'a'}]},{page:{items:[],categories:good[2].page.categories}}],
 [{page:{items:[{id:'a'},{id:'b'}],total:2}},{detail:{id:'a',description:'truncated'}},{detail:{id:'b',description:good[3].description}}]
];
for(let i=0;i<4;i++) {
 test(`AC-${i+1}: accepts complete independent observations`,async()=>{
  const {judge}=await import(moduleUrl.href); expect((await judge(i,good[i])).status).toBe('passed');
 });
 for(const [j,change] of bad[i].entries()) test(`AC-${i+1}: rejects contract violation ${j}`,async()=>{
  const {judge}=await import(moduleUrl.href);const result=await judge(i,{...good[i],...change});
  expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 });
}
for (const count of [2,1]) test(`AC-3: exercise reads independent category counts ${count}`,async()=>{
 const {exercise}=await import(moduleUrl.href); const calls=[]; let seeded=0;
 const result=await exercise(2,{
  request:async(path,options)=>{calls.push(path);return options?.method==='POST'?{id:['a','b','c'][seeded++]}:{items:[{id:'a',category:'north'}],categories:[{category:'north',count},{category:'south',count:1}]};},
  mcp:async(name,args)=>{calls.push(name+':'+args.category);return {items:args.category==='north'?[{id:'a'},{id:'b'}]:[{id:'c'}]};}
 });
 expect(result.status).toBe(count===2?'passed':'failed');
 expect(calls).toContain('/v1/connectors?limit=1');
 expect(calls).toContain('list_connectors:north');expect(calls).toContain('list_connectors:south');
});

for(const meta of [
 {...good[0].meta,logoBytes:[...png]},
 {...good[0].meta,logos:{light:true,dark:{bytes:[...png]}}},
 {...good[0].meta,extra:{type:'Buffer',data:[...png]}},
]) test('AC-1: rejects inline byte arrays anywhere in metadata',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(0,{...good[0],meta})).status).toBe('failed');
});
for(const change of [
 {before:{...good[1].before,conversation:{id:'wrong'}}},
 {other:{id:'b',title:'Wrong title'}},
]) test('AC-2: rejects wrong initial conversation or excluded title',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(1,{...good[1],...change})).status).toBe('failed');
});
for(const north of [[{id:'x'},{id:'y'}],[{id:'a'},{id:'a'}]]) test('AC-3: rejects unrelated or duplicate category IDs',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(2,{...good[2],north})).status).toBe('failed');
});
test('AC-3: rejects unrelated IDs through the full exercise',async()=>{
 const {exercise}=await import(moduleUrl.href);let seeded=0;
 const result=await exercise(2,{
 request:async(path,options)=>options?.method==='POST'?{id:['a','b','c'][seeded++]}:good[2].page,
 mcp:async(name,args)=>({items:args.category==='north'?[{id:'x'},{id:'y'}]:[{id:'z'}]})
 });
 expect(result.status).toBe('failed');
});
for(const items of [[{id:'comparison'}],[],[{id:'a'},{id:'b'}]]) test('AC-4: invalid search never reads fixture detail',async()=>{
 const {exercise}=await import(moduleUrl.href);const reads=[];
 const result=await exercise(3,{
 request:async(path,options)=>options?.method==='POST'?{id:'a'}:{items,total:items.length},
 mcp:async(name,args)=>{reads.push(args.id);return {connector:good[3].detail};}
 });
 expect(result.status).toBe('failed');expect(reads).toEqual([]);
});
test('AC-1: accepts the MCP client protocol status alongside byte-free metadata',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(0,{...good[0],meta:{...good[0].meta,protocol_error:false}})).status).toBe('passed');
 expect((await judge(0,{...good[0],meta:{...good[0].meta,protocol_error:[...png]}})).status).toBe('failed');
});

for(const bytes of [
 Buffer.from('89504e470d0a1a0a0000000d','hex'),
 png.subarray(0,40),
 Buffer.from(png.map((byte,index)=>index===45?byte^255:byte)),
]) test('AC-1: matching but undecodable PNG bytes fail',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(0,{...good[0],asset:{content_base64:bytes.toString('base64')},http:bytes})).status).toBe('failed');
});
for(const field of ['logo_urls','app_icon_urls']) for(const url of [
 'DATA:IMAGE/PNG;BASE64,%69'+png.toString('base64').slice(1),
 'data:image/png;base64,'+png.toString('base64'),
 '/unrelated',
 '/v1/tenant/branding/logo?theme=light&revision=2&bytes='+encodeURIComponent(png.toString('base64')),
]) test(`AC-1: rejects non-endpoint or inline ${field} references`,async()=>{
 const {judge}=await import(moduleUrl.href);
 const key=field==='logo_urls'?'light':'icon_192';
 const meta={...good[0].meta,[field]:{...good[0].meta[field],[key]:url}};
 expect((await judge(0,{...good[0],meta})).status).toBe('failed');
});
test('AC-1: accepts logo and icon endpoint references with encoded query values',async()=>{
 const {judge}=await import(moduleUrl.href);
 const query='revision=%32&tenant_context=12345678-1234-1234-1234-123456789abc';
 const meta={...good[0].meta,logos:{light:true,dark:true},app_icon:true,
 logo_urls:{light:'/v1/tenant/branding/logo?theme=light&'+query,dark:'/v1/tenant/branding/logo?theme=dark&'+query},
 app_icon_urls:{icon_192:'/v1/tenant/branding/icon?size=192&'+query,icon_512:'/v1/tenant/branding/icon?size=512&'+query}};
 expect((await judge(0,{...good[0],meta})).status).toBe('passed');
});

for(const change of [
 {meta:{...good[0].meta,subtitle:'DATA:IMAGE/PNG;BASE64,%69'+png.toString('base64').slice(1)}},
 {meta:{...good[0].meta,display_name:png.toString('hex')}},
 {previousRevision:2},
 {writeRevision:1},
 {asset:{content_base64:png.subarray(0,-12).toString('base64')},http:png.subarray(0,-12)},
]) test('AC-1: rejects inline fixture text, incomplete PNG or stale save',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(0,{...good[0],...change})).status).toBe('failed');
});
for(const change of [
 {before:good[1].after},
 {excluded:'a',other:{id:'a',title:'South'}},
 {before:{...good[1].before,messages:[{...good[1].after.messages[0],parts:[]}]}},
]) test('AC-2: rejects old messages and aliased notes',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(1,{...good[1],...change})).status).toBe('failed');
});
test('AC-3: rejects contradictory duplicate summaries',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(2,{...good[2],page:{...good[2].page,categories:[{category:'north',count:1},...good[2].page.categories]}})).status).toBe('failed');
});
for(const change of [
 {comparison:'a',comparisonDetail:{id:'a',description:'Archive'}},
 {comparisonDetail:{id:'b',description:'Wrong'}},
 {comparisonDetail:{id:'wrong',description:'Archive'}},
]) test('AC-4: requires distinct, independently readable comparison',async()=>{
 const {judge}=await import(moduleUrl.href);
 expect((await judge(3,{...good[3],...change})).status).toBe('failed');
});
for(const alias of [false,true]) test('AC-4: exercise reads both distinct fixtures',async()=>{
 const {exercise}=await import(moduleUrl.href);let count=0;const reads=[];
 const result=await exercise(3,{
 request:async(path,options)=>options?.method==='POST'?{id:++count===1||alias?'a':'b'}:{items:[{id:'a'}],total:1},
 mcp:async(name,args)=>{reads.push(args.id);return {connector:{id:args.id,description:args.id==='a'?'Synthetic dispatch ledger for the Zephyr observatory':'Synthetic archived dispatch ledger'}};}
 });
 expect(result.status).toBe(alias?'failed':'passed');
 if(!alias) expect(reads).toEqual(['a','b']);
});

for(const stale of [false,true]) test('AC-1: exercise binds readbacks to the current save',async()=>{
 const {exercise}=await import(moduleUrl.href);let reads=0;
 const revision=stale?1:2;
 const result=await exercise(0,{
 request:async(path,options)=>{
  if(options?.binary) return png;
  if(options?.method==='PUT') return {revision};
  return {revision:++reads===1?1:revision};
 },
 mcp:async(name)=>name==='get_tenant_branding'?{...good[0].meta,revision,logo_urls:{light:'/v1/tenant/branding/logo?theme=light&revision='+revision,dark:null}}:good[0].asset
 });
 expect(result.status).toBe(stale?'failed':'passed');
});
test('AC-1: rejects a complete matching PNG for different saved pixels',async()=>{
 const {default:sharp}=await import('sharp');
 const bytes=await sharp({create:{width:1,height:1,channels:4,background:{r:0,g:0,b:0,alpha:1}}}).png().toBuffer();
 const {judge}=await import(moduleUrl.href);
 expect((await judge(0,{...good[0],asset:{content_base64:bytes.toString('base64')},http:bytes})).status).toBe('failed');
});

for(const [label,row,status] of [
 ['first north fixture',{id:'a',category:'north'},'passed'],
 ['second north fixture',{id:'b',category:'north'},'passed'],
 ['south fixture',{id:'c',category:'south'},'passed'],
 ['empty object',{},'failed'],
 ['foreign ID',{id:'unrelated',category:'north'},'failed'],
 ['known ID in wrong category',{id:'a',category:'south'},'failed'],
]) test(`AC-3: exercise reconciles HTTP page row: ${label}`,async()=>{
 const {exercise}=await import(moduleUrl.href);let seeded=0;const categories=[];
 const result=await exercise(2,{
  request:async(path,options)=>options?.method==='POST'?{id:['a','b','c'][seeded++]}:{...good[2].page,items:[row]},
  mcp:async(name,args)=>{categories.push(args.category);return {items:good[2][args.category]};}
 });
 expect(seeded).toBe(3);
 expect(categories).toEqual(['north','south']);
 expect(result.status).toBe(status);
 if(status==='failed') {expect(result.expected).toBeTruthy();expect(result.actual.page.items).toEqual([row]);}
});
