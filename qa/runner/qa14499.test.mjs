import {test,expect} from 'bun:test';
import catalog from '../journeys/catalog.json';
import {selectedCases} from './core/plan.ts';
import {readFileSync} from 'node:fs';
import {exercise,judge,ids,expected,readerPrincipal,writerPrincipal,usedTools,awaitPublicOrigin} from '../mcp/qa14499/cases.mjs';
const productTools=['find_workflow','run_workflow','list_executions','get_execution','get_knowledge_source','whoami','confirm_tool_call'];
const adminToolset=[...productTools,'update_knowledge_source','delete_workflow'].sort();
// In-memory Engine HTTP, browser session and MCP ports with documented behaviour; each fault breaks one part of it.
function ports(fault) {
 let next=0;
 const id=prefix=>prefix+'-'+String(++next).padStart(4,'0');
 const workflows=new Map(),executions=[],sources=new Map(),claimed=[];
 const run=(workflow_id,status='succeeded')=>{const row={id:id('exec'),workflow_id,status};executions.push(row);return row;};
 const listOf=workflow_id=>executions.filter(row=>row.workflow_id===workflow_id).map(row=>({...row}));
 const request=async(path,options={})=>{
  const url=new URL(path,'http://fixture'),method=options.method??'GET',as=options.as;
  if(!as) throw new Error('no principal');
  if(method==='POST'&&url.pathname==='/v1/workflows/drafts') {
   if(as!==writerPrincipal) throw new Error('fixture written by '+as);
   const row={id:id('wf'),version:id('ver'),slug:options.body.definition.slug,current:null,authority:null};
   workflows.set(row.id,row);return {workflow_id:row.id,version_id:row.version};
  }
  const parts=url.pathname.split('/');
  if(url.pathname.endsWith('/authority-preview')) return {digest:'sha256:fixture',suggested_bounds:{max_cost_cents:0}};
  if(method==='GET'&&parts[2]==='workflows'&&parts.length===4) {
   const row=workflows.get(parts[3]);
   return {id:row.id,lifecycle:'active',current_version_id:row.current,authority_environments:{dev:row.authority?{state:'approved',ready_for_new_run:true}:null,prod:null}};
  }
  if(method==='GET'&&url.pathname==='/v1/executions') {
   const rows=listOf(url.searchParams.get('workflow_id'));
   if(fault==='http-list-misses-run') return {items:rows.slice(0,-1)};
   return {items:rows.map(row=>({...row,execution_id:row.id}))};
  }
  if(method==='GET'&&parts[2]==='executions') {
   const row=executions.find(entry=>entry.id===parts[3]);
   return {...row,workflow_id:fault==='http-detail-other-workflow'?'wf-elsewhere':row.workflow_id};
  }
  if(method==='POST'&&url.pathname==='/v1/knowledge-sources/inline') {
   if(as!==writerPrincipal) throw new Error('fixture written by '+as);
   const row={id:id('src'),name:options.body.name};sources.set(row.id,row);return row;
  }
  throw new Error('unexpected '+method+' '+path);
 };
 const read=async(path,options={})=>{
  if(!options.as) throw new Error('no principal');
  const row=sources.get(path.split('/')[3]);
  if(!row) return {status:404,body:{code:'not_found'}};
  if(fault==='http-read-404'&&sources.size&&row.pending) return {status:404,body:{code:'not_found'}};
  return {status:200,body:{id:fault==='http-read-other-id'&&row.pending?'src-elsewhere':row.id,name:row.name}};
 };
 const session=async(path,options={})=>{
  const row=workflows.get(path.split('/')[3]);
  row.authority={environment:options.body.execution_environment};row.current=options.body.workflow_version_id;
  return {id:id('auth')};
 };
 const call=async(tool,args)=>{
  if(tool==='list_executions') return {items:listOf(args.workflow_id),total:listOf(args.workflow_id).length};
  if(tool==='get_execution') {
   const row=executions.find(entry=>entry.id===args.id);
   return {execution:{...row,status:fault==='mcp-detail-running'?'running':row.status}};
  }
  if(tool==='run_workflow') {
   const workflow=[...workflows.values()].find(row=>row.slug===args.workflow);
   if(fault==='run-asks') return {status:'needs_confirm',tool,tool_call_id:'call-1',approval_url:null,reason:{class:'guard',rule_id:'write_gate'},protocol_error:false};
   if(fault==='run-refused') return {ok:false,data:{error:'not_found'},protocol_error:true};
   const row=run(workflow.id,fault==='run-fails'?'failed':'succeeded');
   if(fault==='run-twice') run(workflow.id);
   if(fault==='run-other-workflow') row.workflow_id=id('wf');
   return {execution_id:fault==='run-names-other-execution'?'exec-elsewhere':row.id,status:row.status,output:{total:7},protocol_error:false};
  }
  if(tool==='update_knowledge_source') {
   const row=sources.get(args.id);
   if(fault==='rename-applied') {row.name=args.name;return {ok:true,data:{updated:true,knowledge_source:{id:row.id,name:row.name}},protocol_error:false};}
   if(fault==='rename-applied-behind-envelope') row.name=args.name;
   row.pending=true;
   return {status:'needs_confirm',tool:fault==='envelope-other-tool'?'save_task':tool,tool_call_id:fault==='envelope-without-id'?null:'call-2',
    approval_url:fault==='envelope-without-link'?null:'http://127.0.0.1/v1/tool-approvals/decide?t=x',protocol_error:false};
  }
  throw new Error('unexpected tool '+tool);
 };
 const discovery=fault==='product-equals-admin'?{admin:adminToolset,product:adminToolset}
  :fault==='product-lists-rename'?{admin:adminToolset,product:[...productTools,'update_knowledge_source']}
  :fault==='admin-misses-tool'?{admin:adminToolset.filter(tool=>tool!=='list_executions'&&tool!=='update_knowledge_source'),product:productTools}
  :{admin:adminToolset,product:productTools};
 return {request,read,session,call,discovery,claim:execution=>claimed.push(execution),pause:async()=>{},claimed};
}
test('cases cover exactly the two QA-14499 journeys',()=>expect(ids).toEqual([
 'mcp-operator-invoke-and-verify-execution',
 'mcp-operator-verify-pending-knowledge-change',
]));
for(const [index,id] of ids.entries()) {
 test(`AC-${index+1}: ${id} is registered in a catalog suite that selects it alone`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(['automated','known-failing']).toContain(journey.status);
  expect(journey.suite).toBe('launcher-qa14499-mcp');
  expect(journey.source.path).toBe('qa/mcp/qa14499/journey.mjs');
  expect(catalog.suites[journey.suite].cases).toContain(id);
  expect(catalog.suites[journey.suite].command).toEqual(['bash','qa/mcp/qa14499/local.sh']);
  expect(selectedCases(catalog,journey.suite,{kind:'main'},[id])).toEqual([id]);
 });
 test(`AC-${index+1}: the catalog criterion is the English criterion the verdict checks`,()=>{
  const journey=catalog.journeys.find(entry=>entry.id===id);
  expect(journey.criteria).toEqual([expected[index]]);expect(journey.expected).toBe(expected[index]);
  expect(JSON.stringify(journey)).not.toMatch(/[\u00e4\u00f6\u00fc\u00df\u00c4\u00d6\u00dc]/);
 });
 test(`AC-${index+1}: observed correct behavior passes`,async()=>{
  const result=await exercise(index,ports());
  expect(result.diagnostic).toBeUndefined();expect(result.reason).toBeUndefined();expect(result.status).toBe('passed');
 });
}
test('AC-1: a known-failing journey names its defect',()=>{
 for(const journey of catalog.journeys.filter(entry=>ids.includes(entry.id)&&entry.status==='known-failing')) expect(journey.reason.length).toBeGreaterThan(80);
});
const faults=[
 [0,'run-asks'],[0,'run-refused'],[0,'run-fails'],[0,'run-twice'],[0,'run-other-workflow'],[0,'run-names-other-execution'],
 [0,'http-list-misses-run'],[0,'http-detail-other-workflow'],[0,'mcp-detail-running'],[0,'product-equals-admin'],[0,'admin-misses-tool'],
 [1,'rename-applied'],[1,'rename-applied-behind-envelope'],[1,'envelope-other-tool'],[1,'envelope-without-id'],[1,'envelope-without-link'],
 [1,'http-read-404'],[1,'http-read-other-id'],[1,'product-lists-rename'],[1,'product-equals-admin'],[1,'admin-misses-tool'],
];
for(const [index,fault] of faults) test(`AC-${index+1}: ${fault} fails with expected and actual`,async()=>{
 const result=await exercise(index,ports(fault));
 expect(result.status).toBe('failed');expect(result.expected).toBe(expected[index]);expect(result.actual).toBeTruthy();
 expect(result.diagnostic??result.reason).toBeTruthy();
});
test('AC-1: a run that asks for confirmation reports the observed answer and no execution',async()=>{
 const result=await exercise(0,ports('run-asks'));
 expect(result.diagnostic).toContain('exactly one new execution');
 expect(result.diagnostic).toContain('needs_confirm');expect(result.diagnostic).toContain('write_gate');
 expect(result.actual.after.mcp).toEqual([]);expect(result.actual.after.http).toEqual([]);
});
test('AC-1: the execution the MCP call created is claimed for the Engine-log check',async()=>{
 const fixture=ports(),result=await exercise(0,fixture);
 expect(result.status).toBe('passed');
 expect([...new Set(fixture.claimed)]).toEqual([result.actual.mcpDetail.id]);
});
test('AC-2: the approval link is not written to the evidence',async()=>{
 const result=await exercise(1,ports());
 expect(JSON.stringify(result)).not.toContain('tool-approvals');
 expect(result.actual.envelope.approval_url).toBe('[present]');
});
for(const index of [0,1]) test(`AC-${index+1}: unreachable Engine blocks`,async()=>{
 const result=await exercise(index,{...ports(),request:async()=>{throw new Error('unreachable',{cause:{code:'ECONNREFUSED'}});}});
 expect(result.status).toBe('blocked');expect(result.reason).toBe('unreachable');
});
for(const index of [0,1]) test(`AC-${index+1}: an MCP transport error fails instead of passing`,async()=>{
 const result=await exercise(index,{...ports(),call:async tool=>{throw new Error(tool+' is visible for QA14499 MCP operator');}});
 expect(result.status).toBe('failed');expect(result.reason).toContain('visible');
});
// Readbacks go out as the independent reader; only the owner writes fixtures.
for(const index of [0,1]) test(`AC-${index+1}: every HTTP readback runs as the independent reader, writes only as the owner`,async()=>{
 const fixture=ports(),calls=[];
 const log=port=>async(path,options={})=>{calls.push({method:options.method??'GET',path,as:options.as});return fixture[port](path,options);};
 const result=await exercise(index,{...fixture,request:log('request'),read:log('read')});
 expect(result.status).toBe('passed');
 const reads=calls.filter(c=>c.method==='GET'&&!c.path.includes('authority-preview'));
 expect(reads.length).toBeGreaterThan(0);
 expect(reads.filter(c=>c.as!==readerPrincipal)).toEqual([]);
 expect(calls.filter(c=>(c.method!=='GET'||c.path.includes('authority-preview'))&&c.as!==writerPrincipal)).toEqual([]);
});
test('Given: product mode may list the read tools, but must not list the same tool set as admin mode',()=>{
 const base={discovery:{admin:adminToolset,product:productTools}};
 expect(usedTools[0].every(tool=>productTools.includes(tool))).toBe(true);
 const result=judge(0,{...base,workflow:{id:'wf',version_id:'v'},published:{current_version_id:'v',dev:'approved'},invoked:{status:'succeeded'},
  before:{mcp:[],http:[]},after:{mcp:[{id:'e',workflow_id:'wf',status:'succeeded'}],http:[{id:'e',workflow_id:'wf',status:'succeeded'}]},
  mcpDetail:{id:'e',workflow_id:'wf',status:'succeeded'},httpDetail:{id:'e',workflow_id:'wf',status:'succeeded'}});
 expect(result.status).toBe('passed');
});
test('AC-1: an execution that existed before the call is not counted as new',()=>{
 const old={id:'old',workflow_id:'wf',status:'succeeded'};
 const result=judge(0,{discovery:{admin:adminToolset,product:productTools},workflow:{id:'wf',version_id:'v'},published:{current_version_id:'v',dev:'approved'},
  invoked:{status:'needs_confirm',reason:{rule_id:'write_gate'}},before:{mcp:[old],http:[old]},after:{mcp:[old],http:[old]}});
 expect(result.status).toBe('failed');expect(result.diagnostic).toContain('shows 0');
});
// Acceptance round 1: the approval link is built from server.public_base_url, which applies on the Engine's
// config tick after the PUT. The harness waits for the active origin before its first MCP call.
test('setup: the public origin wait polls until the Engine names the configured origin',async()=>{
 let polls=0,slept=0;
 const result=await awaitPublicOrigin({base:'http://127.0.0.1:4100',pause:async()=>{slept++;},
  resource:async()=>++polls<4?'http://localhost:3000/mcp':'http://127.0.0.1:4100/mcp'});
 expect(result.polls).toBe(4);expect(slept).toBe(3);
});
test('setup: a public origin that never becomes active stops the run with the observed origin',async()=>{
 let clock=0;
 const waiting=awaitPublicOrigin({base:'http://127.0.0.1:4100',timeoutMs:1000,intervalMs:250,now:()=>clock,
  pause:async ms=>{clock+=ms;},resource:async()=>undefined});
 await expect(waiting).rejects.toThrow(/did not become active within 1000 ms.*null.*127\.0\.0\.1:4100\/mcp/);
});
test('setup: the journey waits for the public origin after setting it and before any MCP call',()=>{
 const source=readFileSync(new URL('../mcp/qa14499/journey.mjs',import.meta.url),'utf8');
 const put=source.indexOf("'/v1/settings/server.public_base_url'"),wait=source.indexOf('await awaitPublicOrigin('),mcp=source.indexOf('await connect(');
 expect(put).toBeGreaterThan(0);expect(wait).toBeGreaterThan(put);expect(mcp).toBeGreaterThan(wait);
 expect(source).toContain("'/.well-known/oauth-protected-resource'");
});
