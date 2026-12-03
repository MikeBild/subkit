import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const env=process.env;
const { chromium }=await import(env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,QA_FIRST_OUTPUT:output}=env;
const mode=env.QA_ANONYMOUS_FEEDBACK_MODE??'triage';
assert.ok(['triage','retry'].includes(mode));
const contact='anonymous-inventory@example.test';
const filename='inventory-sign-in-fixture.png';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const proof={mode,tag:env.QA_RELEASE_TAG,engine:env.QA_FIRST_ENGINE_SHA,machine:env.QA_FIRST_MACHINE_SHA};
const browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
proof.chromium=browser.version();
let step='fixture',recipient;
async function bootstrap(){
  const response=await fetch(base+'/v1/bootstrap/complete',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({token:env.QA_FIRST_BOOTSTRAP,admin_email:'feedback-operator@example.test',
      tenant_name:'Synthetic Support Inbox',llm_provider:'mock',llm_api_key:'mock'})});
  assert.equal(response.status,200);
  const owner=await response.json();
  const key=await fetch(base+'/v1/identity/api-keys',{method:'POST',headers:{'content-type':'application/json',
    authorization:'Bearer '+owner.api_key},body:JSON.stringify({owner_kind:'user',owner_id:owner.user_id,name:'Support browser'})});
  assert.equal(key.status,201);
  return {base,key:(await key.json()).plaintext_key,user:owner.user_id,tenant:owner.tenant_id};
}
async function newPage() {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  return page;
}

async function operator({ base, key }) {
  const page = await newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(), 302, 'operator human login');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  return page;
}

async function read(page, path) {
  return page.evaluate(async (path) => {
    const response = await fetch(path);
    const type = response.headers.get('content-type');
    return { status: response.status, type, data: type?.includes('json') ? await response.json() :
      Array.from(new Uint8Array(await response.arrayBuffer())) };
  }, path);
}

async function inbox(page) {
  const list = await read(page, '/v1/intake/items?category=feedback');
  assert.equal(list.status, 200, 'authenticated Inbox read');
  return list.data.items;
}

