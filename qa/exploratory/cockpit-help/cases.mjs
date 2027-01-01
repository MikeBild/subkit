import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const out = env.QA_RESULTS;
const partial = page => { const u = new URL(page.url()); return u.pathname + u.search + u.hash; };
const report = { release: env.QA_RELEASE_TAG ?? PIN.tag, product_commit: env.QA_RELEASE ? JSON.parse(env.QA_RELEASE).product_commit : PIN.commit,
  image: env.SUBKIT_IMAGE, image_config: env.QA_ENGINE_ID, engine_binary_sha256: env.QA_ENGINE_BINARY_SHA,
  cli_binary_sha256: env.QA_CLI_SHA, machine_sha256: env.QA_MACHINE_SHA, users: [], goals: [] };
const save = () => writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
const visible = (page, id) => page.getByTestId(id).filter({ visible: true }).first();
const screen = (page, name) => page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled',
  mask: [page.locator('input[name=api_key]')] });
let browser;
let goalId;

async function api(path, { method = 'GET', credential, body, status = 200 } = {}) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => null);
  assert.equal(response.status, status, method + ' ' + path + ' ' + (result?.code ?? ''));
  return result;
}

async function login(locale, credential) {
  const context = await browser.newContext({ locale, timezoneId: 'UTC', colorScheme: 'light',
    viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== env.QA_BASE || !/^\/v1\/(settings|tenant\/branding|workspace\/spend-limit)/.test(url.pathname)) return;
    appendFileSync(out + '/http.jsonl', JSON.stringify({
      locale, goal: goalId, method: response.request().method(), path: url.pathname, status: response.status(),
    }) + '\n');
  });
  await page.goto(env.QA_BASE);
  await visible(page, 'auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(credential);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = visible(page, 'setup-skip');
  if (await skip.waitFor({ timeout: 2200 }).then(() => true, () => false)) await skip.click();
  report.users.push({ locale, navigator: await page.evaluate(() => navigator.language), initial_route: partial(page) });
  return page;
}
async function help(page) {
  await visible(page, 'account-menu-trigger').click();
  const link = visible(page, 'account-link-docs');
  const label = await link.innerText();
  await link.click();
  await visible(page, 'docs-index').waitFor();
  return { label, route: partial(page) };
}
const searchField = page => page.locator('input[data-testid="docs-search"], [data-testid="docs-search"] input').first();
async function search(page, query, slug) {
  await searchField(page).fill(query);
  await page.waitForURL(url => url.searchParams.get('q') === query);
  const index = visible(page, 'docs-index');
  const target = index.locator('a[href$="/docs/' + slug + '"]').first();
  await target.waitFor();
  const results = await index.getByTestId('docs-entry').allTextContents();
  const searched = partial(page);
  const href = await target.getAttribute('href');
  await target.click();
  await visible(page, 'docs-article').waitFor();
  return { query, searched, href, results, destination: partial(page),
    heading: await visible(page, 'docs-article').getByRole('heading').first().innerText() };
}
async function follow(page, label) {
  const link = visible(page, 'docs-article').locator('a').filter({ hasText: label }).first();
  const href = await link.getAttribute('href');
  await link.click();
  await visible(page, 'docs-article').waitFor();
  await page.waitForURL(url => (url.pathname + url.hash) === href);
  return { label, href, destination: partial(page),
    heading: await visible(page, 'docs-article').getByRole('heading').first().innerText() };
}
async function goal(page, id, expected, work) {
  goalId = id;
  const entry = { id, expected, actual: {} };
  report.goals.push(entry);
  try {
    await work(entry.actual);
    entry.status = 'passed';
  } catch (error) {
    const evidence = entry.actual;
    const missingLink = id === 'help-feature-link-opens-localized-branding-guide'
      && evidence.german_row?.hrefs.length === 0 && evidence.direct_search_control && evidence.english_row
      && error.message.includes('non-interactive blocked text');
    const misplacedEditor = id === 'find-branding-editor-from-documented-settings-path'
      && evidence.workspace && evidence.language_control?.workspace
      && error.message.includes('not reached through the documented Workspace area');
    entry.status = missingLink || misplacedEditor ? 'failed' : 'needs_triage';
    entry.error = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1100);
    entry.final_route = partial(page);
    await screen(page, id + '-failed').catch(() => {});
    process.exitCode = 1;
  }
  save();
}
// The branding guide names Settings › Workspace since 0ec390719; the Cockpit renders the editor there.
const brandingGuides = {
  de: { query: 'Cockpit-Branding', phrase: /In den Einstellungen unter \W(\p{L}+)\W/u, area: 'Arbeitsbereich' },
  en: { query: 'Cockpit branding', phrase: /Under Settings → ([^,]+),/, area: 'Workspace' },
};
// Take the Settings path the guide names and record whether the branding editor is there.
async function followBrandingGuide(page, language, o) {
  const { query, phrase, area } = brandingGuides[language];
  o.help = await help(page);
  o.guide = await search(page, query, 'cockpit-branding');
  const instruction = visible(page, 'docs-article').getByText(phrase).first();
  o.instruction = await instruction.innerText();
  o.documented_area = o.instruction.match(phrase)[1];
  await instruction.scrollIntoViewIfNeeded();
  await screen(page, 'branding-guide-path-' + language);
  await visible(page, 'nav-settings').click();
  const navigation = visible(page, 'settings-area-nav');
  await navigation.waitFor();
  o.areas = await navigation.innerText();
  const group = navigation.locator('div').filter({ has: page.getByRole('heading', { name: area, exact: true }) });
  const entry = group.getByTestId('settings-area-nav-workspace');
  o.workspace_label = await entry.innerText();
  await entry.click();
  const workspace = visible(page, 'settings-area-workspace');
  await workspace.waitFor();
  const editor = workspace.getByTestId('branding-subtitle');
  const editorVisible = await editor.waitFor().then(() => true, () => false);
  o.workspace = { route: partial(page), editor_visible: editorVisible,
    sections: await workspace.getByRole('heading').allTextContents() };
  if (editorVisible) await editor.scrollIntoViewIfNeeded();
  await screen(page, 'branding-workspace-editor-' + language);
  return o.documented_area === area && editorVisible;
}

