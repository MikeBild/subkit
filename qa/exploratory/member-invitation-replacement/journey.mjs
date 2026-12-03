import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic First Member QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, owner;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
const person={name:'Synthetic Rowan',email:'rowan@example.test'};
const sibling={name:'Synthetic Sky',email:'sky@example.test'};
const selector='/v1/identity/invites/preview';
const people='/cockpit/settings?area=people';
const fields='input,textarea';
let idp;
async function shot(page,name){
  await page.screenshot({path:output+'/'+name+'.png',mask:[page.locator(fields)]});
}
async function getPort(){
  const server=createServer();
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}
async function waitFor(read,predicate,attempts=50){
  for(let i=0;i<attempts;i++){
    const value=await read();
    if(predicate(value))return value;
    await delay(300);
  }
  throw new Error('Expected state did not appear');
}
try{
  const boot=JSON.parse(readFileSync('invitation-bootstrap.json','utf8'));
  secrets.push(boot.api_key);
  const key=await keyFor(boot.user_id,boot.api_key);
  stage='verify hosted setting after signed Engine restart';
  results.hosted=(await api('/v1/settings/auth.hosted.enabled',200,{key})).value;
  assert.equal(results.hosted,true);
  stage='configure disposable OIDC provider';
  const tenant=await api('/v1/identity/tenants/'+boot.tenant_id,200,{key});
  const port=await getPort(), issuer='http://127.0.0.1:'+port;
  const idpEvents=[];
  const idpScript=new URL('../../desktop/oidc-server-fixture/oidc-provider.mjs',import.meta.url);
  idp=spawn(process.execPath,[idpScript.pathname],{env:{PATH:env.PATH,QA_OIDC_PORT:String(port),QA_OIDC_EMAIL:person.email,
    QA_OIDC_CLIENT_ID:'qa-invite-fixture',QA_OIDC_ISSUER:issuer,QA_OIDC_ALLOWED_REDIRECT_ORIGIN:base},stdio:['ignore','pipe','ignore']});
  let eventBuffer='';
  idp.stdout.on('data',chunk=>{
    eventBuffer+=chunk;
    const lines=eventBuffer.split('\n');
    eventBuffer=lines.pop();
    for(const line of lines){
      try{const record=JSON.parse(line);if(/^\w+$/.test(record.event))idpEvents.push(record.event);}
      catch{}
    }
  });
  await waitFor(()=>fetch(issuer+'/health').then(r=>r.ok).catch(()=>false),Boolean);
  for(const [setting,value] of [
    ['server.public_base_url',base],
    ['auth.providers',[
      {protocol:'api_key',id:'api-key',label:'SubKit API key'},
      {protocol:'oidc',id:'qa-invite-oidc',label:'Fixture work account',issuer_url:issuer,
        client_id:'qa-invite-fixture',scopes:'openid profile email',tenant_slug:tenant.slug,signup_policy:'self_service',link_by_email:true},
    ]],
  ])await api('/v1/settings/'+setting,200,{key,method:'PUT',body:{value}});
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  results.chromium=browser.version();
  owner=await signIn(key,boot.user_id);
  await owner.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
  await owner.goto(base+people);
  async function copy(dialog){
    const displayed=await dialog.getByTestId('people-invite-link').inputValue();
    const url=new URL(displayed);
    assert.equal(url.origin,base);
    assert.ok(url.hash.length>20);
    secrets.push(displayed,url.hash.slice(1));
    stage+=' / copy invitation';
    await dialog.getByTestId('people-invite-link-copy').click();
    const copied=await waitFor(()=>owner.evaluate(()=>navigator.clipboard.readText()),value=>value===displayed);
    if(await dialog.isVisible())await owner.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    return copied;
  }
  async function create(target){
    await owner.getByRole('button',{name:/invite person|invite someone|new person/i}).first().click();
    const dialog=owner.getByTestId('people-create-dialog');
    await dialog.getByTestId('people-create-email').fill(target.email);
    await dialog.getByTestId('people-create-display-name').fill(target.name);
    const [response]=await Promise.all([
      owner.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/users'),
      dialog.getByRole('button',{name:'Create invitation',exact:true}).click(),
    ]);
    assert.equal(response.status(),201);
    const row=await response.json();
    return {id:row.id,role:row.role,status:row.status,link:await copy(dialog)};
  }
  async function preview(link,label){
    const context=await browser.newContext({locale:'en-US'});
    const page=await context.newPage();
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname===selector),
      page.goto(link),
    ]);
    const data=await response.json();
    const receipt={http:response.status(),code:data.code,workspace:data.workspace_name,
      providers:data.providers?.length};
    if(label)await shot(page,label);
    return {page,context,receipt};
  }
  stage='invite two named people through People';
  const primary=await create(person), other=await create(sibling);
  results.before={primary:{id:primary.id,role:primary.role,status:primary.status},
    sibling:{id:other.id,role:other.role,status:other.status}};
  const oldPreview=await preview(primary.link,null);
  results.before.oldPreview=oldPreview.receipt;
  assert.equal(oldPreview.receipt.http,200);
  await oldPreview.context.close();
  stage='send a replacement and copy the new link';
  const row=owner.getByRole('row').filter({hasText:person.email});
  await row.getByTestId(/people-row-menu-/).click();
  const [send]=await Promise.all([
    owner.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/users/'+primary.id+'/invites/send'),
    owner.getByTestId(/people-invite-send-\d+/).click(),
  ]);
  const sendData=await send.json();
  results.regeneration={http:send.status(),delivery:sendData.delivery,reason:sendData.reason};
  assert.equal(send.status(),201);
  assert.equal(sendData.delivery,'copy_link');
  assert.equal(sendData.reason,'no_mail_transport');
  const current=await copy(owner.getByTestId('people-invite-link-dialog'));
  assert.ok(current!==primary.link);
  results.regeneration.linkChanged=true;
  const retired=await preview(primary.link,'old-link-retired');
  results.retired=retired.receipt;
  assert.equal(retired.receipt.code,'invite_revoked');
  assert.equal(await retired.page.getByTestId('invite-provider-0').count(),0);
  await retired.context.close();
  const pending=await preview(other.link,null);
  assert.equal(pending.receipt.http,200);
  await pending.context.close();
  results.siblingBeforeJoin=pending.receipt;

  stage='join in a fresh colleague browser using the delivered link';
  const join=await preview(current,null);
  results.current=join.receipt;
  assert.equal(join.receipt.workspace,oldName);
  assert.ok(join.receipt.providers>0);
  await join.page.getByTestId('invite-provider-0').click();
  await join.page.getByTestId('qa-oidc-continue').click();
  await join.page.waitForURL(url=>url.origin===base&&!url.pathname.includes('/invite')&&url.pathname.startsWith('/cockpit'));
  results.idpEvents = [...idpEvents];
  results.joined=await readWorkspace(join.page);
  results.joined.route=new URL(join.page.url()).pathname;
  assert.equal(results.joined.id,boot.tenant_id);
  assert.equal(results.joined.user,primary.id);
  await shot(join.page,'joined-workspace');
  const skipSetup=join.page.getByTestId('setup-skip');
  const chat=join.page.getByRole('link',{name:'Chat',exact:true});
  await skipSetup.or(chat).first().waitFor();
  if(await skipSetup.isVisible()){
    await skipSetup.click();
    await skipSetup.waitFor({state:'hidden'});
    results.dismissedFirstRunSetup=true;
  }
  stage='new member performs ordinary chat action';
  const message='My first synthetic workspace check.';
  await join.page.goto(base+'/cockpit/chat/new');
  await join.page.getByTestId('chat-composer-input').fill(message);
  const [posted]=await Promise.all([
    join.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/conversations'),
    join.page.getByTestId('chat-composer-submit').click(),
  ]);
  results.chatPost=posted.status();
  await join.page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
  const thread=new URL(join.page.url()).pathname.split('/').at(-1);
  const memberRead=()=>join.page.evaluate(async ({id,tenant})=>{
    const r=await fetch('/v1/conversations/'+id,{headers:{'x-subkit-tenant':tenant}});
    const body=await r.json();
    return {http:r.status,owner:body.conversation?.owner_id,messages:body.messages?.map(({role,parts})=>({role,text:parts.filter(p=>p.type==='text').map(p=>p.text)}))};
  },{id:thread,tenant:boot.tenant_id});
  results.thread=thread;
  results.firstAction=await waitFor(memberRead,r=>r.messages?.some(row=>row.role==='assistant'&&row.text.length));
  assert.equal(results.firstAction.http,200);
  assert.equal(results.firstAction.owner,primary.id);
  assert.ok(results.firstAction.messages.some(row=>row.role==='user'&&row.text.includes(message)));
  await shot(join.page,'first-member-chat');

  stage='check used link and independent People status';
  const used=await preview(current,'used-link');
  results.used=used.receipt;
  assert.equal(used.receipt.code,'invite_already_redeemed');
  assert.equal(await used.page.getByTestId('invite-provider-0').count(),0);
  await used.context.close();
  await owner.reload();
  await row.waitFor();
  const siblingRow=owner.getByRole('row').filter({hasText:sibling.email});
  await siblingRow.waitFor();
  await shot(owner,'admin-joined-status');
  const users=(await api('/v1/identity/users',200,{key})).items;
  const same=users.filter(user=>user.email===person.email);
  const otherRead=users.find(user=>user.id===other.id);
  results.admin={rows:await row.count(),targetText:await row.innerText(),siblingText:await siblingRow.innerText(),
    members:same.map(({id,role,status})=>({id,role,status})),sibling:{id:otherRead.id,status:otherRead.status},idpEvents};
  assert.deepEqual(results.admin.members,[{id:primary.id,role:'member',status:'active'}]);
  assert.equal(results.admin.rows,1);
  assert.match(results.admin.targetText,/\bActive\b/);
  assert.match(results.admin.siblingText,/\bInvited\b/);
  assert.equal(otherRead.status,'invited');
  const stillPending=await preview(other.link,null);
  results.siblingAfterJoin=stillPending.receipt;
  assert.equal(stillPending.receipt.http,200);
  await stillPending.context.close();
  assert.equal(idpEvents.filter(event=>event==='pkce_token_granted').length,1);
  results.status='passed';
}catch(error){
  results.status='incomplete';
  const sanitized=secrets.filter(Boolean).reduce((message,secret)=>message.replaceAll(secret,'[redacted]'),String(error.message));
  results.diagnostic={stage,summary:sanitized.replace(/https?:\/\/\S+/g,'[url]').split('\n')[0],
    location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  if(owner)await shot(owner,'incomplete-masked').catch(()=>{});
  process.exitCode=1;
}finally{
  await browser?.close();
  if(idp&&idp.exitCode===null){idp.kill();await new Promise(resolve=>idp.once('exit',resolve));}
  writeFileSync(output+'/observations.json',JSON.stringify(results,null,2)+'\n');
}