async function receipt(page,itemId,{marker,message,contactEmail=contact,attachment=filename,image}){
  const response=await read(page,'/v1/intake/items/'+itemId);
  assert.equal(response.status,200);
  const {id,body,title,category,collected_by,state}=response.data;
  assert.equal(title,'Bug report: '+marker);
  assert.equal(category,'feedback');
  assert.deepEqual(collected_by,{kind:'anonymous',id:null});
  assert.equal(body.replaceAll('\r\n','\n').split('\n\n')[0],message);
  assert.ok(body.includes('- Email: '+contactEmail));
  let delivered;
  if(image){
    const fileLine=body.split('\n').find(line=>line.startsWith('- '+attachment+' '));
    const fileId=/, file ([0-9a-f-]+)$/.exec(fileLine??'')?.[1];
    assert.ok(fileId,'Feedback lists original attachment');
    const file=await read(page,'/v1/files/fid_'+fileId+'/content');
    assert.equal(file.status,200);
    assert.match(file.type,/^image\/png\b/);
    const bytes=Buffer.from(file.data);
    delivered={id:fileId,http:file.status,type:file.type,bytes:bytes.length,sha256:digest(bytes)};
    assert.ok(bytes.equals(image),'Support downloaded the exact PNG');
  }
  return {id,body,title,category,collected_by,state,delivered};
}
async function openItem(page,item){
  await page.goto(base+'/cockpit/intake?category=feedback');
  await page.getByText(item.title,{exact:true}).first().click();
  await page.waitForURL(url=>url.pathname.endsWith('/'+item.id));
  await page.getByText(contact,{exact:false}).first().waitFor();
  await page.getByText('Without sign-in',{exact:false}).first().waitFor();
}
try{
  const administrator=await bootstrap();
  recipient=await operator(administrator);
  const identity=await read(recipient,'/v1/cockpit/bootstrap');
  assert.equal(identity.data.tenant.id,administrator.tenant);
  assert.equal(identity.data.principal.id,administrator.user);
  proof.operator={workspace:identity.data.tenant.id,name:identity.data.tenant.display_name,user:identity.data.principal.id};
  proof.initial=(await inbox(recipient)).length;
  assert.equal(proof.initial,0);

  const fixture=await newPage();
  await fixture.setViewportSize({width:480,height:160});
  await fixture.setContent('<main style="font:22px sans-serif;padding:20px;background:#e5f3fa"><strong>Synthetic inventory sign-in</strong><p>Blank workspace chooser · QA fixture</p></main>');
  const image=await fixture.screenshot({path:join(output,filename)});
  await fixture.context().close();
  proof.original={name:filename,bytes:image.length,sha256:digest(image)};
  const marker='Synthetic inventory sign-in '+randomUUID().slice(0,8);
  const message=marker+'\nThe workspace chooser has a blank area.';
  if(mode==='triage'){
    step='anonymous reporter submits sign-in page form';
    const anonymous=await newPage();
    await anonymous.goto(base);
    await anonymous.getByTestId('auth-report-problem').click();
    const form=anonymous.getByTestId('feedback-form');
    await form.locator('textarea[name=message]').fill(message);
    await form.locator('input[name=email]').fill(contact);
    await form.locator('input[name=screenshot]').setInputFiles(join(output,filename));
    const [submitted]=await Promise.all([anonymous.waitForResponse(r=>r.request().method()==='POST'&&
      new URL(r.url()).pathname==='/v1/feedback/anonymous/form'),form.getByRole('button',{name:'Send report',exact:true}).click()]);
    const headers=await submitted.request().allHeaders();
    proof.submission={http:submitted.status(),cookie:Boolean(headers.cookie),authorization:Boolean(headers.authorization),
      confirmation:await anonymous.getByTestId('feedback-form-sent').innerText()};
    assert.deepEqual([proof.submission.http,proof.submission.cookie,proof.submission.authorization],[201,false,false]);
    await anonymous.screenshot({path:join(output,'reporter-confirmation.png')});

    step='support checks exact item and attachment';
    const items=await inbox(recipient);
    assert.equal(items.length,1);
    const item=await receipt(recipient,items[0].id,{marker,message,image});
    assert.equal(item.state,'collected');
    proof.beforeTriage=item;
    await openItem(recipient,item);
    await recipient.getByText('The workspace chooser has a blank area.',{exact:false}).first().waitFor();
    await recipient.screenshot({path:join(output,'support-collected.png')});
    step='support discards resolved fixture through Inbox and reopens it';
    await recipient.getByRole('button',{name:'More actions',exact:true}).click();
    const [patched]=await Promise.all([recipient.waitForResponse(r=>r.request().method()==='PATCH'&&
      new URL(r.url()).pathname==='/v1/intake/items/'+item.id),recipient.getByTestId('kn-inbox-menu-discard').click()]);
    proof.triageHttp=patched.status();
    assert.equal(patched.status(),200);
    const reopened=await operator(administrator);
    proof.afterTriage=await receipt(reopened,item.id,{marker,message,image});
    assert.deepEqual(proof.afterTriage,{...item,state:'discarded'});
    await reopened.goto(base+'/cockpit/intake/'+item.id);
    await reopened.getByRole('button',{name:'Restore',exact:true}).first().waitFor();
    await reopened.screenshot({path:join(output,'support-discarded.png')});
  }else{
    step='JSON anonymous client loses only the accepted response';
    const payload={kind:'bug',client_request_id:randomUUID(),message,contact_email:contact,
      attachments:[{filename,content_base64:image.toString('base64')}]};
    const request=async(body,lose=false)=>{
      const response=await fetch(base+'/v1/feedback/anonymous',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      const data=await response.json();
      const accepted={http:response.status,id:data.id,intake:data.intake_item_id,replayed:data.replayed,code:data.code};
      if(lose){
        proof.hiddenAcceptance=accepted;
        throw Error('Fixture dropped acceptance response after Engine answered');
      }
      return accepted;
    };
    await assert.rejects(request(payload,true),{message:'Fixture dropped acceptance response after Engine answered'});
    assert.equal(proof.hiddenAcceptance.http,201);
    assert.equal(proof.hiddenAcceptance.replayed,false);
    const before=await inbox(recipient);
    assert.deepEqual(before.map(item=>item.id),[proof.hiddenAcceptance.intake]);
    proof.beforeRetry=await receipt(recipient,before[0].id,{marker,message,image});
    step='retry identical ID, then send one distinct report';
    const retry=await request(payload);
    proof.retry={...retry,requestId:payload.client_request_id};
    assert.deepEqual(retry,{...proof.hiddenAcceptance,replayed:true});
    const afterRetry=await inbox(recipient);
    assert.deepEqual(afterRetry.map(item=>item.id),[proof.hiddenAcceptance.intake]);
    proof.afterRetry=await receipt(recipient,afterRetry[0].id,{marker,message,image});
    assert.deepEqual(proof.afterRetry,proof.beforeRetry);
    const distinctMarker=marker+' — distinct follow-up';
    const distinctMessage=distinctMarker+'\nThe next sign-in loaded normally.';
    const distinct=await request({kind:'bug',client_request_id:randomUUID(),message:distinctMessage,contact_email:contact});
    proof.distinct=distinct;
    assert.equal(distinct.http,201);
    assert.equal(distinct.replayed,false);
    assert.notEqual(distinct.intake,retry.intake);
    const final=await inbox(recipient);
    proof.final=final.map(({id,title})=>({id,title}));
    assert.deepEqual(new Set(final.map(item=>item.id)),new Set([distinct.intake,retry.intake]));
    proof.distinctItem=await receipt(recipient,distinct.intake,{marker:distinctMarker,message:distinctMessage});
    await openItem(recipient,proof.afterRetry);
    await recipient.screenshot({path:join(output,'original-after-retry.png')});
  }
  proof.status='passed';
}catch(error){
  proof.status='incomplete';
  proof.diagnostic={step,summary:String(error.message).replace(/https?:\/\/\S+/g,'[url]').split('\n')[0],
    location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  if(recipient)await recipient.screenshot({path:join(output,'incomplete.png'),mask:[recipient.locator('input,textarea')]}).catch(()=>{});
  process.exitCode=1;
}finally{
  await browser.close();
  writeFileSync(join(output,'observations.json'),JSON.stringify(proof,null,2)+'\n');
}
