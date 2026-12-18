import {test,expect} from 'bun:test';
import {exercise} from '../mcp/qa14/cases.mjs';
function ports(fault) {
 const rows=[];
 return {
  request:async(path,options={})=>{
   if(options.method==='POST') {const row={...options.body,id:String(rows.length+1)};rows.push(row);return row;}
   const q=new URL(path,'http://fixture').searchParams;
   if(q.get('environment')==='stage') return {status:fault==='accept-invalid'?200:400,result:{code:'bad_request'}};
   let items=rows.filter(r=>r.category===q.get('category'));
   if(q.get('environment')) items=items.filter(r=>r.environment===q.get('environment'));
   items.sort((a,b)=>a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
   if(fault==='case-order') items.reverse();
   if(q.get('order')==='desc') items.reverse();
   const total=items.length,offset=Number(q.get('offset')||0);
   items=items.slice(offset,offset+Number(q.get('limit')||100));
   if(fault==='lost-row') items=[];
   return {items,total:fault==='empty-total'&&!items.length?0:total};
  },
  mcp:async(name,args)=> name==='get_connector'?{connector:{...rows.find(r=>r.id===args.id),...(fault==='wrong-detail'?{id:'foreign'}:{})}}:
   {items:rows.filter(r=>r.category===args.category).map(r=>({...r,id:fault==='foreign-mcp'?'foreign':r.id}))},
 };
}
for(const index of [0,1,2]) test(`AC-${index+1}: observed correct behavior passes`,async()=>expect((await exercise(index,ports())).status).toBe('passed'));
for(const [index,fault] of [[0,'accept-invalid'],[0,'lost-row'],[0,'wrong-detail'],[1,'case-order'],[1,'foreign-mcp'],[2,'empty-total'],[2,'lost-row'],[2,'foreign-mcp']]) test(`AC-${index+1}: ${fault} fails with evidence`,async()=>{
 const result=await exercise(index,ports(fault));expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
});
for(const index of [0,1,2]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
