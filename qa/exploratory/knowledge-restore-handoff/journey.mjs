import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const { QA_BASE: base, QA_FIRST_OUTPUT: evidence, QA_FIRST_BOOTSTRAP: token } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const marker = randomUUID().slice(0, 8);
const report = { release: JSON.parse(process.env.QA_RELEASE).tag, engine_sha256: process.env.QA_FIRST_ENGINE_SHA, machine_sha256: process.env.QA_FIRST_MACHINE_SHA, model: 'bundled offline mock' };
const threads = '/v1/conversations';
const threadPath = id => '/cockpit/chat/' + id;
let admin, browser, page;
const save = () => writeFileSync(evidence + '/observations.json', JSON.stringify(report, null, 2) + '\n');

async function api(path, expected, { key = admin, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(base + path, { method, redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const data = await response.json();
  assert.equal(response.status, expected, path + ' ' + (data.code ?? ''));
  return data;
}
async function signIn(key, userId) {
  const next = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  await next.goto(base);
  await next.getByTestId('auth-provider-api-key').click();
  const field = next.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await next.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = next.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
  const identity = await next.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    const { tenant, principal } = await response.json();
    return { http: response.status, tenant: tenant.id, user: principal.user_id ?? principal.id };
  });
  assert.equal(identity.http, 200);
  assert.equal(identity.user, userId);
  report.sessions ??= [];
  report.sessions.push(identity);
  return next;
}

async function savedMessages(key, id) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const content = await api(threads + '/' + id, 200, { key });
    const messages = content.messages.filter(message => ['user', 'assistant'].includes(message.role));
    if (messages.some(message => message.role === 'assistant' && message.parts.some(part => part.type === 'text'))) {
      return messages.map(message => ({ id: message.id, role: message.role,
        text: message.parts.filter(part => part.type === 'text').map(part => part.text).join('') }));
    }
    await delay(350);
  }
  throw new Error('Conversation did not persist an assistant text reply');
}

async function startThread(key, source, prompt) {
  await page.goto(base + '/cockpit/chat/new');
  const composer = page.getByTestId('chat-composer-input');
  await composer.fill('@' + source.slug);
  await page.getByTestId('chat-mention-popover').locator('[data-testid^="chat-mention-item-"]')
    .filter({ hasText: source.name }).first().click();
  const selected = await composer.inputValue();
  assert.match(selected, /@/);
  await composer.press('End');
  await composer.pressSequentially(' ' + prompt);
  const sent = await composer.inputValue();
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  const messages = await savedMessages(key, id);
  assert.ok(messages.some(message => message.role === 'user' && message.text.includes(prompt)));
  return { id, selected, sent, prompt, messages };
}

async function usage(key, source, expected, control, screenshot) {
  await page.goto(base + '/cockpit/knowledge/' + source.id);
  await page.getByRole('tab', { name: 'Usage', exact: true }).click();
  const section = page.getByRole('button', { name: /Conversations about this/ });
  report.usageLayout = await section.isVisible() ? 'collapsible' : 'direct list';
  if (await section.isVisible()) await section.click();
  const filter = new URLSearchParams({ owner_kind: 'user', referenced_knowledge_source_id: source.id,
    limit: '8', sort: 'updated_at', order: 'desc' });
  const reply = await api(threads + '?' + filter, 200, { key });
  const items = reply.items.map(item => ({ id: item.id, title: item.title }));
  const links = page.locator('[data-testid^="kn-use-"]');
  await links.first().waitFor({ timeout: 15000 });
  const visible = await links.allTextContents();
  await page.screenshot({ path: evidence + '/' + screenshot + '-usage.png' });
  const receipt = { sourceId: source.id, expectedId: expected.id, controlId: control.id, items, visible };
  report.usage ??= [];
  report.usage.push(receipt);
  assert.deepEqual(items.map(row => row.id), [expected.id]);
  assert.equal(visible.length, 1);
  await links.first().click();
  await page.waitForURL(url => url.pathname === threadPath(expected.id));
  await page.getByText(expected.prompt, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 12000 });
  const reopened = await savedMessages(key, expected.id);
  assert.deepEqual(reopened, expected.messages);
  receipt.reopenedMessages = reopened;
  await page.screenshot({ path: evidence + '/' + screenshot + '-thread.png' });
}

