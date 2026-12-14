import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
const evidence = runtime + '/evidence';
const runId = randomUUID().slice(0,8);
const releaseTag = process.env.QA_RELEASE_TAG;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const result = {release:releaseTag, cases:[]};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
let admin, browser;

async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||''));
  return {status:res.status, json};
}

async function createUser(email, role) {
  const user = (await request('/v1/identity/users', {method:'POST',expected:201,body:{email,display_name:role,role,invite:{}}})).json;
  await request('/v1/identity/invites/redeem',{method:'POST',expected:200,key:null,body:{token:user.invite.plaintext_token}});
  return user;
}

async function issueKey(user,name,scopes) {
  return (await request('/v1/identity/api-keys',{method:'POST',expected:201,body:{
    owner_kind:'user',owner_id:user,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+45*60000).toISOString(),
  }})).json.plaintext_key;
}

async function cockpit(browser, key) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}

const intake = '/v1/intake/items';
const knowledge = '/v1/knowledge-sources';
const proposals = '/v1/intake/proposals';

async function upload(key, filename, type, content, fields = {}) {
  return request(intake+'/file',{key,method:'POST',body:{
    client_request_id:randomUUID(),captured_at:new Date().toISOString(),
    filename,content_type:type,content_base64:Buffer.from(content).toString('base64'),...fields,
  }});
}

async function inventory(key, path, member) {
  const read = await request(path,{expected:200,key});
  return read.json[member].map(item=>item.id).sort();
}

async function find(key, query) {
  return (await request(knowledge+'/search?q='+encodeURIComponent(query),{expected:200,key})).json.hits;
}

async function readAttachment(key, itemId) {
  const item=(await request(intake+'/'+itemId,{expected:200,key})).json;
  async function download(id) {
    const response=await fetch(base+'/v1/files/'+encodeURIComponent(id)+'/content',{
      headers:{authorization:'Bearer '+key},signal:AbortSignal.timeout(15000),
    });
    if (response.status===200) return {status:200,hash:sha256(Buffer.from(await response.arrayBuffer()))};
    return {status:response.status,code:(await response.json().catch(()=>null))?.code??null};
  }
  const providedId=item.attachment.file_id;
  const direct=await download(providedId);
  const listed=(await request('/v1/files',{expected:200,key})).json.items.find(f=>f.filename===item.attachment.filename);
  assert.ok(listed,'Attachment appears in the normal Files inventory');
  const listedResult=await download(listed.id);
  const filesEvidence={providedId,direct,listedId:listed.id,listedResult};
  return {title:item.title,note:item.note,category:item.category,state:item.state,version:item.version,
    attachment:item.attachment,body:item.body,original:item.original_snapshot.body,downloadSha256:listedResult.hash,filesEvidence};
}

async function propose(key,item,title,body) {
  return (await request(proposals,{key,method:'POST',expected:201,body:{
    item_ids:[item],title,body,target:{name:title},
  }})).json;
}

async function confirmInCockpit(page,item,proposal) {
  await page.goto(base+'/cockpit/intake/'+item+'?tab=review&proposal='+proposal);
  const confirm=page.getByTestId('intake-proposal-'+proposal+'-confirm');
  await confirm.waitFor({timeout:12000});
  await page.screenshot({path:evidence+'/markdown-review.png'});
  await confirm.click();
  const path=proposals+'/'+proposal+'/confirm';
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path,{timeout:15000}),
    page.getByTestId('intake-proposal-'+proposal+'-confirm-dialog-confirm').click({timeout:10000}),
  ]);
  assert.equal(response.status(),200);
}

async function runCase(id, work) {
  const entry={id,steps:[]};
  result.cases.push(entry);
  try {
    await work((name,facts)=>entry.steps.push({name,...facts}));
    entry.status='passed';
  } catch (error) {
    entry.status='failed';
    entry.error=String(error.message).split('\n').slice(0,8).join('\n');
    process.exitCode=1;
  }
}

