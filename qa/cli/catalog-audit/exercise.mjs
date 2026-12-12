import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ledger,purpose,counts,alias} from './verdicts.mjs';
export const ids=['auditor-exports-complete-ledger-beyond-list-ceiling','catalog-category-clear-purpose-without-moving-members','catalog-category-counts-reconcile-distinct-resource-kinds','category-alias-accepts-eighty-unicode-characters'];
const task=name=>({name,goal:'Review synthetic tally',done_when:'Report tally',environment:'dev',
 plan:{title:'Review',goal:'Review synthetic tally',cancelled:false,completion_step_id:null,steps:[{id:'review',label:'Review tally',depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null,criterion:{kind:'assessment',description:'Tally reviewed',result:null}}]},
 bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false}});
export async function exercise(id,{request,cli,readExport}) {
 const ok=async(path,method='GET',body,status=200)=>{
  const reply=await request(path,method,body);assert.equal(reply.status,status,`${method} ${path}: ${JSON.stringify(reply.data)}`);return reply.data;
 };
 const categories='/v1/categories', intake='/v1/intake/items';
 const summary=async name=>(await ok(categories)).categories.find(x=>x.category===name);
 const collect=(category,title='Synthetic catalog item')=>ok(intake,'POST',{title,body:'Synthetic inventory content',category,captured_at:new Date().toISOString(),client_request_id:randomUUID()},201);
 const edit=async(name,purpose,aliases)=>{
  const current=await summary(name);
  return request(categories+'/'+name+'/rename','POST',{to:name,purpose,aliases,expected_source_revision:current.revision,expected_target_revision:current.revision});
 };
 const cliCategory=async name=>{
  const result=await cli(['categories','list','--json']);assert.equal(result.exit,0,result.stderr);
  return JSON.parse(result.stdout).find(x=>x.category===name);
 };
 if(id===ids[0]){
  let target=await ok('/v1/tasks','POST',task('Export target'),201);
  const control=await ok('/v1/tasks','POST',task('Excluded control'),201);
  await ok('/v1/tasks/'+control.id,'PUT',{...task('Excluded updated'),expected_revision:control.revision});
  for(let i=1;i<=501;i++) target=await ok('/v1/tasks/'+target.id,'PUT',{...task('Inventory 東京 '+i),expected_revision:target.revision});
  const filters={action:'task.updated',resource_type:'task',resource_id:target.id,limit:'500'};
  const rows=[],cursors=new Set();let cursor;
  do {
   const page=await ok('/v1/audit-log?'+new URLSearchParams({...filters,...(cursor?{cursor}:{})}));
   rows.push(...page.items);cursor=page.next_cursor;
   if(cursor){assert.ok(!cursors.has(cursor),'HTTP pagination repeated cursor');cursors.add(cursor);assert.ok(cursors.size<10,'HTTP pagination did not end');}
  }while(cursor);
  assert.equal(rows.length,501,'independent HTTP persisted updates');
  const exported=await cli(['audit','export','--action=task.updated','--resource-type=task','--resource-id='+target.id,'--output={export}']);
  assert.equal(exported.exit,0,exported.stderr);
  const raw=await readExport();const data=raw.split('\n').filter(Boolean).map(line=>JSON.parse(line));
  return ledger(rows.map(x=>x.id),data.map(x=>x.id));
 }
 if(id===ids[1]){
  const name='qa-purpose-reset',item=await collect(name);
  const seeded=await edit(name,'Manual inventory · 東京',['dispatch']);assert.equal(seeded.status,200);
  const before=await summary(name);assert.equal(before.purpose,'Manual inventory · 東京');assert.equal(before.purpose_source,'human');
  const reset=await edit(name,null,['dispatch']);
  const after=await summary(name),saved=await ok(intake+'/'+item.id),listed=await cliCategory(name);
  assert.equal(reset.status,200,JSON.stringify(reset));
  assert.equal(after.total,1);assert.equal(after.counts.intake,1);
  return purpose({...after,category:saved.category,id:saved.id,total:listed?.total,intake:listed?.intake},name,item.id);
 }
 if(id===ids[2]){
  const name='qa-distinct-kinds';
  const workflow=await ok('/v1/workflows','POST',{name:'Synthetic inventory',slug:'qa-distinct-kinds',steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}]},201);
  await ok('/v1/workflows/'+workflow.id+'/metadata','PATCH',{category:name});
  const upload=await ok(intake+'/file','POST',{filename:'Inventory.txt',content_type:'text/plain',content_base64:Buffer.from('Synthetic inventory').toString('base64'),client_request_id:randomUUID(),captured_at:new Date().toISOString()},201);
  const file=(await ok(intake+'/'+upload.id)).attachment.file_id;
  await ok('/v1/files/'+file,'PATCH',{category:name});
  const item=await collect(name);await collect('qa-excluded-category');
  for(const [path,expected] of [['/v1/workflows/'+workflow.id,workflow.id],['/v1/files/'+file,file],[intake+'/'+item.id,item.id]]){
   const saved=await ok(path);assert.equal(saved.id,expected);assert.equal(saved.category,name);
  }
  const http=await summary(name),cliRow=await cliCategory(name);
  return counts({total:http.total,...http.counts},cliRow);
 }
 if(id===ids[3]){
  const name='qa-unicode-boundary',item=await collect(name);
  const control=await edit(name,'Alias control',['a'.repeat(80)]);
  assert.deepEqual((await summary(name)).aliases,['a'.repeat(80)]);
  const accepted=await edit(name,'Alias control',['🟦'.repeat(80)]);
  const saved=await summary(name);
  const rejected=await edit(name,'Alias control',['🟦'.repeat(81)]);
  const after=await summary(name),member=await ok(intake+'/'+item.id),listed=await cliCategory(name);
  assert.equal(member.category,name);assert.equal(member.id,item.id);assert.equal(listed?.total,1);
  return alias({control:control.status,accepted:accepted.status,rejected:rejected.status,saved:saved.aliases,after:after.aliases});
 }
 throw new Error('Unknown journey '+id);
}
