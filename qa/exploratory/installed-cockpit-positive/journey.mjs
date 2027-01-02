import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import { createServer, request as forwardRequest } from 'node:http';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const engine = new URL(env.QA_BASE);
let disconnected = false;
const gateway = createServer((incoming, outgoing) => {
  if (disconnected) {
    outgoing.writeHead(502).end('Fixture service temporarily unreachable');
    return;
  }
  const upstream = forwardRequest({ hostname:engine.hostname, port:engine.port, path:incoming.url,
    method:incoming.method, headers:incoming.headers }, response => {
    outgoing.writeHead(response.statusCode,response.headers);
    response.pipe(outgoing);
  });
  upstream.on('error', () => outgoing.writeHead(502).end());
  outgoing.on('close', () => upstream.destroy());
  incoming.pipe(upstream);
});
await new Promise(resolve => gateway.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:' + gateway.address().port;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Installed Cockpit';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP];
let browser, root, app;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(engine.origin + path, { method, signal: AbortSignal.timeout(20000),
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
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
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
  await page.screenshot({path:output+'/'+name+'.png',mask:[page.locator('input[name=api_key]')]});
}
async function check(name, run) {
  try { await run(); results.goals[name] = 'passed'; }
  catch (e) {
    let error = String(e.message).slice(0, 2000);
    for (const value of secrets) if (value) error = error.replaceAll(value,'[redacted]');
    results.goals[name] = { status:'needs_triage', error };
    if (app) await shot(app, name + '-triage').catch(() => {});
    process.exitCode = 1;
  }
}
try {
  assert.equal((await api('/health',200)).version,subjectEngineVersion(env));
  const boot = await api('/v1/bootstrap/complete',200,{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP,admin_email:'admin@example.test',tenant_name:oldName,
    llm_provider:'mock',llm_api_key:'mock',
  }});
  secrets.push(boot.api_key);
  const member = await api('/v1/identity/users',201,{key:boot.api_key,method:'POST',body:{
    email:'intake-member@example.test',display_name:'Intake Member',role:'member',invite:{},
  }});
  secrets.push(member.invite.plaintext_token);
  await api('/v1/identity/invites/redeem',200,{method:'POST',body:{token:member.invite.plaintext_token}});
  const key = await keyFor(member.id,boot.api_key);
  // Reading file content with an API key needs the workspace rule for it (#1442).
  await allowWorkspaceEgressWithKey(base,boot.api_key);
  const {chromium} = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  results.chromium = browser.version();
  root = await signIn(key,member.id);
  const context = root.context();
  const install = () => root.evaluate(async () => {
    const {csrf_token} = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch('/v1/cockpit/installations',{method:'POST',headers:{
      'content-type':'application/json','x-subkit-csrf':csrf_token,
    },body:'{}'});
    return {http:response.status,result:await response.json()};
  });
  const initial = await install();
  assert.equal(initial.http,200);
  const scope = initial.result.start_url;
  const manifest = await root.evaluate(async path => {
    const response = await fetch(path,{cache:'no-store'});
    return {http:response.status,data:await response.json()};
  },initial.result.manifest_url);
  assert.equal(manifest.http,200);
  assert.equal(manifest.data.scope,scope);
  const scopedSession = page => page.evaluate(async path => {
    const response = await fetch(path+'api/v1/cockpit/bootstrap',{cache:'no-store'});
    const {tenant,principal} = await response.json();
    return {http:response.status,tenant:tenant?.id,user:principal?.id,path:location.pathname};
  },scope);
  async function open(path=scope) {
    const instance = await context.newPage();
    await instance.goto(base+path);
    await instance.getByTestId('nav-chat').waitFor();
    const session = await scopedSession(instance);
    assert.equal(session.http,200);
    assert.equal(session.tenant,boot.tenant_id);
    assert.equal(session.user,member.id);
    return instance;
  }
  results.install = {scope,id:initial.result.id,manifest:manifest.data,root:await readWorkspace(root)};
  app = await open();
  await app.evaluate(() => navigator.serviceWorker.ready);
  await app.waitForFunction(() => !!navigator.serviceWorker.controller);
  const appCdp = await context.newCDPSession(app);
  const parsed = await appCdp.send('Page.getAppManifest');
  assert.deepEqual(parsed.errors,[]);
  results.install.chromiumManifest = {url:parsed.url,errors:parsed.errors};
  results.install.worker = await app.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration(location.href);
    return {scope:new URL(registration.scope).pathname,controller:new URL(navigator.serviceWorker.controller.scriptURL).pathname,
      standalone:matchMedia('(display-mode: standalone)').matches,share:typeof navigator.share};
  });
  assert.equal(results.install.worker.scope,scope);
  const cdp = await browser.newBrowserCDPSession();
  try {
    await cdp.send('PWA.install',{manifestId:new URL(manifest.data.id,base).href,installUrlOrBundleUrl:base+scope});
    results.install.browserInstall = {status:'installed'};
  } catch (e) {
    results.install.browserInstall = {status:'unavailable',reason:String(e.message).split('\n')[0]};
  }
  results.goals = {};
  await check('member-reopen-and-shortcuts',async () => {
    await app.close();
    const repeat = await install();
    assert.equal(repeat.result.id,initial.result.id);
    assert.equal(repeat.result.created,false);
    app = await open();
    results.install.reopened = await scopedSession(app);
    results.shortcuts = [];
    const destinations = {chat:'nav-chat',tasks:'nav-tasks',intake:'nav-intake'};
    for (const shortcut of manifest.data.shortcuts) {
      const target = new URL(shortcut.url,base);
      assert.ok(target.pathname.startsWith(scope));
      const suffix = target.pathname.slice(scope.length).split('/')[0];
      await app.goto(target.href);
      const nav = app.getByTestId(destinations[suffix]).first();
      await nav.waitFor();
      const session = await scopedSession(app);
      assert.equal(session.tenant,boot.tenant_id);
      assert.equal(session.user,member.id);
      assert.ok(session.path.startsWith(scope+suffix));
      results.shortcuts.push({name:shortcut.name,requested:target.pathname,session});
      await shot(app,'shortcut-'+suffix);
    }
    assert.equal(results.shortcuts.length,3);
  });
  async function inventory() {
    const items = await api('/v1/intake/items',200,{key});
    const runs = await api('/v1/executions?limit=100',200,{key});
    return {items:items.items.map(item=>({id:item.id,title:item.title,body:item.body,state:item.state,source:item.original_snapshot?.source_url})),
      runIds:runs.items.map(run=>run.id)};
  }
  await check('offline-try-again',async () => {
    const before = await inventory();
    let offlineResponse;
    disconnected = true;
    try {
      const response = await app.goto(base+scope+'tasks');
      offlineResponse = { status:response.status(), fromWorker:response.fromServiceWorker() };
      assert.deepEqual(offlineResponse,{status:503,fromWorker:true});
      const offline = app.getByText('No connection to the server',{exact:true});
      await offline.waitFor({timeout:10000});
      await shot(app,'offline');
    } finally { disconnected = false; }
    await app.getByRole('link',{name:'Try again',exact:true}).click();
    await app.getByTestId('nav-tasks').waitFor();
    const session = await scopedSession(app);
    assert.equal(session.tenant,boot.tenant_id);
    assert.deepEqual(await inventory(),before);
    results.offline = {offlineResponse,fixtureGatewayStatus:502,session,duplicateIntakeItems:0,duplicateWorkflowRuns:0};
    await shot(app,'online-after-try-again');
  });
  await check('share-confirm-and-cancel',async () => {
    const target = manifest.data.share_target;
    assert.equal(target.method,'POST');
    assert.ok(target.action.startsWith(scope));
    async function share(marker) {
      await app.goto(base+scope);
      await app.waitForFunction(() => !!navigator.serviceWorker.controller);
      const navigations = [];
      const listener = response => {
        const request = response.request();
        if (request.method()==='POST' && new URL(response.url()).pathname===target.action)
          navigations.push({status:response.status(),fromWorker:response.fromServiceWorker(),navigation:request.isNavigationRequest()});
      };
      app.on('response',listener);
      await app.evaluate(({target,marker}) => {
        const form=document.createElement('form');
        form.method=target.method; form.enctype=target.enctype; form.action=target.action;
        for (const [name,value] of [[target.params.title,marker],[target.params.text,marker+' harmless text']]) {
          const input=document.createElement('input'); input.name=name; input.value=value; form.append(input);
        }
        const file=document.createElement('input'); file.type='file'; file.name=target.params.files[0].name;
        const transfer=new DataTransfer(); transfer.items.add(new File(['Inventory count: 17\n'],marker+'.txt',{type:'text/plain'}));
        file.files=transfer.files;
        form.append(file); document.body.append(form); form.submit();
      },{target,marker});
      const dialog = app.getByTestId('installation-import-dialog');
      await dialog.waitFor();
      await dialog.getByText(marker+' harmless text',{exact:true}).first().waitFor();
      await dialog.getByText(marker+'.txt',{exact:false}).first().waitFor();
      app.off('response',listener);
      assert.ok(navigations.some(row=>row.fromWorker&&row.navigation));
      return {dialog,navigations};
    }
    const before=await inventory();
    const confirm=await share('PWA-confirm');
    results.share={entry: 'Browser multipart navigation to manifest share target', confirmNavigation:confirm.navigations};
    assert.deepEqual(await inventory(),before);
    await shot(app,'share-ready-to-confirm');
    await confirm.dialog.locator('button[type=submit]').click();
    await confirm.dialog.waitFor({state:'hidden'});
    const after=await inventory();
    const added=after.items.filter(item=>!before.items.some(old=>old.id===item.id));
    results.share.confirmed = added;
    assert.equal(added.length,2);
    assert.ok(added.some(item=>JSON.stringify(item).includes('PWA-confirm harmless text')));
    assert.ok(added.some(item=>JSON.stringify(item).includes('PWA-confirm.txt')));
    const file = added.find(item => item.title === 'PWA-confirm.txt');
    assert.ok(file?.source);
    const source = new URL(file.source,base);
    assert.equal(source.origin,base);
    const downloaded = await fetch(source,{headers:{Authorization:'Bearer '+key}});
    const text = await downloaded.text();
    results.share.fileReadback={status:downloaded.status,body:text};
    assert.equal(downloaded.status,200);
    assert.equal(text,'Inventory count: 17\n');
    assert.deepEqual(after.runIds,before.runIds);
    const cancel=await share('PWA-cancel');
    results.share.cancelNavigation=cancel.navigations;
    await shot(app,'share-before-cancel');
    await cancel.dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await cancel.dialog.waitFor({state:'hidden'});
    assert.deepEqual(await inventory(),after);
    await app.reload();
    assert.deepEqual(await inventory(),after);
    results.share.cancelledDelta=0;
    results.share.startedWorkflows=0;
  });
  await root.evaluate(async id=> {
    const {csrf_token}=await (await fetch('/v1/cockpit/bootstrap')).json();
    await fetch('/v1/cockpit/installations/'+id,{method:'DELETE',headers:{'x-subkit-csrf':csrf_token}});
  },initial.result.id);
  results.status=Object.values(results.goals).every(value=>value==='passed')?'passed':'needs_triage';
} catch(error) {
  let value=String(error.message);
  for (const secret of secrets) if(secret)value=value.replaceAll(secret,'[redacted]');
  Object.assign(results,{status:'needs_triage',stage,error:value.slice(0,1800)});
  process.exitCode=1;
} finally {
  await browser?.close();
  gateway.closeAllConnections();
  await new Promise(resolve => gateway.close(resolve));
  writeFileSync(output+'/observations.json', JSON.stringify(results,null,2)+'\n');
}
