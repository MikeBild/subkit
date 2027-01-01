import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Connector Desk';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, page;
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
async function shot(page, name) {
  await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key]')] });
}
const title = 'Cedar Dispatch';
const objectPath = id => '/cockpit/connectors/' + id;
results.goals = [];
async function goal(name, run) {
  const item = {name, state:'incomplete'};
  results.goals.push(item);
  try {
    await run(item);
    item.state='passed';
  } catch (error) {
    item.diagnostic = { summary: String(error.message).split('\n')[0],
      location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0] };
    await shot(page,name+'-incomplete').catch(()=>{});
    process.exitCode = 1;
  }
}

try {
  assert.equal((await api('/health',200)).version,subjectEngineVersion(env));
  const boot=await api('/v1/bootstrap/complete',200,{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP, admin_email:'context-operator@example.test',
    tenant_name:oldName, llm_provider:'mock', llm_api_key:'mock',
  }});
  secrets.push(boot.api_key);
  const key=await keyFor(boot.user_id,boot.api_key);
  const setup = async (slug,environment,versionCount) => {
    const row = await api('/v1/connectors',201,{key,method:'POST',body:{
      slug,name:title,environment,driver:'http',auth_type:'none',base_url:'https://dispatch.example.test/'+slug,
    }});
    for(let revision=0;revision<versionCount;revision++) {
      await api('/v1/connectors/'+row.id,200,{key,method:'PATCH',body:{
        name:title,base_url:'https://dispatch.example.test/'+slug+'/revision-'+(revision+1),
      }});
    }
    const object=await api('/v1/connectors/'+row.id,200,{key});
    const filter=new URLSearchParams({resource_type:'connector',resource_id:row.id,limit:'30'});
    const events=(await api('/v1/audit-log?'+filter,200,{key})).items
      .map(({id,action,ts,resource_id,resource_type})=>({id,action,ts,resource_id,resource_type}));
    assert.ok(events.length>=1);
    return {id:row.id, slug, environment:object.environment, updatedAt:object.updated_at, baseUrl:object.base_url, events};
  };
  stage='create and independently read two synthetic connectors';
  const a=await setup('cedar-test','dev',1);
  const b=await setup('cedar-production','prod',2);
  results.objects={a,b};
  assert.notEqual(a.events.length,b.events.length);
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  page=await signIn(key,boot.user_id);
  results.chromium=browser.version();
  results.operator=await readWorkspace(page);
  const panel=page.getByTestId('side-panel');
  const details=page.getByTestId('side-panel-details');
  const toggle=page.getByTestId('side-panel-toggle').filter({visible:true}).first();
  async function open(object) {
    await page.getByTestId('nav-connectors').click();
    const label=object.environment==='dev'?'Test':'Production';
    const card=page.getByTestId('cn-open').filter({hasText:title}).filter({hasText:label});
    await card.click({timeout:10000});
    await page.waitForURL(url=>url.pathname===objectPath(object.id));
    await page.getByTestId('detail-connectors').waitFor();
  }
  async function tab(name) {
    if (!await panel.isVisible()) await toggle.click();
    await page.getByTestId('side-panel-tab-'+name).click();
  }
  async function focusedTestId() {
    return page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
  }
  async function reachByKeyboard(testId, key = 'Tab', cap = 12) {
    for (let attempt = 0; attempt < cap; attempt++) {
      if (await focusedTestId() === testId) return attempt;
      await page.keyboard.press(key);
    }
    assert.equal(await focusedTestId(), testId, 'keyboard did not reach ' + testId);
    return cap;
  }
  async function openChatByKeyboard() {
    // Released side-panel.tsx binds Ctrl/Cmd+J and moves focus to the selected tab on entry.
    if (await panel.isVisible()) {
      await page.keyboard.press('Control+j');
      await panel.waitFor({ state: 'hidden' });
    }
    await page.keyboard.press('Control+j');
    await panel.waitFor();
    // Tabs are Chat, Details, History; this path uses no pointer focus or click.
    await reachByKeyboard('side-panel-tab-chat', 'Shift+Tab', 3);
    await page.keyboard.press('Enter');
    const input = page.getByTestId('side-panel-chat-input');
    await input.waitFor();
    const tabs = await reachByKeyboard('side-panel-chat-input', 'Tab', 8);
    return { tabs };
  }
  async function detailsOf(object, other, tag) {
    await details.getByTestId('connector-technical-slug').getByText(object.slug,{exact:true}).waitFor();
    const text=await details.innerText();
    const overview=await page.getByTestId('connector-overview').innerText();
    const id=await details.getByTestId('connector-copy-id').inputValue();
    const address=await details.getByTestId('connector-copy-address').inputValue();
    const observed={id,address,route:new URL(page.url()).pathname,text,overview,open:await panel.isVisible()};
    await shot(page,tag);
    assert.equal(id,object.id);
    assert.equal(address,object.baseUrl);
    assert.notEqual(id,other.id);
    assert.match(overview,object.environment==='dev'?/\bTest\b/:/\bProduction\b/);
    return observed;
  }
  await goal('distinguish-same-titled-connectors',async item=>{
    await open(a);
    await tab('details');
    item.a=await detailsOf(a,b,'details-test');
    await open(b);
    item.b=await detailsOf(b,a,'details-production');
  });

  const timeline=page.getByTestId('side-panel-history-timeline');
  const timestamps = root => root.locator('time[datetime]').evaluateAll(nodes=>nodes.map(node=>node.dateTime));
  async function readTimeline(object, tag) {
    await timeline.waitFor({timeout:10000});
    const expected=object.events.map(event=>event.ts).sort();
    await page.waitForFunction(({expected})=>{
      const times=[...document.querySelectorAll('[data-testid="side-panel-history-timeline"] time[datetime]')].map(node=>node.dateTime).sort();
      return JSON.stringify(times)===JSON.stringify(expected);
    },{expected},{timeout:10000});
    const observed={timestamps:await timestamps(timeline), visible:await timeline.innerText()};
    await shot(page,tag);
    return observed;
  }
  await goal('follow-per-object-history-to-audit',async item=>{
    await open(a);
    await tab('history');
    item.a=await readTimeline(a,'history-test');
    await open(b);
    item.b=await readTimeline(b,'history-production');
    const all=page.getByTestId('side-panel-history-all');
    item.href=await all.getAttribute('href');
    await all.click();
    await page.waitForURL(url=>url.pathname==='/cockpit/audit');
    const query=new URL(page.url()).searchParams;
    assert.equal(query.get('resource_type'),'connector');
    assert.equal(query.get('resource_id'),b.id);
    const rows=page.getByTestId('audit-timeline-entry-open');
    await rows.first().waitFor({timeout:10000});
    item.auditTimestamps=await timestamps(page.getByTestId('audit-timeline-event'));
    assert.deepEqual(item.auditTimestamps.sort(),b.events.map(event=>event.ts).sort());
    const first=b.events.find(event=>event.ts===item.auditTimestamps.at(-1));
    await rows.filter({has:page.locator('time[datetime="'+first.ts+'"]')}).click();
    await page.waitForURL(url=>url.searchParams.get('entry')===first.id);
    item.fullAuditEntry=first;
    await shot(page,'full-audit');
    // Full audit uses browser navigation; return to the object, then confirm the selected tab is retained.
    await page.goBack();
    if(new URL(page.url()).pathname==='/cockpit/audit') await page.goBack();
    await page.waitForURL(url=>url.pathname===objectPath(b.id));
    item.returned=await readTimeline(b,'history-return');
  });

  await goal('ask-about-current-object-in-side-chat',async item=>{
    async function ask(object, tag) {
      await open(object);
      const keyboard = await openChatByKeyboard();
      const input=page.getByTestId('side-panel-chat-input');
      const firstLine='Which connector is open? '+tag;
      const prompt=firstLine+'\nPlease keep this exact connector context.';
      let submissions=0;
      const countConversationPost=request => {
        if (request.method()==='POST'&&new URL(request.url()).pathname==='/v1/conversations') submissions++;
      };
      page.on('request',countConversationPost);
      try {
        await page.keyboard.type(firstLine);
        await page.keyboard.press('Shift+Enter');
        await new Promise(resolve=>setTimeout(resolve,180));
        const afterLineBreak=await input.inputValue();
        assert.equal(afterLineBreak,firstLine+'\n');
        assert.equal(submissions,0,'Shift+Enter must preserve a draft rather than send it');
        const prematureSubmissions=submissions;
        await page.keyboard.type('Please keep this exact connector context.');
        const draftBeforeSubmit=await input.inputValue();
        assert.equal(draftBeforeSubmit,prompt);
        const [request]=await Promise.all([
          page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname==='/v1/conversations'),
          page.keyboard.press('Enter'),
        ]);
        const sent=request.postDataJSON();
        const transcript=page.getByTestId('side-panel-chat-transcript');
        await transcript.getByText(prompt,{exact:true}).waitFor();
        await page.getByTestId('side-panel-chat-thinking').waitFor({state:'hidden'});
        const response=await request.response();
        const listing=await api('/v1/conversations?target_connector_id='+object.id,200,{key});
        const saved=[];
        for (const row of listing.items) {
          const thread=await api('/v1/conversations/'+row.id,200,{key});
          if (thread.messages.some(message=>message.parts.some(part=>part.type==='text'&&part.text.includes(prompt)))) {
            saved.push({id:row.id,referenceFilter:object.id,
              messages:thread.messages.map(message=>({role:message.role,parts:message.parts.filter(part=>part.type==='text')}))});
          }
        }
        const continueHref=await page.getByTestId('side-panel-chat-continue').getAttribute('href');
        assert.ok(continueHref,'side chat supplies a conversation continuation link');
        const reverseTabs=await reachByKeyboard('side-panel-chat-continue','Shift+Tab',8);
        await Promise.all([
          page.waitForURL(url=>url.pathname===new URL(continueHref,base).pathname),
          page.keyboard.press('Enter'),
        ]);
        const continuationPath=new URL(page.url()).pathname;
        item[tag]={target:sent.connector_id,references:sent.references,http:response?.status(),saved,
          keyboard:{...keyboard,premature_submissions:prematureSubmissions,submissions_after_enter:submissions,
            multiline_draft:draftBeforeSubmit,reverse_tabs_to_continue:reverseTabs,continuation_path:continuationPath}};
        await shot(page,'side-chat-'+tag);
        assert.equal(sent.connector_id,object.id);
        const expectedReference={type:'connector',id:object.id,label:title};
        assert.deepEqual(sent.references,[expectedReference]);
        assert.equal(saved.length,1);
        const userPart=saved[0].messages.find(message=>message.role==='user').parts.find(part=>part.text===prompt);
        assert.deepEqual(userPart.references,[expectedReference]);
        assert.equal(continuationPath,new URL(continueHref,base).pathname);
        return saved[0].id;
      } finally {
        page.off('request',countConversationPost);
      }
    }
    const threadA=await ask(a,'test');
    const threadB=await ask(b,'production');
    assert.notEqual(threadA,threadB);
  });
  results.status=process.exitCode?'incomplete':'passed';
} catch (error) {
  results.status='incomplete';
  const safe=secrets.filter(Boolean).reduce((message,secret)=>message.replaceAll(secret,'[redacted]'),String(error.message));
  results.diagnostic={stage, summary:safe.split('\n')[0],location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  if(page) await shot(page,'setup-incomplete').catch(()=>{});
  process.exitCode=1;
} finally {
  await browser?.close();
  writeFileSync(output+'/observations.json',JSON.stringify(results,null,2)+'\n');
}