import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync,readFileSync} from 'node:fs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';

const {QA_BASE:base, QA_HISTORY_OUTPUT:out}=process.env;
const bootstrapToken=readFileSync('bootstrap-token','utf8');
assert.equal(new URL(base).hostname,'127.0.0.1');
let admin,browser, page;
const record=(event,data)=>appendFileSync(out+'/runtime.jsonl',JSON.stringify({event,at:new Date().toISOString(),...data})+'\n');
async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||''));
  record('http',{method,path:path.replaceAll(/[a-f0-9-]{36}/g, ':id'),status:res.status,code:json?.code});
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

async function cockpit(page, key) {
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

const root='/v1/conversations';
const input='chat-composer-input';
const path=id=>'/cockpit/chat/'+id;
const threadId=page=>new URL(page.url()).pathname.match(/\/cockpit\/chat\/([a-f0-9-]{36})$/)?.[1];
const parts=msg=>msg.parts.filter(part=>part.type==='text').map(part=>part.text).join('');
const transcript=data=>data.messages.filter(m=>['user','assistant'].includes(m.role)).map(m=>({role:m.role,text:parts(m),id:m.id}));

async function poll(work, condition, label, timeout=28000) {
  const end=Date.now()+timeout;
  let value;
  do {
    value=await work();
    if(condition(value)) return value;
    await new Promise(resolve=>setTimeout(resolve,400));
  } while(Date.now()<end);
  throw new Error(label+' did not settle');
}
async function detail(key,id) {
  return (await request(root+'/'+id,{key,expected:200})).json;
}
async function list(key,query={}) {
  const params=new URLSearchParams({owner:'me',...query});
  return (await request(root+'?'+params,{key,expected:200})).json.items;
}

async function send(page,key,prompt,turn,attachment=false) {
  await page.getByTestId(input).fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/, {timeout:22000});
  const id=threadId(page);
  const saved=await poll(async()=>transcript(await detail(key,id)),
    messages=>messages.filter(m=>m.role==='user').length>=turn && messages.filter(m=>m.role==='assistant'&&m.text).length>=turn,
    'saved turn');
  // The saved turn names its attachment by file ID.
  const attached=attachment ? '\n\n[file:' + (await attachments(key,id))[0].id + ']' : '';
  assert.equal(saved.filter(m=>m.role==='user').at(-1).text,prompt+attached);
  return {id,saved};
}

async function rename(page,key,id,title) {
  await page.getByTestId('chat-menu').click();
  await page.getByTestId('chat-rename').click();
  const form=page.getByTestId('conversation-rename-dialog');
  await form.getByTestId('conversation-rename-title').fill(title);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname===root+'/'+id,{timeout:15000}),
    form.getByRole('button',{name:'Rename',exact:true}).click(),
  ]);
  record('cockpit-rename',{status:response.status(),title});
  assert.equal(response.status(),200);
  assert.equal((await detail(key,id)).conversation.title,title);
}
async function select(page,id,title) {
  // The row button also announces time and excerpt, so match its title element, not its accessible name.
  const rowTitle=page.getByTestId(/^conversation-item-\d+-title$/).and(page.getByText(title,{exact:true}));
  await page.getByTestId('conversation-list').getByRole('button').filter({has:rowTitle}).click();
  await page.waitForURL(url=>url.pathname===path(id),{timeout:12000});
}
const firstPrompt='Please acknowledge that dispatch uses the amber gate.';
const laterPrompt='Please acknowledge the later original-only note about the green gate.';
const revisedPrompt='Consider the blue gate in this alternative handoff.';
const title='Dispatch history — amber gate';
const fileName='handoff-context.txt';
const bytes=Buffer.from('Synthetic dispatch: the amber gate is the normal staging point.\n');
const hash=data=>createHash('sha256').update(data).digest('hex');
const shots=name=>page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});

async function attachments(key,id) {
  return (await request(root+'/'+id+'/attachments',{key,expected:200})).json.attachments
    .map(entry=>({id:entry.id,filename:entry.filename}));
}

