import {test,expect} from 'bun:test';
import {exercise,ids} from '../mcp/qa17/cases.mjs';
// In-memory Engine HTTP and MCP ports; each fault breaks one documented behaviour.
function ports(fault) {
 const rows=[];
 return {
  request:async(path,options={})=>{
   if(options.method==='POST') {
    const row={...options.body,id:String(rows.length+1),description_source:options.body.description?'human':null};
    if(fault==='llm-label'&&row.description) row.description_source='llm';
    rows.push(row);return row;
   }
   const query=new URL(path,'http://fixture').searchParams,q=query.get('q');
   if(q!==null&&q.length>200) return options.raw?{status:fault==='accept-overlong'?200:400,result:fault==='accept-overlong'?{items:[],total:0}:{code:'bad_request'}}:Promise.reject(new Error('HTTP 400'));
   if(q!==null&&q.length===200&&fault==='refuse-boundary') return options.raw?{status:400,result:{code:'bad_request'}}:Promise.reject(new Error('HTTP 400'));
   let items=rows.filter(r=>r.category===query.get('category'));
   if(q) items=items.filter(r=>[r.slug,r.name,...(fault==='no-url-search'?[]:[r.base_url])].some(field=>field.includes(q))||(fault==='peer-leak'&&r.slug.includes('peer')));
   if(q&&fault==='lost-recovery') items=[];
   const source=query.get('description_source');
   if(source) items=items.filter(r=>r.description_source===source||(fault==='llm-leak'&&source==='llm'));
   const result={items,total:items.length};
   return options.raw?{status:200,result}:result;
  },
  mcp:async(name,args)=>{
   if(name==='get_connector') {
    const connector={...rows.find(r=>r.id===args.id)};
    if(fault==='wrong-mcp-url') connector.base_url='https://supplier.example.test/elsewhere';
    if(fault==='wrong-mcp-description') connector.description='Generated summary';
    return {connector};
   }
   return {items:rows.filter(r=>r.category===args.category).map(r=>({...r,id:fault==='foreign-mcp'?'foreign':r.id}))};
  },
 };
}
test('cases cover exactly the three QA-17 journeys',()=>expect(ids).toEqual([
 'integration-connector-search-by-url-path',
 'integration-connector-search-rejects-overlong-query-and-recovers',
 'integration-description-source-human-filters-authored-connector',
]));
for(const index of [0,1,2]) test(`AC-${index+1}: observed correct behavior passes`,async()=>{
 const result=await exercise(index,ports());
 expect(result.diagnostic).toBeUndefined();expect(result.status).toBe('passed');
});
const faults=[[0,'no-url-search'],[0,'peer-leak'],[0,'wrong-mcp-url'],
 [1,'accept-overlong'],[1,'refuse-boundary'],[1,'lost-recovery'],[1,'foreign-mcp'],
 [2,'llm-label'],[2,'llm-leak'],[2,'wrong-mcp-description']];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBeTruthy();expect(result.actual).toBeTruthy();
});
for(const index of [0,1,2]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
