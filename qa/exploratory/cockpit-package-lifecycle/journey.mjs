import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??"playwright");
const out=process.env.QA_COCKPIT_PACKAGE_OUTPUT??process.env.QA_RUNTIME+"/evidence"; mkdirSync(out,{recursive:true});
const release=JSON.parse(process.env.QA_RELEASE??"{}");
assert.equal(release.tag,process.env.QA_RELEASE_TAG); assert.ok(release.product_commit);
writeFileSync(out+"/release-contract.json",JSON.stringify({tag:release.tag,product_commit:release.product_commit,release_id:release.release_id},null,2)+"\n");
const sourceBase=new URL(process.env.QA_SOURCE_BASE),targetBase=new URL(process.env.QA_TARGET_BASE);
assert.equal(sourceBase.hostname,"127.0.0.1");assert.equal(targetBase.hostname,"127.0.0.1");
const report={release:release.tag,product_commit:release.product_commit,cases:[]};
async function api(base,key,path,{method="GET",body,expected=200}={}){
 const r=await fetch(new URL(path,base),{method,headers:{"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const d=await r.json().catch(()=>null);assert.equal(r.status,expected,method+" "+path+" "+(d?.code??""));return d;
}
async function boot(base,token,label){return api(base,null,"/v1/bootstrap/complete",{method:"POST",body:{token,admin_email:"qa-package-"+label+"@example.test",tenant_name:"QA Package "+label,llm_provider:"mock",llm_api_key:"mock"}})}
const source=await boot(sourceBase,process.env.QA_SOURCE_BOOTSTRAP,"source"),target=await boot(targetBase,process.env.QA_TARGET_BOOTSTRAP,"target");
assert.notEqual(source.tenant_id,target.tenant_id);
async function userKey(base,boot) {
 const issued=await api(base,boot.api_key,"/v1/identity/api-keys",{method:"POST",expected:201,
  body:{owner_kind:"user",owner_id:boot.user_id,name:"QA package owner"}});
 return issued.plaintext_key;
}
const category="qa-package-cockpit";
const connector=await api(sourceBase,source.api_key,"/v1/connectors",{method:"POST",expected:201,body:{name:"QA package receiver",slug:"qa-package-receiver",driver:"http",environment:"dev",base_url:"https://qa-package.invalid",auth_type:"none",category}});
const created=await api(sourceBase,source.api_key,"/v1/workflows/drafts",{method:"POST",expected:201,body:{category,definition:{name:"QA package briefing",slug:"qa-package-briefing",steps:[{id:"read",kind:"request",connector_id:connector.id,method:"GET",path:"/briefing"}]}}});
await api(sourceBase,source.api_key,"/v1/workflows/"+created.workflow_id+"/metadata",{method:"PATCH",body:{category}});
async function list(base,key,path){const d=await api(base,key,path);return (d.items??d).map(x=>x.id).sort()}
async function inventory(){return {workflows:await list(targetBase,target.api_key,"/v1/workflows"),connectors:await list(targetBase,target.api_key,"/v1/connectors"),installs:await list(targetBase,target.api_key,"/v1/packages/installs")}}
async function login(browser,base,key){const context=await browser.newContext({locale:"en-US",timezoneId:"UTC",viewport:{width:1440,height:940}}),page=await context.newPage();page.setDefaultTimeout(12000);await page.goto(base.href);await page.getByTestId("auth-provider-api-key").click();const field=page.locator('input[name="api_key"]');await field.fill(key);await field.locator("xpath=ancestor::form").locator('button[type="submit"]').click();await page.waitForURL(/\/cockpit(?:[/?#]|$)/);const skip=page.getByTestId("setup-skip").filter({visible:true}).first();const nav=page.getByTestId("nav-settings").filter({visible:true}).first();await nav.or(skip).first().waitFor();if(await skip.isVisible())await skip.click();await nav.waitFor();return {context,page}}
async function settings(page,base){const href=new URL("/cockpit/settings?area=operations#packages",base).href;if(page.url()===href)await page.reload();else await page.goto(href);await page.getByTestId("settings-packages").waitFor()}
async function snap(page,file){await page.screenshot({path:out+"/"+file,animations:"disabled",mask:[page.locator('input[name="api_key"], [data-sensitive="true"]'),page.getByText(/@example\.test/).filter({visible:true})]})}
async function check(id,expected,page,fn){const row={id,expected,status:"inconclusive",steps:[]};report.cases.push(row);try{row.steps=await fn();row.status="passed"}catch(e){row.error=String(e?.message??e).slice(0,300);await snap(page,id+"-stopped.png").catch(()=>{})}writeFileSync(out+"/spec-results.json",JSON.stringify(report,null,2)+"\n");if(row.status!=="passed")throw new Error(id+": "+row.error)}
const step=(id,actual,evidence)=>({id,status:"passed",actual,evidence});
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});let a,b;
try{
 a=await login(browser,sourceBase,await userKey(sourceBase,source));b=await login(browser,targetBase,await userKey(targetBase,target));await settings(a.page,sourceBase);let archive;
 await check("cockpit-package-export-selects-category-and-dependency","Owner selects a workflow category in Cockpit; required connector is packaged.",a.page,async()=>{
  await a.page.getByTestId("settings-packages-export-open").click();
  for(const kind of ["connector_template","connector","skill","schedule","knowledge","file"]){const box=a.page.getByTestId("settings-packages-kind-"+kind);if(await box.isChecked())await box.click()}
  const workflow=a.page.getByTestId("settings-packages-kind-workflow");if(!await workflow.isChecked())await workflow.click();
  const cat=a.page.getByTestId("settings-packages-category-"+category);if(!await cat.isChecked())await cat.click();
  const response=a.page.waitForResponse(r=>new URL(r.url()).pathname==="/v1/packages/export");await a.page.getByTestId("settings-packages-export-run").click();const exported=await (await response).json();assert.ok(exported.file_id);
  const file=await fetch(new URL("/v1/packages/archives/"+exported.file_id,sourceBase),{headers:{authorization:"Bearer "+source.api_key}});assert.equal(file.status,200);const readback=Buffer.from(await file.arrayBuffer());await a.page.getByTestId("settings-packages-export-result").waitFor();
  assert.ok(await a.page.getByTestId("settings-packages-export-download").isVisible());
  assert.equal(exported.items_summary.workflow,1);assert.equal(exported.items_summary.connector,1);
  archive=readback;assert.ok(archive.length>100);
  const archive_sha256=createHash("sha256").update(archive).digest("hex");await snap(a.page,"source-ui.png");
  return [step("ui-export",{file_id:exported.file_id,category,archive_sha256,archive_bytes:archive.length,workflow_id:created.workflow_id,dependency_connector_id:connector.id},"source-ui.png")]
 });
 await settings(b.page,targetBase);const before=await inventory();
 const upload=async()=>{
  await b.page.getByTestId("settings-packages-import-open").click();
  const [response]=await Promise.all([
   b.page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/v1/packages/import/preview"),
   b.page.getByTestId("settings-packages-import-drop").locator('input[type="file"]').setInputFiles({name:"qa-package.zip",mimeType:"application/zip",buffer:archive}),
  ]);
  assert.equal(response.status(),200);
  await b.page.getByTestId("settings-packages-preview").first().waitFor();
  return (await response.json()).plan;
 };
 if (process.env.QA_PACKAGE_STALE_PREVIEW === "1") {
  await check("package-reject-stale-preview-after-target-change",
   "An approved preview becomes stale after a simultaneous destination change. Apply must refuse it without installing a dependency or replacing the destination draft.",
   b.page, async () => {
    const preview = await upload();
    assert.equal(preview.summary.create, 2);
    const operator = await userKey(targetBase, target);
    const targetDraft = await api(targetBase, operator, "/v1/workflows/drafts", {
     method: "POST", expected: 201, body: {
      definition: {name: "Destination owner's revised dispatch", slug: "qa-package-briefing",
       steps: [{id: "preserve", kind: "transform", expression: "1"}]},
     },
    });
    const inventoryBeforeApply = await inventory();
    assert.equal(inventoryBeforeApply.workflows.length, before.workflows.length + 1);
    assert.deepEqual(inventoryBeforeApply.connectors, before.connectors);
    assert.deepEqual(inventoryBeforeApply.installs, before.installs);
    const apply = b.page.getByTestId("settings-packages-preview-apply");
    const [refusal] = await Promise.all([
     b.page.waitForResponse(response => response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/v1/packages/import/apply"),
     apply.click(),
    ]);
    const error = await refusal.json();
    const inventoryAfterApply = await inventory();
    const draft = await api(targetBase, operator, "/v1/workflows/" + targetDraft.workflow_id + "/draft");
    assert.equal(refusal.status(), 409);
    assert.equal(error.code, "package_plan_changed");
    assert.deepEqual(inventoryAfterApply, inventoryBeforeApply);
    assert.equal(draft.definition.name, "Destination owner's revised dispatch");
    await b.page.getByTestId("settings-packages-preview-changed").waitFor();
    assert.ok(await apply.isDisabled());
    await snap(b.page, "stale-plan-refused.png");
    const [refreshed] = await Promise.all([
     b.page.waitForResponse(response => response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/v1/packages/import/preview"),
     b.page.getByTestId("settings-packages-preview-refresh").click(),
    ]);
    assert.equal(refreshed.status(), 200);
    const current = (await refreshed.json()).plan;
    assert.notEqual(current.plan_digest, preview.plan_digest);
    const conflict = current.items.find(item => item.local_id === targetDraft.workflow_id);
    assert.equal(conflict?.action, "conflict");
    assert.equal(conflict.reason, "exists_unmanaged");
    assert.deepEqual(await inventory(), inventoryBeforeApply);
    await snap(b.page, "refreshed-conflict.png");
    return [step("stale-apply-and-fresh-conflict", {
     previewSummary: preview.summary, refusalStatus: refusal.status(), refusalCode: error.code,
     inventoryBeforeApply, inventoryAfterApply, savedDraft: draft.definition.name,
     refreshedSummary: current.summary, conflict,
    }, "refreshed-conflict.png")];
   });
 } else {
 await check("cockpit-package-preview-cancel-keeps-target-unchanged","User reviews and cancels a plan; no target catalog or install record changes.",b.page,async()=>{await upload();const summary=await b.page.getByTestId("settings-packages-preview-summary").innerText();assert.match(summary,/New\s*2/i);await snap(b.page,"target-preview.png");await b.page.getByTestId("settings-packages-preview-cancel").click();await b.page.getByTestId("settings-packages-import-drop").waitFor();await b.page.keyboard.press("Escape");await b.page.getByTestId("settings-packages-import").waitFor({state:"hidden"});const reopened=await login(browser,targetBase,await userKey(targetBase,target));
  let historyBeforeRetry;
  try {
   await settings(reopened.page,targetBase);
   const history=reopened.page.getByTestId("settings-packages-installs").first();
   await history.locator('[data-testid="settings-packages-installs"][data-sk-state="empty"]').waitFor();
   historyBeforeRetry=await history.innerText();
   await snap(reopened.page,"target-reopened-after-cancel.png");
  } finally { await reopened.context.close(); }
  const afterCancel=await inventory();
  assert.deepEqual(afterCancel,before);
  return [step("preview-cancel",{summary,before,after:afterCancel,unchanged:true,historyBeforeRetry},"target-reopened-after-cancel.png")]});
 await check("cockpit-package-apply-shows-install-and-destination-readback","User applies a reviewed plan and Cockpit exposes its installation; target objects are read back independently.",b.page,async()=>{await upload();await b.page.getByTestId("settings-packages-preview-apply").click();await b.page.getByTestId("settings-packages-result").waitFor();const after=await inventory();assert.equal(after.workflows.length-before.workflows.length,1);assert.equal(after.connectors.length-before.connectors.length,1);assert.equal(after.installs.length-before.installs.length,1);const id=after.workflows.find(x=>!before.workflows.includes(x)),draft=await api(targetBase,target.api_key,"/v1/workflows/"+id+"/draft");assert.equal(draft.definition.steps[0].connector_id,after.connectors.find(x=>!before.connectors.includes(x)));const install_id=after.installs.find(x=>!before.installs.includes(x));
 const installs=await api(targetBase,target.api_key,"/v1/packages/installs");
 const installation=(installs.items??installs).find(x=>x.id===install_id);
 assert.ok(installation?.package_id);
 await settings(b.page,targetBase);
 const history=b.page.getByTestId("settings-packages-installs");
 await history.getByText(installation.package_id,{exact:true}).first().waitFor();
 await snap(b.page,"target-installed.png");
 return [step("apply-readback",{workflow_id:id,install_id,package_id:installation.package_id,visible_history:true,connector_id:draft.definition.steps[0].connector_id},"target-installed.png")]});
 await check("cockpit-package-conflict-keeps-local-draft","A subsequent Cockpit preview reports a local draft conflict and preserves the local edit.",b.page,async()=>{const now=await inventory(),id=now.workflows.find(x=>!before.workflows.includes(x)),old=await api(targetBase,target.api_key,"/v1/workflows/"+id+"/draft"),definition=structuredClone(old.definition);definition.name="QA local draft wins";await api(targetBase,target.api_key,"/v1/workflows/"+id+"/draft",{method:"PUT",body:{definition,expected_draft_version_id:old.version_id,expected_current_version_id:null,category}});await b.page.getByTestId("settings-packages-import").waitFor({state:"hidden"});const plan=await upload();const conflict=plan.items.find(x=>x.kind==="workflow"&&x.local_id===id);assert.equal(conflict?.action,"conflict");assert.equal(conflict.reason,"local_changes");const visible=await b.page.getByTestId("settings-packages-preview-summary").innerText();assert.match(visible,/Conflict\s*1/i);const saved=await api(targetBase,target.api_key,"/v1/workflows/"+id+"/draft");assert.equal(saved.definition.name,definition.name);await snap(b.page,"target-conflict.png");await b.page.getByTestId("settings-packages-preview-cancel").click();await b.page.getByTestId("settings-packages-import-drop").waitFor();assert.deepEqual(await inventory(),now);return [step("conflict-readback",{workflow_id:id,local_name:saved.definition.name,conflict_visible:true,plan_action:conflict.action,plan_reason:conflict.reason},"target-conflict.png")]});
 }
}finally{await a?.context.close();await b?.context.close();await browser.close();writeFileSync(out+"/spec-results.json",JSON.stringify(report,null,2)+"\n")}
if(!report.cases.every(x=>x.status==="passed"))process.exitCode=1;
