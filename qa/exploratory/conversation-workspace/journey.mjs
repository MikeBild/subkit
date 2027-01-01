import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const {QA_BASE:base,QA_RUNTIME:runtime,SUBKIT_BOOTSTRAP_KEY:bootstrapToken}=process.env;
const evidence=runtime+'/evidence';
const run=randomUUID().slice(0,8);
const personalSearch=process.env.QA_CONVERSATION_SEARCH_ONLY==='1';
const personalSearchId='chat-member-find-own-thread-among-identical-peer-titles';
const report={release:process.env.QA_RELEASE_TAG??PIN.tag,provider:'bundled offline mock',goals:[]};
let admin,browser;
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

const root='/v1/conversations';
const input='chat-composer-input';
const path=id=>'/cockpit/chat/'+id;
const threadId=page=>new URL(page.url()).pathname.match(/\/cockpit\/chat\/([a-f0-9-]{36})$/)?.[1];
const parts=msg=>msg.parts.filter(part=>part.type==='text').map(part=>part.text).join('');
const transcript=data=>data.messages.filter(m=>['user','assistant'].includes(m.role)).map(m=>({role:m.role,text:parts(m),id:m.id}));
const names=page=>page.locator('[data-testid^="conversation-item-"][data-testid$="-title"]').allTextContents();

async function goal(id, expected, work) {
  const item={id,expected,evidence:[]};
  report.goals.push(item);
  try {
    await work(result=>item.evidence.push(result));
    item.status='passed';
  } catch(error) {
    item.status='failed';
    item.error=String(error.message).split('\n').slice(0,9).join('\n');
    process.exitCode=1;
    await activePage?.screenshot({path:evidence+'/'+id+'-failed.png'}).catch(()=>{});
  }
}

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

async function send(page,key,prompt,turn) {
  await page.getByTestId(input).fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/, {timeout:22000});
  const id=threadId(page);
  const saved=await poll(async()=>transcript(await detail(key,id)),
    messages=>messages.filter(m=>m.role==='user').length>=turn && messages.filter(m=>m.role==='assistant'&&m.text).length>=turn,
    'saved turn');
  assert.equal(saved.filter(m=>m.role==='user').at(-1).text,prompt);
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
  assert.equal(response.status(),200);
  assert.equal((await detail(key,id)).conversation.title,title);
}
async function select(page,id,title) {
  // The row button also announces time and excerpt, so match its title element, not its accessible name.
  const rowTitle=page.getByTestId(/^conversation-item-\d+-title$/).and(page.getByText(title,{exact:true}));
  await page.getByTestId('conversation-list').getByRole('button').filter({has:rowTitle}).click();
  await page.waitForURL(url=>url.pathname===path(id),{timeout:12000});
}
async function visibility(page,id,action) {
  return page.evaluate(async ({id,action})=>{
    const prep=await fetch('/v1/cockpit/bootstrap');
    const csrf=(await prep.json()).csrf_token;
    const response=await fetch('/v1/conversations/'+id+'/'+action,{
      method:'POST',headers:{'x-subkit-csrf':csrf},
    });
    const object=await response.json().catch(()=>null);
    return {status:response.status,hidden:object?.hidden??null,code:object?.code??null};
  },{id,action});
}