try {
  assert.equal((await api('/health')).version, subjectEngineVersion(env, PIN.tag));
  const boot = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'help-en@example.test',
    tenant_name: 'Synthetic Help QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const issueKey = async id => (await api('/v1/identity/api-keys', {
    method: 'POST', credential: boot.api_key, status: 201,
    body: { owner_kind: 'user', owner_id: id, name: 'Synthetic Help tester' },
  })).plaintext_key;
  const second = await api('/v1/identity/users', { method: 'POST', credential: boot.api_key, status: 201,
    body: { email: 'help-de@example.test', display_name: 'Help colleague', role: 'admin', invite: {} } });
  await api('/v1/identity/invites/redeem', { method: 'POST', body: { token: second.invite.plaintext_token } });
  const englishKey = await issueKey(boot.user_id);
  const germanKey = await issueKey(second.id);
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE });
  report.chromium = browser.version();
  const english = await login('en-US', englishKey);
  const german = await login('de-DE', germanKey);

  await goal(english, 'find-exact-budget-setting-from-help',
    'Find the AI budget guide by searching in Help, then follow its Settings instructions to the actual workspace budget editor.', async o => {
    o.help = await help(english);
    o.guide = await search(english, 'AI budget', 'usage-and-costs');
    assert.match(o.guide.heading, /Keep track of usage and costs/);
    const phrase = visible(english, 'docs-article').getByText(/The budget lives in one place/);
    o.instruction = await phrase.innerText();
    await phrase.scrollIntoViewIfNeeded();
    await screen(english, 'budget-guide');
    assert.match(o.instruction, /Settings › Budget/);
    await visible(english, 'nav-settings').click();
    await visible(english, 'admin-settings').waitFor();
    const navigation = visible(english, 'settings-area-nav');
    await navigation.waitFor();
    o.settings = { route: partial(english), areas: await navigation.innerText() };
    // Usage left the rail for Settings in 66e7e17fd, so the area that names the budget is the only way in.
    const budget = navigation.getByRole('link', { name: /\bbudget\b/i });
    o.settings.budget_tab = await budget.isVisible();
    await screen(english, 'budget-settings');
    assert.ok(o.settings.budget_tab, 'the guide names Settings › Budget, but the Budget area was absent');
    await budget.click();
    const raise = visible(english, 'us-spend-raise');
    await raise.waitFor();
    o.working_control = { route: partial(english), label: await raise.innerText(),
      settings_label: await visible(english, 'settings-area-nav-usage').innerText(),
      independent: await api('/v1/workspace/spend-limit', { credential: englishKey }) };
    await raise.click();
    await visible(english, 'us-spend-choices').waitFor();
    o.working_control.choices = await visible(english, 'us-spend-choices').innerText();
    await screen(english, 'budget-working-control');
    await english.keyboard.press('Escape');
  });

  await goal(german, 'help-feature-link-opens-localized-branding-guide',
    'Follow the German feature index link to the localized branding chapter and identify the exact editing instructions.', async o => {
    o.help = await help(german);
    o.feature = await search(german, 'SubKit Funktionen Überblick', 'features');
    assert.match(o.feature.heading, /SubKit-Funktionen im Überblick/);
    async function brandingRow(page, label, name) {
      const row = visible(page, 'docs-article').getByRole('row').filter({ hasText: label }).first();
      await row.scrollIntoViewIfNeeded();
      const result = { route: partial(page), text: await row.innerText(),
        hrefs: await row.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))) };
      await screen(page, name);
      return result;
    }
    o.german_row = await brandingRow(german, 'Cockpit-Branding', 'german-feature-branding-row');
    if (o.german_row.hrefs.length) {
      o.link = await follow(german, 'Cockpit-Branding');
      assert.match(o.link.destination, /\/docs\/cockpit-branding#cockpit-branding$/);
      assert.match(o.link.heading, /Cockpit-Branding/);
      await screen(german, 'german-branding-deep-link');
    } else {
      o.control_help = await help(german);
      o.direct_search_control = await search(german, 'Cockpit-Branding', 'cockpit-branding');
      assert.match(o.direct_search_control.heading, /Cockpit-Branding/);
      await screen(german, 'german-branding-guide-through-search');
      o.english_help = await help(english);
      o.english_feature = await search(english, 'SubKit features at a glance', 'features');
      o.english_row = await brandingRow(english, 'Cockpit branding', 'english-feature-branding-row');
    }
    assert.ok(o.link, 'the Branding row renders its promised chapter link as non-interactive blocked text');
  });

  await goal(german, 'find-branding-editor-from-documented-settings-path',
    'Following the guide’s Settings › Workspace path reveals the workspace branding editor.', async o => {
    const germanReached = await followBrandingGuide(german, 'de', o);
    // Check the same documented path in the other signed-in user's English context.
    o.language_control = {};
    const englishReached = await followBrandingGuide(english, 'en', o.language_control);
    assert.ok(germanReached && englishReached,
      'branding editor not reached through the documented Workspace area');
    const independent = await api('/v1/tenant/branding', { credential: germanKey });
    o.actual_editor = { route: partial(german), subtitle: await visible(german, 'branding-subtitle').inputValue(),
      configured: independent.configured, revision: independent.revision };
  });

  await goal(english, 'return-to-the-same-guide-section',
    'After comparing two sections in a guide, browser Back returns to the original heading and reading position.', async o => {
    o.help = await help(english);
    o.guide = await search(english, 'AI budget', 'usage-and-costs');
    const toc = name => english.getByTestId('docs-toc-link').filter({ hasText: name, visible: true }).first();
    const headingState = async (name) => {
      const heading = visible(english, 'docs-article').getByRole('heading', { name, exact: true });
      const geometry = await heading.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { id: element.id, top: Math.round(rect.top), bottom: Math.round(rect.bottom), viewport: innerHeight };
      });
      return { ...geometry, route: partial(english), active: await toc(name).getAttribute('data-current') };
    };
    for (const name of ['Set a price', 'Export']) {
      await toc(name).click();
      const hash = new URL(await toc(name).getAttribute('href'), env.QA_BASE).hash;
      await english.waitForURL(url => url.hash === hash);
      await toc(name).and(english.locator('[data-current=true]')).waitFor();
      o[name] = await headingState(name);
    }
    await english.goBack();
    await toc('Set a price').and(english.locator('[data-current=true]')).waitFor();
    o.back = await headingState('Set a price');
    assert.equal(o.back.route, o['Set a price'].route);
    assert.equal(o.back.id, o['Set a price'].id);
    assert.equal(o.back.active, 'true');
    assert.ok(o.back.bottom > 0 && o.back.top < o.back.viewport);
    await screen(english, 'guide-section-return');
  });
} catch (error) {
  report.setup_error = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1100);
  process.exitCode = 1;
} finally {
  await browser?.close();
  save();
}