try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'curator@subkit-qa.example',tenant_name:'Synthetic attachment QA',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  await allowWorkspaceEgressWithKey(base,admin);
  const member=await createUser('submitter@subkit-qa.example','member');
  const editor=await createUser('reader@subkit-qa.example','member');
  const submitter=await issueKey(member.id,'Attachment submitter');
  const reader=await issueKey(editor.id,'Independent attachment reader');
  const curator=await issueKey(boot.user_id,'Attachment curator');
  let admitted;
  await runCase('markdown-attachment-to-searchable-source',async record=>{
    const filename='handoff-'+runId+'.md';
    const sourceTitle='Runbook passation '+runId;
    const content='# Café — contrôle '+runId+'\n\nPremière ligne : vérifier São Paulo.\nDeuxième ligne : relever la température.\n\n- Étape finale : clôturer.\n';
    const hash=sha256(content);
    const before=await find(reader,'passation '+runId);
    record('independent search before',{hits:before.length});
    assert.equal(before.length,0);
    const response=await upload(submitter,filename,'text/markdown',content,{note:'Synthetic shift handoff'});
    record('member uploads Markdown through released Inbox API',{http:response.status,id:response.json?.id});
    assert.equal(response.status,201);
    const item=await readAttachment(reader,response.json.id);
    record('separate member reads item and original download',{...item,expectedSha256:hash});
    assert.equal(item.title,filename);
    assert.equal(item.note,'Synthetic shift handoff');
    assert.equal(item.body,content);
    assert.equal(item.original,content);
    assert.equal(item.attachment.filename,filename);
    assert.equal(item.attachment.content_type,'text/markdown');
    assert.equal(item.attachment.size_bytes,Buffer.byteLength(content));
    assert.equal(item.downloadSha256,hash);
    const proposal=await propose(submitter,response.json.id,sourceTitle,item.body);
    const draftHits=await find(reader,'passation '+runId);
    record('attachment proposal before review',{proposal_status:proposal.status,searchHits:draftHits.length});
    assert.equal(proposal.status,'draft');
    assert.equal(draftHits.length,0);
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
    const page=await cockpit(browser,curator);
    await confirmInCockpit(page,response.json.id,proposal.id);
    const finalized=(await request(proposals+'/'+proposal.id,{expected:200,key:reader})).json;
    const path=knowledge+'/'+finalized.confirmed_target_id;
    const meta=(await request(path,{expected:200,key:reader})).json;
    const docs=(await request(path+'/content',{expected:200,key:reader})).json.documents;
    const after=await find(reader,'passation '+runId);
    const savedText=docs.map(d=>d.content).join('\n');
    record('independent source metadata, text and search after Cockpit confirmation',{
      proposalStatus:finalized.status,sourceId:finalized.confirmed_target_id,title:meta.name,
      documentCount:docs.length,containsExactMultilineText:savedText.includes(content.trimEnd()),
      searchMatchingSource:after.some(hit=>(hit.knowledge_source_id||hit.id)===finalized.confirmed_target_id),storedText:savedText,
    });
    assert.equal(meta.name,sourceTitle);
    assert.ok(savedText.includes(content.trimEnd()));
    assert.ok(after.some(hit=>(hit.knowledge_source_id||hit.id)===finalized.confirmed_target_id));
    admitted={path,title:sourceTitle,text:savedText};
  });

  await runCase('recover-unsupported-attachment-without-changing-drafts',async record=>{
    const recoveryMarker='saffron'+randomUUID().replaceAll('-','');
    const draftFile=await upload(submitter,'draft-'+runId+'.txt','text/plain','Prepare the separate handoff draft '+runId+'.\n');
    assert.equal(draftFile.status,201);
    const draft=await propose(submitter,draftFile.json.id,'Draft continuity '+runId,draftFile.json.body);
    const draftPath=proposals+'/'+draft.id;
    const snapshot=async ()=>{
      const proposal=(await request(draftPath,{expected:200,key:reader})).json;
      return {
        inbox:await inventory(reader,intake,'items'),
        files:await inventory(reader,'/v1/files','items'),
        draft:{status:proposal.status,revision:proposal.current_revision,digest:proposal.revision.digest},
        knowledgeSources:await inventory(reader,knowledge,'items'),
        recoverySearch:(await find(reader,recoveryMarker)).map(hit=>({
          id:hit.knowledge_source_id||hit.id,mentionsMarker:JSON.stringify(hit).includes(recoveryMarker),
        })),
        admittedSearch:admitted?(await find(reader,'passation '+runId)).length:null,
        admittedText:admitted?(await request(admitted.path+'/content',{expected:200,key:reader})).json.documents.map(doc=>doc.content).join('\n'):null,
      };
    };
    const before=await snapshot();
    const name='recovery-'+runId;
    const bad=await upload(submitter,name+'.rtf','application/rtf','{\\rtf1 A separate shift note '+recoveryMarker+'.}');
    const after=await snapshot();
    record('member attempts unsupported RTF; separate member reads state',{status:bad.status,code:bad.json?.code,before,after});
    assert.equal(bad.status,422);
    assert.equal(bad.json.code,'unsupported_file_type');
    assert.deepEqual(after,before);
    const converted='Relève '+recoveryMarker+'\nCafé à 06 h.\n';
    const good=await upload(submitter,name+'.txt','text/plain',converted);
    assert.equal(good.status,201);
    const newFile=await readAttachment(reader,good.json.id);
    const recovered=await snapshot();
    record('member recovers by submitting a supported plain-text export',{
      status:good.status,newFile,inboxDelta:recovered.inbox.length-after.inbox.length,
      filesDelta:recovered.files.length-after.files.length,untouchedDraft:recovered.draft,
      stillOutsideKnowledge:!recovered.recoverySearch.some(hit=>hit.mentionsMarker),searchBaseline:after.recoverySearch,searchAfterRecovery:recovered.recoverySearch,sourceInventoryBefore:before.knowledgeSources,sourceInventoryAfter:recovered.knowledgeSources,priorSourceUnchanged:recovered.admittedText===before.admittedText,
    });
    assert.equal(newFile.body,converted);
    assert.equal(newFile.downloadSha256,sha256(converted));
    assert.equal(recovered.inbox.length,after.inbox.length+1);
    assert.equal(recovered.files.length,after.files.length+1);
    assert.deepEqual(recovered.draft,before.draft);
    assert.deepEqual(recovered.knowledgeSources,before.knowledgeSources);
    assert.deepEqual(recovered.recoverySearch,before.recoverySearch);
    assert.ok(!recovered.recoverySearch.some(hit=>hit.mentionsMarker));
    assert.equal(recovered.admittedText,before.admittedText);
    assert.equal(recovered.admittedSearch,before.admittedSearch);
  });
} catch (error) {
  result.infrastructureError=String(error.message).split('\n')[0];
  process.exitCode=1;
} finally {
  await browser?.close();
  writeFileSync(evidence+'/journey.json',JSON.stringify(result,null,2)+'\n');
}
