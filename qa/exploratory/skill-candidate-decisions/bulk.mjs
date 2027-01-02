import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';
import { openSettingsPlace } from '../../lib/cockpit-screens.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Candidate QA';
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
const candidates = '/v1/skill-candidates';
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
  stage = 'configure fixture and see no candidates before authoring';
  await set('egress.mode', 'permissive');
  await set('log.level', 'debug');
  await set('llm.providers.openai.base_url', env.QA_FIXTURE_ORIGIN + '/v1');
  await set('llm.providers.openai.api_key', env.QA_FIXTURE_KEY);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', tenant);
  await set('llm.provider', 'openai', tenant);
  await set('llm.api_key', env.QA_FIXTURE_KEY, tenant);
  const revision = (await api('/v1/settings', 200, { key })).active_revision;
  await until(async () => readFileSync('engine.log', 'utf8').split('\n').some(line => {
    try { const row = JSON.parse(line); return row.action === 'revision.applied' && row.revision === revision; }
    catch { return false; }
  }), Boolean);
  results.before = (await api(candidates + '?status=proposed', 200, { key })).total;
  assert.equal(results.before, 0);
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  results.chromium = browser.version();
  owner = await signIn(key, boot.user_id);
  results.generated = [];
  for (const name of ['cedar','birch','maple','willow','pine']) {
    stage = 'generate via MCP connector authoring for ' + name;
    await owner.goto(base + '/cockpit/chat');
    if (name !== 'cedar') await owner.getByTestId('conversation-new').click();
    await owner.getByTestId('chat-composer-input').fill('QA-CANDIDATE-' + name.toUpperCase() +
      ' Please set up and test my synthetic warehouse inventory MCP connector at ' +
      env.QA_FIXTURE_ORIGIN + '/mcp-' + name + '. It uses no authentication.');
    await owner.getByTestId('chat-composer-submit').click();
    await owner.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
    const conversation = new URL(owner.url()).pathname.split('/').at(-1);
    const entry = { conversation, name };
    results.generated.push(entry);
    let row;
    try {
      row = await until(async () => (await api(candidates + '?status=proposed', 200, { key })).items
        .find(item => item.title.toLowerCase().includes(name)), Boolean);
    } finally {
      const detail = await api('/v1/conversations/' + conversation, 200, { key });
      entry.tools = detail.tool_calls?.map(tool => ({ tool: tool.tool, outcome: tool.outcome,
        code: tool.output?.error_code, detail: tool.output?.data?.error_code }));
    }
    entry.candidate = row;
    assert.equal(row.pattern_kind, 'connector_capability');
    assert.equal(row.scope, 'connector');
    assert.ok(row.connector_id);
    entry.evidence = await api(candidates + '/' + row.id + '/evidence', 200, { key });
    assert.match(JSON.stringify(entry.evidence), /connector_probe_manifest/);
    const journal = readFileSync(output + '/fixture.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(journal.some(event => event.path === '/mcp-' + name && event.method === 'tools/list'));
  }

  const byName = Object.fromEntries(results.generated.map(entry => [entry.name,entry]));
  const openIds = async () => (await api(candidates+'?status=proposed',200,{key})).items.map(item=>item.id).sort();
  const inventory = async () => {const value=await api('/v1/skills',200,{key});return value.items??value;};
  const state = async name => (await api(candidates+'/'+byName[name].candidate.id,200,{key})).status;
  const ids = names => names.map(name=>byName[name].candidate.id).sort();
  async function choose(names,button,paths,receiptName) {
    for (const name of names) await owner.getByRole('checkbox',{name:byName[name].candidate.title,exact:true}).click();
    await shot(owner,receiptName+'-selected');
    await owner.getByTestId(button).click();
    const waiting = paths.map(path=>owner.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path));
    await owner.getByTestId('kn-skill-decision-confirm-confirm').click();
    const receipts = await Promise.all(waiting);
    const data = await Promise.all(receipts.map(async r=>({status:r.status(),body:await r.json()})));
    await owner.getByTestId('kn-skills-bulk').waitFor({state:'hidden'});
    await shot(owner,receiptName+'-finished');
    return data;
  }
  results.goals = {};
  stage='bulk accept two and leave three open';
  await openSettingsPlace(owner, 'skills');
  await owner.getByTestId('kn-skills-openSuggestions').click();
  results.bulkAccept={receipts:await choose(['cedar','birch'],'kn-skills-bulk-accept',[candidates+'/approve'],'accept')};
  assert.deepEqual(await openIds(),ids(['maple','willow','pine']));
  const skills=await inventory();
  const accepted = ['cedar','birch'].map(name=>skills.find(skill=>skill.title===byName[name].candidate.title));
  results.bulkAccept.active=accepted;
  results.bulkAccept.remaining=await openIds();
  assert.ok(accepted.every(skill=>skill?.status==='active'));

  results.goals['skill-bulk-accept-only-selected-candidates'] = {status:'passed', observation:results.bulkAccept};
  stage='bulk discard two and keep third open';
  const rejectionNames=['maple','willow'];
  results.bulkDiscard={receipts:await choose(rejectionNames,'kn-skills-bulk-drop',
    rejectionNames.map(name=>candidates+'/'+byName[name].candidate.id+'/reject'),'discard')};
  results.bulkDiscard.statuses=await Promise.all(rejectionNames.map(state));
  results.bulkDiscard.remaining=await openIds();
  results.bulkDiscard.installed=(await inventory()).filter(skill=>rejectionNames.some(name=>byName[name].candidate.title===skill.title)).length;
  assert.deepEqual(results.bulkDiscard.statuses,['rejected','rejected']);
  assert.deepEqual(results.bulkDiscard.remaining,ids(['pine']));
  assert.equal(results.bulkDiscard.installed,0);

  stage='try to repeat the discarded connector signal';
  const regen=byName.maple;
  const journal=()=>readFileSync(output+'/fixture.jsonl','utf8').trim().split('\n').map(JSON.parse);
  const manifestCount=()=>journal().filter(item=>item.path==='/mcp-maple'&&item.method==='tools/list').length;
  const beforeRepeat=manifestCount();
  const priorToolCount=(await api('/v1/conversations/'+regen.conversation,200,{key})).tool_calls.length;
  await owner.goto(base+'/cockpit/chat/'+regen.conversation);
  await owner.getByTestId('chat-composer-input').fill('QA-REPROBE-MAPLE Please test the same original connector again.');
  await owner.getByTestId('chat-composer-submit').click();
  const tried=await until(()=>api('/v1/conversations/'+regen.conversation,200,{key}),
    row=>row.tool_calls?.length>priorToolCount && row.tool_calls.at(-1).outcome!=null);
  const replayTool=tried.tool_calls.at(-1);
  const matches=()=>readFileSync('engine.log','utf8').split('\n').flatMap(line=>{
    try {
      const entry=JSON.parse(line);
      return entry.action==='candidate.dedup' && entry.candidate_id===regen.candidate.id ?
        [{action:entry.action,candidate_id:entry.candidate_id,reason:entry.reason}] : [];
    } catch {return [];}
  });
  const dedup=await until(matches,rows=>rows.some(row=>row.reason==='rejected'),18).catch(()=>[]);
  results.recurrence={before:beforeRepeat,after:manifestCount(),open:await openIds(),dedup,
    originalStatus:await state('maple'),tool:{name:replayTool.tool,outcome:replayTool.outcome,
      code:replayTool.output?.data?.error_code??replayTool.output?.error_code}};
  assert.deepEqual(results.recurrence.open,ids(['pine']));
  assert.equal(results.recurrence.originalStatus,'rejected');

  results.goals['skill-bulk-discard-selected-and-suppress-repeated-signal'] = {status:'passed', observation:results.recurrence};
  stage='load approved skill with no explicit reference and reopen via Usage';
  const used=accepted[0];
  await owner.goto(base+'/cockpit/chat');
  await owner.getByTestId('conversation-new').click();
  const prompt='QA-LOAD-SKILL '+used.id+' Please consult this approved warehouse inventory guide.';
  await owner.getByTestId('chat-composer-input').fill(prompt);
  await owner.getByTestId('chat-composer-submit').click();
  await owner.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
  const conversation=new URL(owner.url()).pathname.split('/').at(-1);
  const loaded=await until(()=>api('/v1/conversations/'+conversation,200,{key}),
    row=>row.tool_calls?.some(call=>call.tool==='load_skill'&&call.outcome==='ok'),55);
  const relevant=await api('/v1/conversations?referenced_skill_id='+used.id,200,{key});
  results.loaded={conversation,prompt,tool:loaded.tool_calls.find(call=>call.tool==='load_skill'),
    related:relevant.items.map(item=>item.id)};
  assert.ok(results.loaded.related.includes(conversation));
  assert.equal(results.loaded.tool.output.skill.id,used.id);
  assert.match(results.loaded.tool.output.skill.body,/cedar_inventory/);
  const fresh=await signIn(key,boot.user_id);
  await fresh.goto(base+'/cockpit/skills/'+used.id);
  await fresh.getByRole('tab',{name:'Usage',exact:true}).click();
  const panel=fresh.getByRole('tabpanel');
  // The assistant names a chat after its first answer, so the title may change between two reads.
  const titles=new Set();
  const link=await until(async()=>{
    const listed=(await api('/v1/conversations?referenced_skill_id='+used.id,200,{key})).items.find(item=>item.id===conversation);
    if(listed?.title) titles.add(listed.title);
    for(const title of titles) {
      const use=panel.locator('[data-testid^="kn-use-"]').filter({hasText:title});
      if(await use.count()===1) return use;
    }
    return null;
  },Boolean);
  results.loaded.usagePanel=await panel.innerText();
  results.loaded.documentedSectionVisible=await panel.getByText('Conversations about this',{exact:true}).isVisible();
  await shot(fresh,'usage-loaded-skill');
  await link.click();
  await fresh.waitForURL(url=>url.pathname.endsWith('/chat/'+conversation));
  await fresh.getByTestId('chat-title').waitFor();
  const reopened=await api('/v1/conversations/'+conversation,200,{key});
  results.loaded.reopenedMessages=reopened.messages.length;
  assert.ok(JSON.stringify(reopened.messages).includes('Please consult this approved warehouse inventory guide.'));
  await shot(fresh,'reopened-loaded-conversation');
  results.loaded.openedCorrectConversation=true;
  results.goals['skill-usage-reopen-chat-that-loaded-connector-scoped-guide'] = {status:'passed', observation:results.loaded};
  results.status='passed';
} catch (error) {
  let cleaned = String(error.message);
  for (const value of secrets) if (value) cleaned = cleaned.replaceAll(value, '[redacted]');
  Object.assign(results, { status: 'needs_triage', stage, error: cleaned.slice(0, 1500) });
  if (owner) await shot(owner, 'triage').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(output + '/observations.json', JSON.stringify(results, null, 2) + '\n');
}