try {
  const boot = await api('/v1/bootstrap/complete', 200, { key: null, body: { token,
    admin_email: 'usage-admin@example.test', tenant_name: 'Synthetic source governance',
    llm_provider: 'mock', llm_api_key: 'mock' } });
  admin = boot.api_key;
  const curator = await api('/v1/identity/api-keys', 201, { body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Disposable knowledge curator',
  } });
  const user = await api('/v1/identity/users', 201, { body: {
    email: 'usage-reader@example.test', display_name: 'Synthetic governance member', role: 'member', invite: {},
  } });
  const identity = await api('/v1/identity/invites/redeem', 200, { key: null, body: { token: user.invite.plaintext_token } });
  assert.equal(identity.user_id, user.id);
  const key = identity.api_key;
  async function seed(label, content) {
    const slug = 'usage-' + label + '-' + marker;
    return api('/v1/knowledge-sources/inline', 201, { body: {
      name: 'Governance ' + label + ' ' + marker, slug, content,
    } });
  }
  const original = '# Dispatch policy\n\nGate A opens at 06:00. Original code amberdispatch.';
  const replacement = '# Dispatch policy\n\nGate A opens at 09:00. Replacement code golddispatch.';
  const controlText = '# Dispatch policy\n\nGate B opens at 07:00. Control code bluedispatch.';
  const relevant = await seed('north', original);
  const unrelated = await seed('south', controlText);
  const path = '/v1/knowledge-sources/' + relevant.id;
  report.fixtures = { relevant: relevant.id, control: unrelated.id, original, replacement, controlText };
  const initial = await api(path + '/content', 200);
  await api(path + '/content', 200, { method: 'PUT', body: {
    expected_version: initial.version, path: initial.documents[0].path, content: replacement,
  } });
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  report.chromium = browser.version();
  page = await signIn(key, user.id);

  async function search(phase) {
    const result = {};
    for (const term of ['amberdispatch', 'golddispatch', 'bluedispatch']) {
      const response = await api('/v1/knowledge-sources/search?q=' + term, 200, { key });
      result[term] = response.hits.map(({ knowledge_source_id, path, snippet }) =>
        ({ knowledge_source_id, path, snippet }));
    }
    report[phase] = result;
    return result;
  }
  report.stage = 'member baseline with replacement published';
  const forSource = (hits, source) => hits.filter(hit => hit.knowledge_source_id === source.id);
  const baseline = await search('before');
  assert.ok(!forSource(baseline.amberdispatch, relevant).some(hit => hit.snippet.includes('amberdispatch')));
  assert.ok(baseline.golddispatch.some(hit => hit.knowledge_source_id === relevant.id && hit.snippet.includes('09:00')));
  assert.ok(baseline.bluedispatch.some(hit => hit.knowledge_source_id === unrelated.id && hit.snippet.includes('07:00')));
  const north = await startThread(key, relevant, 'North dispatch handoff ' + marker);
  const south = await startThread(key, unrelated, 'South dispatch control ' + marker);
  await usage(key, relevant, north, south, 'before-restore');
  await page.context().close();

  report.stage = 'curator confirms restore in Cockpit';
  page = await signIn(curator.plaintext_key, boot.user_id);
  await page.goto(base + '/cockpit/knowledge/' + relevant.id);
  await page.getByRole('tab', { name: 'Versions', exact: true }).click();
  await page.getByTestId('kn-version-1').click();
  await page.getByTestId('kn-version-restore').click();
  const dialog = page.getByTestId('kn-restore-confirm');
  await dialog.waitFor();
  await page.screenshot({ path: evidence + '/restore-decision.png' });
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.startsWith(path)),
    dialog.getByRole('button', { name: 'Restore this version', exact: true }).click(),
  ]);
  report.restore = { http: response.status(), endpoint: new URL(response.url()).pathname };
  assert.ok(response.ok());
  await dialog.waitFor({ state: 'hidden' });
  await page.screenshot({ path: evidence + '/restored-versions.png' });
  await page.context().close();

  page = await signIn(key, user.id);
  report.stage = 'fresh member verifies restored search and saved handoff';
  const after = await search('after');
  const current = await api(path + '/content', 200, { key });
  const versions = (await api(path + '/history', 200, { key })).items;
  const retained = await api(path + '/history/2', 200, { key });
  report.versionReadback = { current: current.version, content: current.documents[0].content,
    retained: retained.documents[0].content, currentFlags: versions.map(row => row.current) };
  let failure;
  try {
    assert.equal(current.documents[0].content, original);
    assert.deepEqual(versions.map(row => row.current), [true, false, false]);
    assert.equal(retained.documents[0].content, replacement);
    assert.ok(after.amberdispatch.some(hit => hit.knowledge_source_id === relevant.id && hit.snippet.includes('06:00')));
    assert.ok(!forSource(after.golddispatch, relevant).some(hit => hit.snippet.includes('golddispatch')));
    assert.deepEqual(forSource(after.bluedispatch, unrelated), forSource(baseline.bluedispatch, unrelated));
    report.searchOutcome = 'passed';
  } catch (error) {
    failure = error;
    report.searchOutcome = 'failed';
  }
  await usage(key, relevant, north, south, 'after-restore');
  report.handoffOutcome = 'passed';
  if (failure) throw failure;
  report.status = 'passed';
} catch (error) {
  report.status = 'incomplete';
  report.diagnostic = { kind: error.name, summary: String(error.message).split('\n')[0],
    location: error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0] };
  await page?.screenshot({ path: evidence + '/incomplete.png' }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  save();
}