try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'dispatch-admin@subkit-qa.example',tenant_name:'Synthetic dispatch history',
    llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  await allowWorkspaceEgressWithKey(base,admin);
  const member=await createUser('dispatch-member@subkit-qa.example','member');
  const loginKey=await issueKey(member.id,'Browser session');
  const readKey=await issueKey(member.id,'Independent member readback');
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??'/usr/bin/chromium'});
  page=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  await cockpit(page,loginKey);
  await page.goto(base+'/cockpit/chat');
  await page.getByTestId('chat-attach-input').setInputFiles({name:fileName,mimeType:'text/plain',buffer:bytes});
  await page.getByText(fileName,{exact:false}).waitFor();
  const first=await send(page,readKey,firstPrompt,1,true);
  const later=await send(page,readKey,laterPrompt,2);
  const original=await detail(readKey,first.id);
  const files=await attachments(readKey,first.id);
  record('initial-state',{id:first.id,title:original.conversation.title,messages:later.saved,files});
  assert.equal(files.length,1);
  assert.equal(files[0].filename,fileName);
  await rename(page,readKey,first.id,title);
  await page.getByTestId('account-menu-trigger').click();
  const [logout]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/v1/identity/logout'),
    page.getByTestId('account-sign-out').click(),
  ]);
  await page.getByTestId('auth-provider-api-key').waitFor();
  await shots('signed-out');
  record('cockpit-signout',{status:logout.status(),loginVisible:true});
  assert.ok(logout.ok());
  await cockpit(page,loginKey);
  await page.goto(base+'/cockpit/chat');
  await select(page,first.id,title);
  await page.getByText(laterPrompt,{exact:true}).first().waitFor();
  const reopened=transcript(await detail(readKey,first.id));
  const match=(await list(readKey,{q:title})).find(x=>x.id===first.id);
  const reopenedFiles=await attachments(readKey,first.id);
  const same=JSON.stringify(reopened)===JSON.stringify(later.saved) && JSON.stringify(reopenedFiles)===JSON.stringify(files);
  await shots('reopened');
  const reopenPass=same && match?.title===title;
  record('goal',{id:'chat-renamed-thread-reopen-after-explicit-signout',status:reopenPass?'passed':'failed',
    expected:'After explicit sign-out and sign-in, the member can find the renamed thread from the Chat list with both turns and its attachment intact.',
    actual:{sameTranscriptAndAttachments:same,title:match?.title}});
  const anchor=first.saved.find(m=>m.role==='assistant');
  const fork=(await request(root+'/'+first.id+'/fork-from-message/'+anchor.id,{method:'POST',expected:200,key:loginKey})).json;
  const forkId=fork.conversation.id;
  const forkBefore=transcript(await detail(readKey,forkId));
  record('fork-transcript',{messages:forkBefore});
  const forkFiles=await attachments(readKey,forkId);
  const prefixMatches=JSON.stringify(forkBefore.map(({role,text})=>({role,text})))===
    JSON.stringify(first.saved.map(({role,text})=>({role,text})));
  const sameFile=JSON.stringify(forkFiles)===JSON.stringify(files);
  const download=await fetch(base+'/v1/files/'+files[0].id+'/content',{headers:{authorization:'Bearer '+readKey}});
  const fileSha=hash(Buffer.from(await download.arrayBuffer()));
  record('fork-evidence',{forkId,anchor:anchor.id,prefixMatches,forkFiles,sameFile,downloadStatus:download.status,fileSha,expectedSha:hash(bytes)});
  await page.goto(base+path(forkId));
  await page.getByText(firstPrompt,{exact:false}).first().waitFor();
  const revised=await send(page,readKey,revisedPrompt,2);
  const finalOriginal=transcript(await detail(readKey,first.id));
  const originalSame=JSON.stringify(finalOriginal)===JSON.stringify(later.saved) &&
    JSON.stringify(await attachments(readKey,first.id))===JSON.stringify(files);
  await shots('alternative');
  const forkPass=forkId!==first.id && prefixMatches && sameFile && download.ok && fileSha===hash(bytes) &&
    revised.id===forkId && originalSame;
  record('goal',{id:'chat-branch-from-earlier-turn-preserves-original-and-file',status:forkPass?'passed':'failed',
    expected:'Fork from an earlier saved turn, keep the same attachment identity and bytes, and continue the alternative in Cockpit without changing the original.',actual:{prefixMatches,sameFile,originalSame,branchContinued:revised.id===forkId,attachmentBytesMatch:fileSha===hash(bytes)}});
  if (!reopenPass || !forkPass) process.exitCode=1;
} catch (error) {
  record('harness-error',{message:error.message.replaceAll(/[a-f0-9-]{36}/g,':id')});
  await shots('interrupted').catch(()=>{});
  throw error;
} finally {
  await browser?.close();
}