let activePage;
try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'chat-admin@subkit-qa.example',tenant_name:'Synthetic conversation QA',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const aliceUser=await createUser('chat-alice@subkit-qa.example','member');
  const bobUser=await createUser('chat-bob@subkit-qa.example','member');
  const aliceKey=await issueKey(aliceUser.id,'Conversation member Alice');
  const bobKey=await issueKey(bobUser.id,'Conversation member Bob');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  let alice=await cockpit(browser,aliceKey);
  let bob=await cockpit(browser,bobKey);
  const titles={a:'Dock handoff '+run,b:'Inventory count '+run,c:'Delivery notes '+run};
  const prompts={a:'Please acknowledge draft marker ALPHA-'+run,b:'Please acknowledge separate marker BETA-'+run,
    c:'Please acknowledge delivery marker GAMMA-'+run,a2:'Please acknowledge follow-up marker ALPHANEXT-'+run,
    c2:'Please acknowledge follow-up marker GAMMANEXT-'+run};
  let a,b,c;
  await goal('create-and-persist-two-members','Two members can create independent threads in Cockpit; each own API readback preserves the entered text and offline assistant reply in order.',async note=>{
    activePage=alice;
    await alice.goto(base+'/cockpit/chat');
    a=await send(alice,aliceKey,prompts.a,1);
    await rename(alice,aliceKey,a.id,titles.a);
    await alice.getByTestId('conversation-new').click();
    b=await send(alice,aliceKey,prompts.b,1);
    await rename(alice,aliceKey,b.id,titles.b);
    activePage=bob;
    await bob.goto(base+'/cockpit/chat');
    c=await send(bob,bobKey,prompts.c,1);
    await rename(bob,bobKey,c.id,titles.c);
    for(const [thread,prompt] of [[a,prompts.a],[b,prompts.b],[c,prompts.c]]) {
      assert.deepEqual(thread.saved.map(x=>x.role),['user','assistant']);
      assert.ok(thread.saved[1].text.includes(prompt));
    }
    note({aliceOwnThreads:[a,b],bobOwnThreads:[c],provider:'bundled offline mock'});
    activePage=alice;
    await alice.screenshot({path:evidence+'/alice-separate-threads.png'});
  });

  if(personalSearch && a && b && c) {
    await goal(personalSearchId,'Each member’s fresh personal search returns exactly their own matching thread when a peer has the identical title.',async note=>{
      const title='Shared dispatch label '+run;
      await rename(alice,aliceKey,b.id,title);
      await rename(bob,bobKey,c.id,title);
      const aliceRead=await issueKey(aliceUser.id,'Fresh personal search Alice');
      const bobRead=await issueKey(bobUser.id,'Fresh personal search Bob');
      const query={q:'dispatch label '+run};
      const first=await list(aliceRead,query);
      const second=await list(bobRead,query);
      note({searched:query.q,fixtureIds:{alice:b.id,bob:c.id},searchIds:{alice:first.map(r=>r.id),bob:second.map(r=>r.id)}});
      assert.deepEqual(first.map(r=>r.id),[b.id]);
      assert.deepEqual(second.map(r=>r.id),[c.id]);
      await alice.context().close();
      await bob.context().close();
      for(const [alias,key,thread,own,prompt] of [
        ['alice',aliceRead,b,c,prompts.b], ['bob',bobRead,c,b,prompts.c],
      ]) {
        activePage=await cockpit(browser,key);
        await activePage.goto(base+path(thread.id));
        await activePage.getByText(prompt,{exact:true}).first().waitFor();
        const reopened=transcript(await detail(key,thread.id));
        assert.deepEqual(reopened,thread.saved);
        assert.ok(!reopened.some(message=>own.saved.some(peer=>peer.id===message.id)));
        note({alias,reopenedId:threadId(activePage),ownMessageIds:reopened.map(message=>message.id)});
        await activePage.screenshot({path:evidence+'/'+alias+'-personal-search-reopen.png'});
      }
    });
  }

  if(!personalSearch&&a&&b&&c) {
    await goal('switch-resume-reopen-and-recency','Selecting an older thread resumes the exact conversation without moving messages across threads. Its new turn moves it to the top of the default recent list and a fresh login renders the same order.',async note=>{
      activePage=alice;
      const initialOrder=await poll(()=>names(alice),titlesNow=>titlesNow[0]===titles.b,'initial Cockpit order',10000);
      assert.deepEqual(initialOrder.slice(0,2),[titles.b,titles.a]);
      await select(alice,a.id,titles.a);
      const follow=await send(alice,aliceKey,prompts.a2,2);
      assert.equal(follow.id,a.id);
      const order=await poll(()=>names(alice),ids=>ids[0]===titles.a,'Cockpit recent order',12000).catch(()=>names(alice));
      const orderBeforeSwitch=await list(aliceKey,{sort:'updated_at',order:'desc'});
      note({initialUiOrder:initialOrder,liveUiOrder:order,apiOrderBeforeSwitch:orderBeforeSwitch.map(x=>x.id),resumedId:follow.id});
      await alice.screenshot({path:evidence+'/alice-recent-order.png'});
      await select(alice,b.id,titles.b);
      const unchanged=transcript(await detail(aliceKey,b.id));
      assert.deepEqual(unchanged,b.saved);
      await alice.context().close();
      alice=await cockpit(browser,aliceKey);
      activePage=alice;
      await alice.goto(base+path(a.id));
      await alice.getByText(prompts.a2,{exact:true}).waitFor({timeout:15000});
      const rendered=await alice.locator('[data-testid^="chat-message-"][data-testid$="-content"]').allTextContents();
      const savedAgain=transcript(await detail(aliceKey,a.id));
      const reopenedUiOrder=await names(alice);
      const sorted=await list(aliceKey,{sort:'updated_at',order:'desc'});
      note({initialUiOrder:initialOrder,recentUiOrder:order,savedThread:a.id,afterFreshLogin:threadId(alice),
        persisted:savedAgain,otherThreadUnchanged:true,rendered,reopenedUiOrder,apiOrder:sorted.map(x=>x.id)});
      assert.equal(threadId(alice),a.id);
      assert.deepEqual(savedAgain,follow.saved);
      assert.deepEqual(savedAgain.map(m=>m.role),['user','assistant','user','assistant']);
      assert.equal(sorted[0].id,a.id);
      assert.ok(rendered.findIndex(x=>x.includes(prompts.a))<rendered.findIndex(x=>x.includes(prompts.a2)));
      assert.ok(!rendered.some(x=>x.includes('BETA-'+run)));
      assert.equal(order[0],titles.a,'Live Cockpit order should match the saved recency after the resumed turn');
      await alice.screenshot({path:evidence+'/alice-reopened-transcript.png'});
    });

    await goal('rename-search-and-reopen','Renaming in Cockpit persists on the same conversation. The documented API title search returns it and explicit title sorting stays independent of recency.',async note=>{
      activePage=bob;
      const title='Reopened manifest '+run;
      await rename(bob,bobKey,c.id,title);
      const found=await list(bobKey,{q:title});
      const oldTitleMatches=await list(bobKey,{q:titles.c});
      note({renamedTitle:title,ownSearch:found.map(x=>({id:x.id,title:x.title})),
        oldTitleStillMatches:oldTitleMatches.some(x=>x.id===c.id)});
      assert.ok(found.some(x=>x.id===c.id && x.title===title));
      assert.ok(!oldTitleMatches.some(x=>x.id===c.id));
      const ascending=await list(aliceKey,{sort:'title',order:'asc'});
      assert.deepEqual(ascending.map(x=>x.title),[titles.a,titles.b]);
      await bob.context().close();
      bob=await cockpit(browser,bobKey);
      activePage=bob;
      await bob.goto(base+path(c.id));
      await bob.getByTestId('chat-title').filter({hasText:title}).waitFor({timeout:15000});
      const continued=await send(bob,bobKey,prompts.c2,2);
      assert.equal(continued.id,c.id);
      assert.deepEqual(continued.saved.slice(0,2),c.saved);
      note({reopenedThread:continued.id,persisted:continued.saved,explicitTitleSort:ascending.map(x=>x.title)});
      await bob.screenshot({path:evidence+'/bob-renamed-and-resumed.png'});
    });

    await goal('hide-and-unhide-without-deletion','The documented per-user hide/unhide API moves an own conversation between visible and hidden history without deleting saved turns. Cockpit can open the hidden transcript.',async note=>{
      activePage=alice;
      await alice.goto(base+path(b.id));
      const hidden=await visibility(alice,b.id,'hide');
      note({hide:hidden});
      assert.equal(hidden.status,200);
      const visibleList=await list(aliceKey);
      const hiddenList=await list(aliceKey,{hidden:'only'});
      assert.ok(!visibleList.some(x=>x.id===b.id));
      assert.ok(hiddenList.some(x=>x.id===b.id));
      await alice.reload();
      await alice.getByTestId('conversation-toggle-hidden').click();
      await select(alice,b.id,titles.b);
      await alice.getByText(prompts.b,{exact:true}).waitFor({timeout:10000});
      await alice.screenshot({path:evidence+'/alice-hidden-thread.png'});
      const restored=await visibility(alice,b.id,'unhide');
      assert.equal(restored.status,200);
      const final=await list(aliceKey);
      const history=transcript(await detail(aliceKey,b.id));
      note({visibleWhileHidden:false,hiddenListContainsSameId:true,reopenedHiddenThread:threadId(alice),
        unhide:restored,visibleAfterUnhide:final.some(x=>x.id===b.id),savedHistory:history});
      assert.ok(final.some(x=>x.id===b.id));
      assert.deepEqual(history,b.saved);
    });
  }
} catch(error) {
  report.infrastructureError=String(error.message).split('\n')[0];
  process.exitCode=1;
} finally {
  await browser?.close();
  if(personalSearch) {
    const observed=report.goals.find(item=>item.id===personalSearchId);
    const result=observed??{id:personalSearchId, diagnostic:report.infrastructureError??'Synthetic chat setup did not complete'};
    result.status=observed?.status==='passed'?'passed':'inconclusive';
    if(result.status!=='passed') process.exitCode=1;
    writeFileSync(evidence+'/result.json',JSON.stringify(result,null,2)+'\n');
  }
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
