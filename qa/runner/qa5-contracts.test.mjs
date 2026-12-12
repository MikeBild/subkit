import { expect, test } from 'bun:test';
const moduleUrl = new URL('../mcp/qa5/cases.mjs', import.meta.url);
const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
const good = [
 {revision:2,meta:{revision:2,logos:{light:true}},asset:{content_base64:png.toString('base64')},http:png},
 {id:'chat',selected:'a',excluded:'b',before:{draft:{session:{intake_item_ids:['a'],intake_review_locked:true}}},after:{conversation:{id:'chat'},draft:{session:{intake_item_ids:['a'],intake_review_locked:true}},messages:[{role:'user',parts:[{type:'text',text:'followup'}]}]},message:'followup',other:{id:'b'}},
 {page:{items:[{id:'a'}],categories:[{category:'north',count:2},{category:'south',count:1}]},north:[{id:'a'},{id:'b'}],south:[{id:'c'}]},
 {target:'a',description:'Synthetic Zephyr ledger',page:{items:[{id:'a'}],total:1},detail:{id:'a',description:'Synthetic Zephyr ledger'}}
];
const bad = [
 [{meta:{revision:2,logos:{light:false}}},{http:Buffer.from('different')},{meta:{revision:2,logos:{light:true},content_base64:png.toString('base64')}}],
 [{other:{id:'a'}},{after:{...good[1].after,messages:[]}},{after:{...good[1].after,draft:{session:{intake_item_ids:['a','b'],intake_review_locked:true}}}},{before:{draft:{session:{intake_item_ids:['a'],intake_review_locked:false}}}}],
 [{page:{items:[{}],categories:[{category:'north',count:1},{category:'south',count:1}]}},{north:[{id:'a'}]},{page:{items:[],categories:good[2].page.categories}}],
 [{page:{items:[{id:'a'},{id:'b'}],total:2}},{detail:{id:'a',description:'truncated'}},{detail:{id:'b',description:good[3].description}}]
];
for(let i=0;i<4;i++) {
 test(`AC-${i+1}: accepts complete independent observations`,async()=>{
  const {judge}=await import(moduleUrl.href); expect(judge(i,good[i]).status).toBe('passed');
 });
 for(const [j,change] of bad[i].entries()) test(`AC-${i+1}: rejects contract violation ${j}`,async()=>{
  const {judge}=await import(moduleUrl.href);const result=judge(i,{...good[i],...change});
  expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
 });
}
for (const count of [2,1]) test(`AC-3: exercise reads independent category counts ${count}`,async()=>{
 const {exercise}=await import(moduleUrl.href); const calls=[];
 const result=await exercise(2,{
  request:async(path,options)=>{calls.push(path);return options?.method==='POST'?{id:'seed'}:{items:[{id:'seed'}],categories:[{category:'north',count},{category:'south',count:1}]};},
  mcp:async(name,args)=>{calls.push(name+':'+args.category);return {items:args.category==='north'?[{},{}]:[{}]};}
 });
 expect(result.status).toBe(count===2?'passed':'failed');
 expect(calls).toContain('/v1/connectors?limit=1');
 expect(calls).toContain('list_connectors:north');expect(calls).toContain('list_connectors:south');
});
