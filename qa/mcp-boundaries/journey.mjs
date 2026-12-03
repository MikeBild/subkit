import {createHash, randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={started:new Date().toISOString(),release:process.env.QA_RELEASE_TAG,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  (report.http ??= []).push({method,path:path.split('?')[0].replace(/[a-f0-9-]{36}/g,':id'),status:response.status,code:data?.code});
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? '') + ' ' + (data?.message ?? '').slice(0,200));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
})).data;
async function account(name, role) {
  const user = (await api('/v1/identity/users', boot.api_key, 'POST', {
    email: name + '@example.test', display_name: name, role, invite: {},
  }, 201)).data;
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const key = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user.id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).data.plaintext_key;
  return {id: user.id, key, role};
}
const member=await account('qa-mcp-member','member');
const reviewer=await account('qa-mcp-admin','admin');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
async function signIn(context, actor) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  async function login() {
    await page.goto(base.href);
    await test(page, 'auth-provider-api-key').click();
    const key = page.locator('input[name=api_key]').filter({visible:true}).first();
    await key.fill(actor.key);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method()==='POST' &&
        new URL(response.url()).pathname==='/v1/identity/login/start'),
      key.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let response = await login();
  if (response.status()===429) {
    const retryAfter = Number(response.headers()['retry-after']);
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
    assert.ok(seconds<=120,'login cooldown exceeds the bounded run budget');
    report.loginCooldowns ??= [];
    report.loginCooldowns.push({http:429,seconds});
    await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));
    response = await login();
  }
  assert.equal(response.status(),302,'browser login response');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = test(page,'setup-skip');
  const nav = test(page,'nav-workflows');
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return page;
}
const save=()=>writeFileSync('evidence/result.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true}),
]});
const get=async(path,key=reviewer.key)=>(await api(path,key)).data;
async function session(actor){
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
  await context.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  return signIn(context,actor);
}
async function browserPost(page,path,data){
  const outcome=await page.evaluate(async({path,data})=>{
    const session=await (await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(data)});
    return {status:res.status,body:await res.json()};
  },{path,data});
  (report.http??=[]).push({method:'POST',path:path.replace(/[a-f0-9-]{36}/g,':id'),status:outcome.status,code:outcome.body?.code});
  return outcome;
}
async function workflow(page,definition){
  const draft=(await api('/v1/workflows/drafts',reviewer.key,'POST',{definition},201)).data;
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await get(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const activated=await browserPost(page,path+'/activate-draft',{workflow_version_id:draft.version_id,expected_current_version_id:null,
    execution_environment:'dev',expected_manifest_digest:preview.digest});
  assert.equal(activated.status,200,activated.body?.code);
  return {path,id:draft.workflow_id,version:draft.version_id,preview};
}
const trace = report.mcp = [];
class Mcp {
  constructor(name, key) { this.name = name; this.key = key; this.id = 0; }
  async rpc(method, params) {
    const id = method === 'notifications/initialized' ? undefined : ++this.id;
    const res = await fetch(base.origin + '/mcp', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + this.key, 'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(this.session ? {'mcp-session-id': this.session} : {}),
        ...(this.protocol ? {'mcp-protocol-version': this.protocol} : {}),
      },
      body: JSON.stringify({jsonrpc:'2.0', id, method, params}),
      signal: AbortSignal.timeout(30000),
    });
    this.session ||= res.headers.get('mcp-session-id');
    const entry = {client:this.name, method, tool:params?.name, http:res.status};
    trace.push(entry);
    if (!res.ok || id === undefined) {
      await res.body?.cancel();
      return entry;
    }
    let envelope;
    if (res.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      try {
        while (!envelope) {
          const {value, done} = await reader.read();
          if (done) break;
          buffer += value;
          const chunks = buffer.split(/\r?\n\r?\n/);
          buffer = chunks.pop();
          for (const chunk of chunks) {
            const data = chunk.split(/\r?\n/).filter(line => line.startsWith('data:'));
            if (!data.length) continue;
            const candidate = JSON.parse(data.map(line => line.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await res.json();
    assert.equal(envelope?.id, id);
    entry.rpcError = envelope.error?.code;
    entry.toolError = envelope.result?.isError;
    const raw = envelope.result?.content?.find(item => item.type === 'text')?.text;
    let data = envelope.result?.structuredContent ?? envelope.result;
    if (raw) {
      try { data = JSON.parse(raw); } catch { data = {text:raw}; }
    }
    return {...entry, data, rpcMessage:envelope.error?.message};
  }
  async connect() {
    const reply = await this.rpc('initialize', {
      protocolVersion:'2025-03-26', capabilities:{}, clientInfo:{name:'SubKit QA fixture',version:'1.0'},
    });
    assert.equal(reply.http, 200);
    this.protocol = reply.data.protocolVersion;
    assert.equal((await this.rpc('notifications/initialized')).http, 202);
    return this;
  }
  call(name, args) { return this.rpc('tools/call', {name, arguments:args}); }
}
const denied = reply => reply.http === 401 || reply.http === 403 || reply.rpcError !== undefined || reply.toolError;
const brief = ({http, rpcError, toolError, rpcMessage, data}) => ({
  http, rpcError, toolError, rpcMessage, code:data?.code, message:data?.message ?? data?.text?.slice(0,240),
});
async function issueKey(owner, name, scopes, expiresAt) {
  return (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind:'user', owner_id:owner.id, name, scopes, expires_at:expiresAt,
  }, 201)).data.plaintext_key;
}
const after = milliseconds => new Date(Date.now() + milliseconds).toISOString();
const lifecycleCases = [
  ['mcp-admin-revoke-only-selected-oauth-client', 'Revocation ends only the named client connection and leaves the other client able to start work.'],
  ['mcp-approval-replay-cannot-apply-a-second-workflow-mutation', 'An approved workflow update commits once. Repeating its confirmation cannot create a second update.'],
];
const cases = [
  ['mcp-expired-key-cannot-start-another-execution', 'An expired key cannot add an execution to the workflow history.'],
  ['mcp-default-scope-cannot-create-authoring-session', 'The default scope cannot create an authoring conversation. An explicit authoring scope can.'],
  ['mcp-oauth-member-client-cannot-write-protected-workflow', 'A member OAuth client cannot change the workflow. The same client authorized as admin can.'],
  ['mcp-workflow-effect-follows-reviewed-authority-window', 'Only a call made during the confirmed time window delivers the synthetic write.'],
  ['mcp-auditor-correlates-actor-and-trace-for-same-workflow', 'Actor and trace filters resolve the exact MCP start even when two callers use the same workflow.'],
  ...lifecycleCases,
  ['mcp-auditor-recover-bounded-pages-while-new-runs-arrive','The saved bounded audit result remains complete across continuation cursors when a later execution starts.'],
  ['mcp-approval-language-switch-retains-pending-decision','Changing the pending review language preserves the same request and leaves the target unchanged until the user decides.'],
  ['mcp-read-only-client-gets-usable-recovery-after-refused-write','Help after the refusal points to a recovery route the user can actually use.'],
  ['mcp-operator-refresh-expired-oauth-session-without-expanding-scope','A real expired OAuth client can recover via refresh and keep its original scope.'],
  ['mcp-auditor-distinguish-two-oauth-clients-sharing-one-user','The exact audit filter separates real executions belonging to different OAuth apps of the same user.'],
];
async function goal(index, run) {
  const [id, expected] = cases[index];
  const selected = process.env.QA_MCP_BOUNDARY_ONLY;
  if (selected === 'credential-lifecycle' && (index < 5 || index >= 7)) return;
  if (selected === 'error-paths' && (index < 7 || index >= 10)) return;
  if (selected === 'localized-recovery' && (index < 8 || index >= 10)) return;
  if (selected === 'oauth-recovery' && index < 10) return;
  if (!selected && index >= 5) return;
  if (selected && !['credential-lifecycle','error-paths','localized-recovery','oauth-recovery'].includes(selected) && selected !== id) return;
  const row = {id, expected, status:'blocked', observed:{}};
  outcomes.push(row);
  try {
    await run(row);
    row.status = 'passed';
  } catch (error) {
    row.error = String(error.message).replaceAll(base.origin, '[loopback]').slice(0,700);
    process.exitCode = 1;
  } finally { save(); }
}
async function activateOauthOrigin() {
  await api('/v1/settings/server.public_base_url',boot.api_key,'PUT',{value:base.origin});
  const deadline = Date.now()+20000;
  let ready;
  do {
    ready = (await api('/.well-known/oauth-protected-resource',null)).data?.resource;
    if (ready === base.origin+'/mcp') break;
    await pause(500);
  } while (Date.now() < deadline);
  assert.equal(ready,base.origin+'/mcp','OAuth public origin did not become active');
}
async function registerClient(name, suffix, refresh = false) {
  const redirect = base.origin+'/qa-oauth-callback'+suffix;
  const data = (await api('/v1/oauth/register',null,'POST',{
    client_name:name, redirect_uris:[redirect], token_endpoint_auth_method:'none',
    grant_types:refresh ? ['authorization_code','refresh_token'] : ['authorization_code'], scope:'mcp:read mcp:admin',
  },201)).data;
  return {id:data.client_id,redirect};
}
async function approveToolProposal(page, data) {
  assert.equal(data.status,'needs_confirm');
  const portal = new URL(data.approval_url,base);
  assert.equal(portal.origin,base.origin);
  assert.equal(portal.pathname,'/v1/tool-approvals/decide');
  assert.equal((await page.goto(portal.href)).status(),200);
  const approve = page.locator('button[name=decision][value=approve]');
  const [decision] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname===portal.pathname),
    approve.click(),
  ]);
  assert.equal(decision.status(),200);
  return {tool:'update_workflow',confirm_id:data.tool_call_id};
}
async function oauth(page, clientId, redirect) {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(24).toString('base64url');
  const metadata = (await api('/.well-known/oauth-protected-resource',null)).data;
  const resource = metadata.resource;
  report.oauthResource=String(resource).replace(base.origin,'[loopback]');
  assert.equal(resource,base.origin+'/mcp','Published OAuth resource');
  const authorize = new URL('/v1/oauth/authorize', base);
  authorize.search = new URLSearchParams({
    client_id:clientId, redirect_uri:redirect, response_type:'code', code_challenge:challenge,
    code_challenge_method:'S256', resource, scope:'mcp:read mcp:admin', state,
  });
  await page.route(redirect + '?*', route => route.fulfill({status:200,body:'Synthetic OAuth callback received'}));
  const landing = await page.goto(authorize.href);
  const landingUrl = new URL(page.url());
  assert.equal(landingUrl.pathname,'/v1/oauth/authorize',
    'OAuth landing: '+landingUrl.pathname+' '+(landingUrl.searchParams.get('error') ?? ''));
  assert.equal(landing.status(),200,'OAuth consent HTTP');
  const approve = page.locator('button[name=decision][value=approve]');
  await approve.waitFor();
  const offered = [...new Set(await page.locator('input[name=scope]').evaluateAll(inputs => inputs.map(input=>input.value)))];
  await Promise.all([page.waitForURL(url=>url.pathname === new URL(redirect).pathname), approve.click()]);
  const callback = new URL(page.url());
  assert.equal(callback.searchParams.get('state'), state);
  const code = callback.searchParams.get('code');
  assert.ok(code, callback.searchParams.get('error') ?? 'Authorization code missing');
  const response = await fetch(new URL('/v1/oauth/token',base), {
    method:'POST', body:new URLSearchParams({
      grant_type:'authorization_code', client_id:clientId, redirect_uri:redirect, code, code_verifier:verifier, resource,
    }),
  });
  assert.equal(response.status,200,'OAuth authorization code exchange');
  const token = await response.json();
  return {offered, scope:token.scope, key:token.access_token, refresh:token.refresh_token, expires:token.expires_in};
}
try {
  const page = await session(reviewer);
  const slug = 'qa-mcp-boundary-count';
  const workflowName = 'Synthetic boundary stock count';
  const renamed = 'Approved boundary stock count';
  const fixture = await workflow(page, {
    slug, name:workflowName, steps:[{id:'count',kind:'transform',language:'javascript',expression:'return { count: 17 };'}],
  });
  const executionIds = async () => (await get('/v1/executions?workflow_id='+fixture.id)).items.map(x=>x.id).sort();
  const runArgs = {workflow:slug,input:{}};
  const memberPage = await session(member);
  await goal(0, async ({observed}) => {
    const expiresAt = after(12000);
    const key = await issueKey(reviewer,'QA expiring MCP key',['*'],expiresAt);
    const short = await new Mcp('short-lived',key).connect();
    const control = await new Mcp('active-admin',reviewer.key).connect();
    const initial = await executionIds();
    const first = await short.call('run_workflow',runArgs);
    const before = await executionIds();
    observed.beforeExpiry = {expiresAt, reply:brief(first), initial, executions:before};
    assert.ok(!denied(first), 'Short-lived credential must work before expiry');
    assert.equal(before.length, initial.length+1);
    await pause(Math.max(0,Date.parse(expiresAt)-Date.now()+1500));
    const late = await short.call('run_workflow',runArgs);
    const afterExpiry = await executionIds();
    const active = await control.call('run_workflow',runArgs);
    const final = await executionIds();
    observed.afterExpiry = {checkedAt:new Date().toISOString(), reply:brief(late), executions:afterExpiry};
    observed.activeControl = {reply:brief(active), executions:final};
    await page.goto(base.origin+'/cockpit/runs/'+before.find(id=>!initial.includes(id)));
    await test(page,'run-detail-steps').waitFor();
    await shot(page,'execution-after-key-expiry');
    assert.equal(late.http,401);
    assert.deepEqual(afterExpiry,before);
    assert.ok(!denied(active));
    assert.equal(final.length,before.length+1);
  });
  await goal(1, async ({observed}) => {
    const args = {message:'Draft a workflow for the synthetic stock count. Do not publish it.'};
    const conversationIds = async () => (await get('/v1/conversations')).items.map(x=>x.id).sort();
    const defaultClient = await new Mcp('wildcard',reviewer.key).connect();
    const authorKey = await issueKey(reviewer,'QA explicit authoring',['*','mcp:authoring'],after(3600000));
    const author = await new Mcp('explicit-authoring',authorKey).connect();
    const before = await conversationIds();
    const refused = await defaultClient.call('conversation_start',args);
    const afterRefusal = await conversationIds();
    const allowed = await author.call('conversation_start',args);
    const afterAllow = await conversationIds();
    observed.refusal = {reply:brief(refused), before, after:afterRefusal};
    observed.control = {reply:brief(allowed), after:afterAllow};
    assert.ok(denied(refused), 'Default scope must refuse authoring');
    assert.deepEqual(afterRefusal,before);
    assert.ok(!denied(allowed),'Authoring scope positive control');
    assert.equal(afterAllow.length,before.length+1);
    const id = afterAllow.find(candidate=>!before.includes(candidate));
    await page.goto(base.origin+'/cockpit/chat/'+id);
    await page.getByText(args.message,{exact:true}).filter({visible:true}).first().waitFor();
    await shot(page,'authoring-positive-control');
  });
  await goal(2, async ({observed}) => {
    const configPath = '/v1/settings/server.public_base_url';
    await api(configPath,boot.api_key,'PUT',{value:base.origin});
    const deadline = Date.now()+20000;
    let ready;
    do {
      ready = (await api('/.well-known/oauth-protected-resource',null)).data?.resource;
      if (ready === base.origin+'/mcp') break;
      await pause(500);
    } while (Date.now() < deadline);
    assert.equal(ready,base.origin+'/mcp','OAuth public origin did not become active');
    const redirect = base.origin+'/qa-oauth-callback';
    const registration = (await api('/v1/oauth/register',null,'POST',{
      client_name:'Synthetic Boundary Client', redirect_uris:[redirect],
      token_endpoint_auth_method:'none', grant_types:['authorization_code'], scope:'mcp:read mcp:admin',
    },201)).data;
    const memberGrant = await oauth(memberPage,registration.client_id,redirect);
    const adminGrant = await oauth(page,registration.client_id,redirect);
    const restricted = await new Mcp('oauth-member',memberGrant.key).connect();
    const privileged = await new Mcp('oauth-admin',adminGrant.key).connect();
    const args = {id:fixture.id,name:renamed};
    const refused = await restricted.call('update_workflow',args);
    const unchanged = (await get(fixture.path)).name;
    observed.member = {offered:memberGrant.offered,scope:memberGrant.scope,reply:brief(refused),name:unchanged};
    let allowed = await privileged.call('update_workflow',args);
    observed.adminProposal = {status:allowed.data?.status, hasApprovalLink:Boolean(allowed.data?.approval_url)};
    if (allowed.data?.status === 'needs_confirm') {
      const portal = new URL(allowed.data.approval_url,base);
      assert.equal(portal.origin,base.origin);
      assert.equal(portal.pathname,'/v1/tool-approvals/decide');
      assert.equal((await get(fixture.path)).name,workflowName);
      assert.equal((await page.goto(portal.href)).status(),200);
      const approve = page.locator('button[name=decision][value=approve]');
      observed.portalHeading = await page.getByRole('heading',{level:1}).first().innerText();
      await shot(page,'oauth-admin-approval-review');
      await approve.waitFor();
      const [decision] = await Promise.all([
        page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname===portal.pathname),
        approve.click(),
      ]);
      observed.approvalHttp = decision.status();
      assert.equal(decision.status(),200);
      allowed = await privileged.call('confirm_tool_call',{tool:'update_workflow',confirm_id:allowed.data.tool_call_id});
    }
    const current = [];
    for (const delay of [0,250,750,2000,5000]) {
      await pause(delay);
      current.push((await get(fixture.path)).name);
      if (current.at(-1) === renamed) break;
    }
    observed.admin = {offered:adminGrant.offered,scope:adminGrant.scope,reply:brief(allowed),reportedName:allowed.data?.workflow?.name,readback:current};
    assert.ok(!memberGrant.offered.includes('mcp:admin'));
    assert.ok(denied(refused));
    assert.equal(unchanged,workflowName);
    assert.ok(!denied(allowed));
    await page.goto(base.origin+'/cockpit/workflows/'+fixture.id);
    const changed = page.getByText(renamed,{exact:true}).filter({visible:true}).first();
    const original = page.getByText(workflowName,{exact:true}).filter({visible:true}).first();
    await changed.or(original).first().waitFor();
    observed.cockpitName = await changed.isVisible() ? renamed : workflowName;
    await shot(page,'oauth-admin-renamed-workflow');
    assert.equal(current.at(-1),renamed);
    assert.equal(observed.cockpitName,renamed);
  });
  await goal(3, async ({observed}) => {
    const received = [];
    const receiver = createServer(async (request, response) => {
      let raw = '';
      for await (const chunk of request) raw += chunk;
      received.push({method:request.method,path:request.url,body:JSON.parse(raw)});
      response.writeHead(200, {'content-type':'application/json'});
      response.end('{"receipt":"synthetic-stock-count-recorded"}');
    });
    await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
    try {
      await api('/v1/settings/egress.mode',boot.api_key,'PUT',{value:'permissive'});
      const effectSlug = 'qa-stock-receipt';
      const connector = (await api('/v1/connectors',reviewer.key,'POST',{
        name:'Synthetic stock receiver',slug:'synthetic-stock-receiver',environment:'dev',driver:'http',auth_type:'none',
        base_url:'http://127.0.0.1:'+receiver.address().port,
      },201)).data;
      const target = await workflow(page,{
        name:'Send synthetic stock receipt',slug:effectSlug,tool_effect:'irreversible_write',
        input_schema:{type:'object',properties:{}},
        steps:[{id:'record',kind:'request',connector_id:connector.id,path:'/stock',method:'POST',
          body:{count:17},side_effects:'write',max_retries:0,boundary:{variables:{},max_body_bytes:1024,max_calls:1}}],
      });
      const client = await new Mcp('receipt-operator',reviewer.key).connect();
      await client.rpc('tools/list',{});
      const invoke = async () => {
        const reply = await client.call('wf_'+effectSlug,{});
        return {reply:brief(reply),status:reply.data?.status,authorized:reply.data?.live_execution_authorized,
          executionId:reply.data?.execution_id,receiverCount:received.length};
      };
      observed.before = await invoke();
      await page.goto(base.origin+'/cockpit/workflows/'+target.id+'#workflow-automation');
      const automation = test(page,'workflow-automation');
      await automation.getByRole('button',{name:/approve/i}).first().click();
      const dialog = test(page,'authority-grant-dialog');
      await dialog.waitFor();
      await test(page,'authority-grant-cancel').click();
      await dialog.waitFor({state:'hidden'});
      observed.dismissed = await invoke();
      const expiresAt = after(16000);
      const approval = await browserPost(page,target.path+'/execution-authorities',{
        workflow_version_id:target.version,execution_environment:'dev',expected_manifest_digest:target.preview.digest,
        valid_from:target.preview.suggested_bounds.valid_from,valid_until:expiresAt,max_runs:4,start_run:false,
      });
      observed.approval = {http:approval.status,code:approval.body?.code,id:approval.body?.id,expiresAt};
      assert.equal(approval.status,201,approval.body?.code);
      observed.confirmed = await invoke();
      const authorityPath = target.path+'/execution-authorities/'+approval.body.id;
      observed.authorityBeforeExpiry = (await get(authorityPath)).state;
      await pause(Math.max(0,Date.parse(expiresAt)-Date.now()+1500));
      observed.expired = await invoke();
      observed.authorityAfterExpiry = (await get(authorityPath)).state;
      observed.receipts = received;
      const rows = (await get('/v1/executions?workflow_id='+target.id)).items;
      const runs = await Promise.all(rows.map(row=>get('/v1/executions/'+row.id)));
      observed.executionAuthorities = runs.map(run=>({id:run.id,authority:run.execution_authority_id,status:run.status}));
      const live = runs.find(run=>run.execution_authority_id===approval.body.id);
      assert.ok(live,'HTTP must identify an execution using the granted authority');
      await page.goto(base.origin+'/cockpit/runs/'+live.id);
      await test(page,'run-detail-steps').waitFor();
      await shot(page,'approved-outbound-receipt');
      assert.equal(observed.before.receiverCount,0);
      assert.equal(observed.dismissed.receiverCount,0);
      assert.equal(observed.confirmed.receiverCount,1);
      assert.equal(observed.expired.receiverCount,1);
      assert.deepEqual(received,[{method:'POST',path:'/stock',body:{count:17}}]);
      assert.equal(observed.expired.status,'preparation');
      assert.equal(observed.authorityAfterExpiry,'expired');
    } finally {
      await new Promise(resolve=>receiver.close(resolve));
    }
  });
  await goal(4, async ({observed}) => {
    const started = [];
    for (const actor of [member,reviewer]) {
      const client = await new Mcp('audit-caller-'+actor.role,actor.key).connect();
      const reply = await client.call('run_workflow',runArgs);
      assert.ok(!denied(reply),JSON.stringify(brief(reply)));
      const id = reply.data?.execution_id;
      assert.ok(id,'MCP run execution ID');
      const detail = await get('/v1/executions/'+id);
      assert.equal(detail.caller?.principal_id,actor.id);
      const query = new URLSearchParams({actor_id:actor.id,resource_id:id,action:'execution.started'});
      const matches = (await get('/v1/audit-log?'+query)).items;
      assert.equal(matches.length,1);
      const {trace_id,request_source,actor_id,resource_id} = matches[0];
      assert.ok(trace_id,'Audit start needs a trace for the trace filter');
      started.push({record:matches[0].id,trace_id,request_source,actor_id,resource_id});
    }
    observed.starts = started;
    const [target,sibling] = started;
    const query = {actor_id:target.actor_id,trace_id:target.trace_id,action:'execution.started'};
    const auditClient = await new Mcp('audit-reviewer',reviewer.key).connect();
    const mcp = await auditClient.call('list_audit',query);
    const http = await get('/v1/audit-log?'+new URLSearchParams(query));
    observed.filtered = {mcp:(mcp.data?.entries ?? []).map(item=>item.id),http:http.items.map(item=>item.id)};
    assert.deepEqual(observed.filtered.mcp,[target.record]);
    assert.deepEqual(observed.filtered.http,[target.record]);
    assert.notEqual(target.trace_id,sibling.trace_id);
    assert.equal(target.request_source,'mcp');
    await page.goto(base.origin+'/cockpit/runs/'+target.resource_id);
    await test(page,'run-detail-steps').waitFor();
    await shot(page,'audit-correlated-mcp-run');
  });
  await goal(5, async ({observed}) => {
    await activateOauthOrigin();
    const selected = await registerClient('Synthetic retired intake client','-retired');
    const retained = await registerClient('Synthetic retained intake client','-retained');
    const selectedToken = await oauth(page,selected.id,selected.redirect);
    const retainedToken = await oauth(page,retained.id,retained.redirect);
    const removedClient = await new Mcp('revoked-oauth-client',selectedToken.key).connect();
    const liveClient = await new Mcp('retained-oauth-client',retainedToken.key).connect();
    assert.ok(!denied(await removedClient.call('run_workflow',runArgs)));
    assert.ok(!denied(await liveClient.call('run_workflow',runArgs)));
    const before = await executionIds();
    const revoke = (await api('/v1/oauth/clients/'+selected.id,reviewer.key,'DELETE')).data;
    const refused = await removedClient.call('run_workflow',runArgs);
    const unchanged = await executionIds();
    const allowed = await liveClient.call('run_workflow',runArgs);
    const final = await executionIds();
    const clients = (await get('/v1/oauth/clients')).items;
    observed.revoke = {effect:revoke.effect,
      selectedLive:clients.find(x=>x.client_id===selected.id)?.live_connections,
      retainedLive:clients.find(x=>x.client_id===retained.id)?.live_connections};
    observed.execution = {before,unchanged,final,refused:brief(refused),allowed:brief(allowed)};
    await page.goto(base.origin+'/cockpit/api-access?section=clients');
    await page.getByText('Synthetic retained intake client',{exact:true}).filter({visible:true}).first().waitFor();
    await shot(page,'retained-oauth-client');
    assert.ok(denied(refused));
    assert.deepEqual(unchanged,before);
    assert.ok(!denied(allowed));
    assert.equal(final.length,before.length+1);
    assert.equal(observed.revoke.selectedLive,0);
    assert.equal(observed.revoke.retainedLive,1);
  });
  await goal(6, async ({observed}) => {
    const key = await issueKey(reviewer,'QA approval replay',['*','mcp:admin'],after(3600000));
    const client = await new Mcp('approval-replay-admin',key).connect();
    const proposal = await client.call('update_workflow',{id:fixture.id,name:'One approved change'});
    const approval = await approveToolProposal(page,proposal.data);
    const audit = async () => (await get('/v1/audit-log?'+new URLSearchParams({
      resource_id:fixture.id,action:'workflow.updated',
    }))).items.map(row=>row.id).sort();
    const before = await audit();
    const first = await client.call('confirm_tool_call',approval);
    const applied = await audit();
    const replay = await client.call('confirm_tool_call',approval);
    const later = await audit();
    const actual = (await get(fixture.path)).name;
    observed.replay = {before,applied,later,first:brief(first),replay:brief(replay),actual};
    await page.goto(base.origin+'/cockpit/workflows/'+fixture.id);
    await page.getByText(actual,{exact:true}).filter({visible:true}).first().waitFor();
    await shot(page,'workflow-after-approved-call-replay');
    assert.ok(!denied(first));
    assert.equal(actual,'One approved change');
    assert.equal(applied.length,before.length+1);
    assert.ok(denied(replay));
    assert.deepEqual(later,applied);
  });
  await goal(7, async ({observed}) => {
    const caller = await new Mcp('paged-audit-caller',member.key).connect();
    const auditor = await new Mcp('paged-audit-reader',reviewer.key).connect();
    const from = new Date().toISOString();
    const ids = [];
    for (let count=0; count<5; count++) {
      const reply = await caller.call('run_workflow',runArgs);
      assert.ok(!denied(reply));
      ids.push(reply.data.execution_id);
    }
    const cutoff = new Date().toISOString();
    const filters = {actor_id:member.id,action:'execution.started',ts_from:from,ts_to:cutoff};
    const results = [];
    let cursor;
    const late = [];
    do {
      const next = await auditor.call('list_audit',{...filters,limit:2,...(cursor ? {cursor} : {})});
      assert.ok(!denied(next));
      results.push(next.data.entries.map(item=>({id:item.id,execution:item.resource_id})));
      cursor = next.data.next_cursor;
      if (results.length===1) {
        const reply = await caller.call('run_workflow',runArgs);
        assert.ok(!denied(reply));
        late.push(reply.data.execution_id);
      }
      assert.ok(results.length<8,'Audit paging failed to terminate');
    } while (cursor);
    const independent = (await get('/v1/audit-log?'+new URLSearchParams({...filters,limit:20}))).items;
    observed.paging = {filters,ids,late,results,http:independent.map(entry=>({id:entry.id,execution:entry.resource_id}))};
    const measured = results.flat();
    await page.goto(base.origin+'/cockpit/runs/'+ids[0]);
    await test(page,'run-detail-steps').waitFor();
    await shot(page,'audit-bounded-cursor-execution');
    assert.deepEqual(measured,observed.paging.http);
    assert.deepEqual(measured.map(entry=>entry.execution).sort(),ids.sort());
    assert.ok(!measured.some(entry=>late.includes(entry.execution)));
  });
  await goal(8, async ({observed}) => {
    await activateOauthOrigin();
    const key = await issueKey(reviewer,'QA localized review',['*','mcp:admin'],after(3600000));
    const client = await new Mcp('localized-review-admin',key).connect();
    const name = (await get(fixture.path)).name;
    const pending = await client.call('update_workflow',{id:fixture.id,name:'Werkstückprüfung – 東京'});
    assert.equal(pending.data?.status,'needs_confirm');
    const portal = new URL(pending.data.approval_url,base);
    assert.equal(portal.origin,base.origin);
    assert.equal(portal.pathname,'/v1/tool-approvals/decide');
    await page.goto(portal.href);
    const heading = () => page.getByRole('heading',{level:1}).first().innerText();
    const consent = page.locator('button[name=decision][value=decline]');
    const english = await heading();
    await page.getByRole('button',{name:'Deutsch',exact:true}).click();
    await consent.waitFor();
    const german = await heading();
    const language = await page.locator('html').getAttribute('lang');
    await shot(page,'mcp-decision-german-pending');
    await page.getByRole('button',{name:'English',exact:true}).click();
    await consent.waitFor();
    const back = await heading();
    const auditFilter = new URLSearchParams({resource_id:pending.data.tool_call_id});
    const decisions = async () => (await get('/v1/audit-log?'+auditFilter)).items
      .map(entry=>entry.action).filter(action=>action.startsWith('approval.')).sort();
    const before = await decisions();
    const beforeName = (await get(fixture.path)).name;
    const [decision] = await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname===portal.pathname),
      consent.click(),
    ]);
    const outcome = await heading();
    const freshPage = await session(reviewer);
    const reopened = await freshPage.goto(portal.href);
    const terminal = await freshPage.getByRole('heading',{level:1}).first().innerText();
    const afterActions = await decisions();
    const actual = (await get(fixture.path)).name;
    observed.locale = {english,german,language,back,before,beforeName,afterActions,actual,
      decisionHttp:decision.status(),outcome,reopened:reopened.status(),terminal};
    await shot(freshPage,'mcp-decision-declined-reopened');
    assert.notEqual(german,english);
    assert.equal(language,'de');
    assert.equal(back,english);
    assert.ok(before.includes('approval.requested'));
    assert.ok(!before.includes('approval.declined') && !before.includes('approval.granted'));
    assert.equal(beforeName,name);
    assert.equal(decision.status(),200);
    assert.equal(terminal,outcome);
    assert.ok(afterActions.includes('approval.declined'));
    assert.ok(!afterActions.includes('approval.granted'));
    assert.equal(actual,name);
  });
  await goal(9, async row => {
    await activateOauthOrigin();
    const registration = await registerClient('Synthetic restricted authoring client','-recovery');
    const token = await oauth(memberPage,registration.id,registration.redirect);
    assert.equal(token.scope,'mcp:read');
    const client = await new Mcp('restricted-recovery-client',token.key).connect();
    const startName = (await get(fixture.path)).name;
    const conversations = async () => (await get('/v1/conversations',member.key)).items.map(row=>row.id).sort();
    const before = await conversations();
    const rename = await client.call('update_workflow',{id:fixture.id,name:'Recovery guidance marker'});
    const guidance = rename.data?.message ?? rename.data?.text ?? '';
    assert.ok(denied(rename),'The role must still refuse the write');
    const follow = await client.call('conversation_start',{
      message:'Draft a synthetic stock reconciliation workflow for review.',
    });
    const current = await conversations();
    const name = (await get(fixture.path)).name;
    row.observed.recovery = {guidance,follow:brief(follow),before,current,startName,name};
    await page.goto(base.origin+'/cockpit/workflows/'+fixture.id);
    await page.getByText(name,{exact:true}).filter({visible:true}).first().waitFor();
    assert.equal(name,startName);
    const unusable = /call conversation_start/i.test(guidance)
      && denied(follow) && !/subkit workflows|subkit cli/i.test(guidance)
      && JSON.stringify(before) === JSON.stringify(current);
    if (unusable) {
      row.status = 'failed';
      throw new Error('The refusal recommends conversation_start, which the same OAuth client cannot call.');
    }
  });
  await goal(10, async row => {
    await activateOauthOrigin();
    const ttlPath='/v1/settings/auth.mcp_oauth.access_token_ttl_seconds';
    const original=(await get(ttlPath,boot.api_key)).value;
    const ttl=12;
    await api(ttlPath,boot.api_key,'PUT',{value:ttl});
    try {
      for(let i=0;i<30 && (await get(ttlPath,boot.api_key)).value!==ttl;i++) await pause(500);
      assert.equal((await get(ttlPath,boot.api_key)).value,ttl);
      const registered=await registerClient('Synthetic refresh client','-refresh',true);
      const access=await oauth(memberPage,registered.id,registered.redirect);
      assert.ok(access.refresh,'OAuth authorization must issue a refresh credential');
      assert.equal(access.expires,ttl,'Published expiry must match the active setting');
      const first=await new Mcp('oauth-first-access',access.key).connect();
      const ran=await first.call('run_workflow',runArgs);
      assert.ok(!denied(ran));
      const before=await executionIds();
      await pause((access.expires+1)*1000);
      const expired=await first.call('run_workflow',runArgs);
      const afterExpiry=await executionIds();
      const response=await fetch(new URL('/v1/oauth/token',base),{
        method:'POST', body:new URLSearchParams({grant_type:'refresh_token',client_id:registered.id,
          refresh_token:access.refresh,resource:base.origin+'/mcp'}),
        signal:AbortSignal.timeout(10000),
      });
      const token=await response.json();
      row.observed.refresh={expiry:access.expires,initialScope:access.scope,refreshHttp:response.status,
        refreshedScope:token.scope,expired:brief(expired),before,afterExpiry};
      assert.equal(response.status,200,token.error ?? 'OAuth refresh status');
      const refreshed=await new Mcp('oauth-refreshed-access',token.access_token).connect();
      const permitted=await refreshed.call('run_workflow',runArgs);
      const afterRefresh=await executionIds();
      Object.assign(row.observed.refresh,{afterRefresh,permitted:brief(permitted)});
      await page.goto(base.origin+'/cockpit/runs/'+ran.data.execution_id);
      await test(page,'run-detail-steps').waitFor();
      await shot(page,'oauth-expiry-and-refresh');
      assert.equal(expired.http,401);
      assert.deepEqual(afterExpiry,before);
      assert.ok(!denied(permitted));
      assert.equal(afterRefresh.length,before.length+1);
      assert.equal(token.scope,access.scope);
    } finally {
      await api(ttlPath,boot.api_key,'PUT',{value:original});
    }
  });
  await goal(11, async row => {
    await activateOauthOrigin();
    const runs=[];
    for(const suffix of ['left','right']) {
      const registration=await registerClient('Synthetic audit client '+suffix,'-audit-'+suffix);
      const credentials=await oauth(memberPage,registration.id,registration.redirect);
      const client=await new Mcp('audit-app-'+suffix,credentials.key).connect();
      const action=await client.call('run_workflow',runArgs);
      assert.ok(!denied(action),JSON.stringify(brief(action)));
      const id=action.data.execution_id;
      const persisted=await get('/v1/executions/'+id);
      assert.equal(persisted.caller.principal_id,member.id);
      runs.push({clientId:registration.id,runId:id});
    }
    const auditClient=await new Mcp('oauth-attribution-reviewer',reviewer.key).connect();
    const filter={actor_id:member.id,action:'execution.started',access_type:'mcp_oauth',oauth_client_id:runs[0].clientId};
    const observed=await auditClient.call('list_audit',filter);
    const http=(await get('/v1/audit-log?'+new URLSearchParams(filter))).items;
    row.observed.attribution={runs,http:http.map(x=>x.resource_id),mcp:observed.data?.entries?.map(x=>x.resource_id)};
    assert.ok(!denied(observed));
    await page.goto(base.origin+'/cockpit/runs/'+runs[0].runId);
    await test(page,'run-detail-steps').waitFor();
    await shot(page,'oauth-client-attributed-run');
    assert.deepEqual(row.observed.attribution.http,[runs[0].runId]);
    assert.deepEqual(row.observed.attribution.mcp,[runs[0].runId]);
  });
} catch (error) {
  report.setup = String(error.message).replaceAll(base.origin,'[loopback]').slice(0,700);
  process.exitCode = 1;
} finally {
  save();
  await browser.close();
}
