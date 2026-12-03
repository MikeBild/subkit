import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const source=process.env.QA_LOCAL_SOURCE, target=process.env.QA_TARGET_BASE, out=process.env.QA_WORKSPACE_MOVE_OUTPUT;
const secret=process.env.QA_LOCAL_LAUNCH_SECRET, cli=process.env.QA_CLI;
assert(source && target && source !== target && out && secret && cli && process.env.QA_TARGET_BOOTSTRAP);
for (const base of [source, target]) {
 assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
}
const scratch=mkdtempSync(join(tmpdir(),'qa-local-move-'));
const rows=[];
const record=(id,status,expected,actual)=>{rows.push({id,status,expected,actual});writeFileSync(out+'/spec-results.json',JSON.stringify({schema_version:1,cases:rows},null,2)+'\n');};
async function api(base,path,{method='GET',body,key,cookie,csrf,installation,status=200}={}){
 const headers={'content-type':'application/json'};
 if(key) headers.authorization='Bearer '+key;
 if(cookie) {headers.cookie=cookie;headers.origin=base;if (csrf) headers['x-subkit-csrf']=csrf;}
 const prefix=installation?'/cockpit/i/'+installation+'/api':'';
 const r=await fetch(base+prefix+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const data=await r.json().catch(()=>({}));
 assert.equal(r.status,status,method+' '+path+' '+(typeof data.code==='string' && /^[a-z_]+$/.test(data.code) ? data.code : ''));
 return data;
}
function command(base,key,args){
 const r=spawnSync(cli,args,{encoding:'utf8',timeout:90000,env:{PATH:process.env.PATH,HOME:scratch,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1',NO_COLOR:'1'}});
 assert.equal(r.status,0,"CLI package import exit status");
 try { return JSON.parse(r.stdout); } catch { throw new Error("CLI package import did not return JSON"); }
}
try {
 const localResponse=await fetch(source+'/v1/identity/local-session',{method:'POST',headers:{'content-type':'application/json','x-subkit-launch-secret':secret},body:JSON.stringify({device_id:'c9e07787-1ad5-44f4-b6a3-8a46e4cc9a20',device_label:'QA Linux local-workspace',owner:{name:'QA Workspace Owner'}})});
 assert.equal(localResponse.status,200,"local owner session");
 const local=await localResponse.json();
 const session=localResponse.headers.getSetCookie()[0]?.split(';',1)[0];
 assert(session);
 // Obtain a source operator key through the authenticated launcher installation.
 const browser={cookie:session,installation:local.installation_id};
 const {csrf_token}=await api(source,'/v1/cockpit/bootstrap',browser);
 assert(csrf_token,'Cockpit session CSRF proof');
 const who=await api(source,'/v1/identity/whoami',browser);
 const sourceKey=(await api(source,'/v1/identity/api-keys',{method:'POST',...browser,csrf:csrf_token,body:{name:'QA workspace move source',owner_kind:'user',owner_id:who.id},status:201})).plaintext_key;
 const boot=await api(target,'/v1/bootstrap/complete',{method:'POST',body:{token:process.env.QA_TARGET_BOOTSTRAP,tenant_name:'QA move destination',admin_email:'move-target@subkit-qa.example',llm_provider:'mock',llm_api_key:'mock'}});
 const targetKey=(await api(target,'/v1/identity/api-keys',{method:'POST',key:boot.api_key,body:{name:'QA workspace move target',owner_kind:'user',owner_id:boot.user_id},status:201})).plaintext_key;
 const sourceIdentity=await api(source,'/v1/identity/whoami',{key:sourceKey});
 const targetIdentity=await api(target,'/v1/identity/whoami',{key:targetKey});
 assert(sourceIdentity.tenant_id && targetIdentity.tenant_id && sourceIdentity.tenant_id!==targetIdentity.tenant_id,
  'source and target use independently provisioned tenants');
 const marker='MOVE-QA-482: retain this exact local operator note.';
 const skill=await api(source,'/v1/skills',{method:'POST',key:sourceKey,body:{scope:'global',title:'Local move operator note',category:'qa-local-move',body:marker},status:201});
 const archive=join(scratch,'local-workspace.zip');
 const moved=await fetch(source+'/v1/local-workspace/move-to-server',{method:'POST',headers:{'content-type':'application/json','x-subkit-launch-secret':secret},body:JSON.stringify({server_origin:target})});
 assert.equal(moved.status,200,'move-to-server export');
 assert.equal(moved.headers.get('content-type'),'application/zip');
 assert(moved.headers.has('x-subkit-file-id'),'export file reference');
 const bytes=Buffer.from(await moved.arrayBuffer()); writeFileSync(archive,bytes);
 assert.equal(bytes.subarray(0,2).toString('hex'),'504b');
 const digest=createHash('sha256').update(bytes).digest('hex');
 const zipEntry=(name)=>{
  const result=spawnSync('unzip',['-p',archive,name],{encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,'read move archive entry');
  try { return JSON.parse(result.stdout); } catch { throw new Error('move archive entry did not contain JSON'); }
 };
 const manifest=zipEntry('manifest.json');
 assert.equal(manifest.format,'subkit-package/v1');
 const payloads=manifest.items.filter(item=>item.kind==='skill').filter(item=>{
  assert(/^[A-Za-z0-9_./-]+\.json$/.test(item.path),'expected package skill path');
  const payload=zipEntry(item.path);
  return payload.body===marker && payload.title===skill.title;
 });
 assert.equal(payloads.length,1,'move ZIP must contain the exact synthetic skill payload');
 const baseline=await api(target,'/v1/skills',{key:targetKey});
 const form=new FormData();
 form.append('archive',new Blob([bytes],{type:'application/zip'}),'local-workspace.zip');
 const preview=await fetch(target+'/v1/packages/import/preview',{method:'POST',headers:{authorization:'Bearer '+targetKey},body:form});
 assert.equal(preview.status,200,'destination preview');
 const planned=(await preview.json()).plan.items.filter(item=>item.kind==='skill' && item.action==='create' && item.key===payloads[0].key);
 assert.equal(planned.length,1,'destination preview must plan the exported skill');
 const afterPreview=await api(target,'/v1/skills',{key:targetKey});
 assert.deepEqual(afterPreview,baseline,'preview leaves destination skills unchanged');
 const imported=command(target,targetKey,['packages','import',archive,'--yes','--json']);
 assert(imported.result.install_id,'destination install receipt');
 const installed=imported.result.items.filter(item=>item.kind==='skill' && item.key===payloads[0].key && item.local_id);
 let matchingSkillCount=0;
 for (const item of installed) {
  const targetAfter=await api(target,'/v1/skills/'+item.local_id,{key:targetKey});
  if (targetAfter.body===marker && targetAfter.title===skill.title) matchingSkillCount++;
 }
 assert.equal(matchingSkillCount,1,'one installed target skill contains the exact synthetic note');
 const sourceAfter=await api(source,'/v1/skills/'+skill.id,{key:sourceKey});
 assert(sourceAfter.body===marker,'source still contains the exact synthetic note');
 record('local-workspace-move-export-import-readback','passed','Local workspace export transfers a known operator note to the separate server and leaves the source readable.',{zip_sha256:digest,archive_payload_matches:true,distinct_tenants:true,preview_skill_creates:planned.length,preview_target_unchanged:true,source_retained:true,target_body_matches:true,target_install_id:imported.result.install_id});
} catch(error) {record('local-workspace-move-export-import-readback','blocked','Signed local-workspace source, server target and post-transfer readbacks must complete.',{error:String(error.message).slice(0,500)});process.exitCode=1;} finally { rmSync(scratch,{recursive:true,force:true}); }
