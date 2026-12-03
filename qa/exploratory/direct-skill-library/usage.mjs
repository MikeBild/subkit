import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
const evidence = runtime + '/evidence';
const marker = randomUUID().slice(0, 8);
const report = { release: PIN.tag, startedAt: new Date().toISOString(), observations: [] };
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

const shot = (page, name) => page.screenshot({
  path: evidence + '/' + name + '.png', animations: 'disabled',
  mask: [page.locator('input'), page.getByText(/@skill-qa\.invalid/i)],
});
async function author(page, name) {
  await page.goto(base + '/cockpit/skills');
  await page.getByTestId('kn-skills-create').click();
  await page.getByTestId('sk-name').fill(name);
  await page.locator('textarea#sk-body').fill('Use this synthetic stocktake instruction: ' + name);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/skills'),
    page.getByTestId('kn-save').click(),
  ]);
  assert.equal(response.status(), 201);
  const skill = await response.json();
  assert.equal(skill.status, 'active');
  return { id: skill.id, name, slug: skill.slug };
}
async function panel(page, skill) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).searchParams.get('referenced_skill_id') === skill.id),
    page.goto(base + '/cockpit/skills/' + skill.id),
  ]);
  await page.getByRole('tab', { name: 'Usage', exact: true }).click();
  assert.equal(response.status(), 200);
  const body = await response.json();
  const usage = page.getByRole('tabpanel');
  const section = usage.getByRole('button', { name: 'Conversations about this' });
  const expandable = await section.count() > 0;
  if (expandable && await section.getAttribute('aria-expanded') === 'false') await section.click();
  return { usage, rows: body.items.map(({ id, title }) => ({ id, title })), expandable,
    askVisible: await usage.getByText('Ask in chat', { exact: true }).isVisible() };
}
try {
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const boot = (await request('/v1/bootstrap/complete', { method: 'POST', expected: 200, body: {
    token: bootstrapToken, admin_email: 'curator@skill-qa.invalid', tenant_name: 'Synthetic Skill Usage',
    llm_provider: 'mock', llm_api_key: 'mock',
  } })).json;
  admin = boot.api_key;
  const key = await issueKey(boot.user_id, 'Skill usage browser');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || '/usr/bin/chromium', args: ['--no-sandbox', '--no-proxy-server'] });
  const page = await cockpit(browser, key);
  const target = await author(page, 'Cedar stocktake ' + marker);
  const sibling = await author(page, 'Maple stocktake ' + marker);
  report.skills = { target, sibling };
  for (const [name, skill] of Object.entries(report.skills)) {
    const before = await panel(page, skill);
    assert.deepEqual(before.rows, []);
    assert.equal(await before.usage.locator('[data-testid^="kn-use-"]').count(), 0);
    report.observations.push({ stage: 'empty-usage', skill: name, expandable: before.expandable,
      askVisible: before.askVisible, text: await before.usage.innerText() });
    await shot(page, name + '-empty-usage');
  }
  await page.goto(base + '/cockpit/chat/new');
  const composer = page.getByTestId('chat-composer-input');
  await composer.fill('@Cedar');
  const mention = page.getByTestId('chat-mention-popover').locator('[data-testid^="chat-mention-item-"]')
    .filter({ hasText: target.name });
  await mention.click();
  await composer.press('End');
  const prompt = 'Confirm this cedar stocktake handoff ' + marker;
  await composer.pressSequentially(' ' + prompt);
  report.sent = await composer.inputValue();
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  report.conversationId = id;
  const read = async () => (await request('/v1/conversations/' + id, { expected: 200, key })).json;
  let detail;
  for (let i = 0; i < 45; i++) {
    detail = await read();
    if (detail.messages.some(m => m.role === 'assistant' && m.parts.some(p => p.type === 'text' && p.text))) break;
    await delay(300);
  }
  report.messages = detail.messages.filter(m => ['user', 'assistant'].includes(m.role))
    .map(m => ({ id: m.id, role: m.role, text: m.parts.filter(p => p.type === 'text').map(p => p.text).join('') }));
  assert.ok(report.messages.some(m => m.role === 'assistant' && m.text));
  assert.ok(report.messages.some(m => m.role === 'user' && m.text.includes(prompt)));
  report.loadedTool = detail.tool_calls?.some(c => c.tool === 'load_skill') ?? false;
  assert.equal(report.loadedTool, false, "Explicit mention must be evidenced separately from load_skill");
  const fresh = await cockpit(browser, key);
  const targetUsage = await panel(fresh, target);
  report.targetRows = targetUsage.rows;
  report.populatedUsage = { expandable: targetUsage.expandable, askVisible: targetUsage.askVisible };
  const links = targetUsage.usage.locator('[data-testid^="kn-use-"]');
  await links.first().waitFor({ timeout: 10000 });
  await shot(fresh, 'target-linked-usage');
  assert.deepEqual(targetUsage.rows.map(r => r.id), [id]);
  assert.equal(await links.count(), 1);
  await links.first().click();
  await fresh.waitForURL(url => url.pathname === '/cockpit/chat/' + id);
  await fresh.getByText(prompt, { exact: false }).last().waitFor();
  await shot(fresh, 'linked-conversation-context');
  report.opened = new URL(fresh.url()).pathname;
  const siblingUsage = await panel(fresh, sibling);
  assert.deepEqual(siblingUsage.rows, []);
  assert.equal(await siblingUsage.usage.locator('[data-testid^="kn-use-"]').count(), 0);
  report.siblingRows = siblingUsage.rows;
  report.result = 'passed';
} catch (error) {
  report.result = 'inconclusive';
  report.error = String(error.message).split('\n').slice(0, 8).join('\n');
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(evidence + '/skill-usage.json', JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
}
