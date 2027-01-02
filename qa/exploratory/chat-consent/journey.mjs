import assert from 'node:assert/strict';
import { shiftUpdates } from './shift-updates.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Notes QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP, env.QA_FIXTURE_KEY];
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
  const issuer = env.QA_CONSENT_ISSUER;
  await page.context().route('**/*', route => [base, issuer].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  if (issuer) {
    await page.goto(base + '/v1/identity/login/start');
    await page.getByTestId('auth-provider-sso').click();
    await page.getByTestId('qa-oidc-continue').click();
  } else {
    await page.goto(base);
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name=api_key]');
    await field.fill(key);
    await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  }
  await page.waitForURL(url => url.origin === base && url.pathname.startsWith('/cockpit'));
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
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, predicate, tries = 70) {
  for (let i = 0; i < tries; i++) {
    const value = await read();
    if (predicate(value)) return value;
    await pause(350);
  }
  throw new Error('Expected product state did not appear');
}
async function shot(page, name) {
  await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key]')] });
}
try {
  assert.equal((await api('/health', 200)).version, subjectEngineVersion(env));
  const boot = await api('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'curator@example.test', tenant_name: oldName,
    llm_provider: 'mock', llm_api_key: 'mock',
  } });
  secrets.push(boot.api_key);
  const key = await keyFor(boot.user_id, boot.api_key);
  const tenant = '?tenant=' + boot.tenant_id;
  const set = (path, value, suffix = '') => api('/v1/settings/' + path + suffix, 200,
    { method: 'PUT', key, body: { value } });
  stage = 'configure isolated model and receiver';
  await set('egress.mode', 'permissive');
  await set('llm.providers.openai.base_url', env.QA_FIXTURE_ORIGIN + '/v1');
  await set('llm.providers.openai.api_key', env.QA_FIXTURE_KEY);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', tenant);
  await set('llm.provider', 'openai', tenant);
  await set('llm.api_key', env.QA_FIXTURE_KEY, tenant);
  if (env.QA_CONSENT_ISSUER) {
    await set('server.public_base_url', base);
    await set('auth.providers', [
      {protocol: 'api_key', id: 'api-key', label: 'SubKit API key'},
      {protocol: 'oidc', id: 'qa-oidc', label: 'QA identity provider',
        issuer_url: env.QA_CONSENT_ISSUER, client_id: 'qa-desktop-fixture', scopes: 'openid profile email',
        tenant_slug: 'synthetic-notes-qa', signup_policy: 'existing_tenant', link_by_email: true},
    ]);
  }
  const revision = (await api('/v1/settings', 200, { key })).active_revision;
  await until(async () => readFileSync('engine.log', 'utf8').split('\n').some(line => {
    try { const row = JSON.parse(line); return row.action === 'revision.applied' && row.revision === revision; }
    catch { return false; }
  }), Boolean);
  stage = 'register local notes connector and ordinary member';
  const connector = await api('/v1/connectors', 201, {key, method:'POST', body:{
    name:'Cedar Notes', slug:'cedar-notes', driver:'http', auth_type:'none', environment:'dev', base_url:env.QA_FIXTURE_ORIGIN,
  }});
  assert.equal((await fetch(env.QA_FIXTURE_ORIGIN + '/configure', {method:'POST',
    headers:{authorization:'Bearer ' + env.QA_FIXTURE_KEY,'content-type':'application/json'},
    body:JSON.stringify({connectorId:connector.id})})).status,200);
  const member = await api('/v1/identity/users',201,{key,method:'POST',body:{
    email:'notes-member@example.test', display_name:'Cedar member', role:'member', invite:{},
  }});
  secrets.push(member.invite.plaintext_token);
  const invite = await api('/v1/identity/invites/redeem',200,{method:'POST',body:{token:member.invite.plaintext_token}});
  secrets.push(invite.api_key);
  const memberKey = invite.api_key;
  const {chromium} = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  owner = await signIn(memberKey, member.id);
  results.persona = { member: member.id, connector: connector.id, chromium: browser.version(),
    signIn: env.QA_CONSENT_ISSUER ? 'oidc' : 'api_key' };
  const setup = '/v1/identity/me/setup';
  const rules = '/v1/approval-rules';
  const notes = () => readFileSync(output+'/fixture.jsonl','utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
    .filter(row => row.kind === 'receiver' && row.method === 'POST').map(row => row.note);
  const ask = principal => api(setup,200,{key:principal}).then(r=>r.ask_before_writing);
  const ruleList = (state = '') => api(rules + (state ? '?state=' + state : ''),200,{key:memberKey}).then(r=>r.items);
  async function settings() {
    await owner.getByTestId('nav-settings').click();
    await owner.getByTestId('settings-area-nav-rules').click();
  }
  stage = 'set Ask before writing in Settings';
  await settings();
  const toggle = owner.getByTestId('settings-rules-ask-first-switch');
  results.initialAsk = { member:await ask(memberKey), counterpart:await ask(key) };
  // A new workspace asks by default; the person turns the rule off and on again as a choice of their own.
  assert.equal(results.initialAsk.member,true);
  await toggle.click();
  await until(()=>ask(memberKey), v=>v===false);
  await toggle.click();
  await until(()=>ask(memberKey), v=>v===true);
  await shot(owner,'always-ask');
  if (env.QA_CONSENT_MODE === 'shift-updates') {
    const passed = await shiftUpdates({owner, base, results, notes, ruleList, until, pause, shot, settings, member,
      stage: text => { stage = text; }});
    if (!passed) {
      results.status = 'failed';
      process.exitCode = 1;
    }
  } else {
    results.decisions = [];
    async function request(read=false) {
      await owner.goto(base+'/cockpit/chat/new');
      await owner.getByTestId('chat-composer-input').fill(read
        ? 'Please list the Cedar notes.' : 'Please create a note in Cedar Notes with the text Cedar handoff note.');
      await owner.getByTestId('chat-composer-submit').click();
      await owner.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
      return new URL(owner.url()).pathname;
    }
    async function decision(label, choose, expected) {
      stage = label;
      const thread = await request();
      const allow = owner.getByRole('button',{name:'Allow once',exact:true}).first();
      await allow.waitFor({timeout:18000});
      const title = owner.getByText('Approve external changes?',{exact:true}).first();
      await title.waitFor();
      const text = await owner.getByTestId(/^chat-(message-[0-9]+-)?approval$/).filter({visible:true}).first().innerText();
      const row = { label, thread, visible:text, before:notes() };
      results.decisions.push(row);
      assert.equal(row.before.length, choose === "Allow once" ? expected - 1 : expected);
      await shot(owner,label);
      assert.match(text,/Approve external changes\?/);
      assert.match(text,/Target\s+Notes/);
      assert.match(text,/Cedar Notes/);
      assert.match(text,/Cedar handoff note/);
      await owner.getByRole('button',{name:choose,exact:true}).first().click();
      await allow.waitFor({state:'hidden'});
      if (choose==='Allow once') await until(notes, r=>r.length>=expected);
      await pause(750);
      row.after=notes();
      assert.equal(row.after.length,expected);
      if (expected) assert.deepEqual(row.after,Array.from({length:expected},(_,i)=>({id:i+1,text:'Cedar handoff note'})));
    }
    stage = 'read-only browsing and per-person settings';
    const previous = readFileSync(output+'/fixture.jsonl','utf8').split('\n').filter(line=>line.includes('"method":"GET"')).length;
    await request(true);
    const afterRead = await until(async()=>readFileSync(output+'/fixture.jsonl','utf8').split('\n').filter(line=>line.includes('"method":"GET"')).length,n=>n>previous);
    await owner.getByText('Synthetic notes turn complete.', {exact:true}).last().waitFor();
    assert.equal(await owner.getByRole('button',{name:'Allow once',exact:true}).count(),0);
    results.readOnly = { before: previous, after: afterRead, pendingCard: false, noteWrites: notes().length };
    await shot(owner,'read-only');
    await decision('decline','Decline',0);
    await decision('allow-once','Allow once',1);
    results.goals = [{
      id:'chat-member-decline-or-allow-one-held-note', status:'passed', decisions:results.decisions.slice(),
    }];
    await decision('equivalent-allow-once','Allow once',2);
    stage = 'inspect recurring offer after two equivalent approvals';
    const save = owner.getByRole('button',{name:'Save as rule',exact:true}).first();
    results.offered = await until(()=>ruleList('offered'), rows=>rows.length>0);
    await save.waitFor({timeout:10000});
    results.keepAskingVisible = await owner.getByRole('button',{name:'No, keep asking',exact:true}).first().isVisible();
    await shot(owner,'recurring-offer');
    await save.click();
    const active = await until(ruleList, rows=>rows.some(row=>row.state==='active'));
    results.active = active;
    assert.equal(active[0].id,results.offered[0].id);
    assert.equal(active[0].operation,'POST /notes');
    assert.deepEqual(active[0].recipients,[]);
    assert.equal(active[0].content_class,'same_content');
    stage = 'view retained settings and revoke saved rule';
    await owner.context().close();
    owner = await signIn(memberKey,member.id);
    await settings();
    await shot(owner,'active-rule');
    const revoke = owner.getByTestId('settings-rule-revoke');
    await revoke.click();
    await owner.getByTestId('settings-rule-revoke-confirm').getByRole('button',{name:'Revoke',exact:true}).click();
    results.revoked = await until(()=>ruleList('revoked'), rows=>rows.some(row=>row.state==='revoked'));
    assert.equal(results.revoked[0].id,active[0].id);
    await decision('after-revoke','Decline',2);
    results.final = { member:await ask(memberKey), counterpart:await ask(key), notes:notes(), readWithoutCard:results.readOnly.pendingCard===false };
    assert.equal(results.final.member,true);
    assert.equal(results.final.counterpart,results.initialAsk.counterpart);
    assert.equal(results.final.notes.length,2);
    assert.equal(results.readOnly.after-results.readOnly.before,1);
    assert.equal(results.readOnly.noteWrites,0);
    results.goals.push({
      id:'chat-member-save-reopen-and-revoke-personal-note-rule', status:'passed',
      offer:results.offered, active:results.active, revoked:results.revoked, final:results.final,
    });
  }
  results.status ??= 'passed';
} catch (error) {
  results.status='incomplete';
  const safe = secrets.filter(Boolean).reduce((message,secret)=>message.replaceAll(secret,'[redacted]'),String(error.message));
  results.diagnostic={stage, summary:safe.split('\n').slice(0,6).join(' '), location:error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0]};
  if (owner) await shot(owner,'incomplete').catch(()=>{});
  process.exitCode=1;
} finally {
  await browser?.close();
  writeFileSync(output+'/observations.json',JSON.stringify(results,null,2)+'\n');
}
