import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.QA_BASE;
const runtime = process.env.QA_RUNTIME;
const evidence = runtime + '/evidence';
const fixture = JSON.parse(readFileSync(runtime + '/cockpit-golden.json', 'utf8'));
const records = [];
const results = { release: process.env.QA_RELEASE_TAG, cases: [] };
function record(id, title, step) {
  let item = results.cases.find((candidate) => candidate.id === id);
  if (!item) {
    item = { id, title, steps: [] };
    results.cases.push(item);
  }
  item.steps.push(step);
}
async function snapshot(page, name) {
  const path = evidence + '/' + name + '.png';
  await page.screenshot({ path, fullPage: true });
  return name + '.png';
}
async function visibleRoute(page, name, path, screenTestId, mobile = false) {
  const response = await page.goto(base + '/cockpit' + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200, name + ' shell response');
  assert.equal(new URL(page.url()).pathname, '/cockpit' + path, name + ' canonical route');
  await page.getByTestId(screenTestId).waitFor({ state: 'visible', timeout: 30_000 });
  const screen = await snapshot(page, 'cockpit-' + (mobile ? 'mobile-' : '') + name);
  records.push({ name, path, title: await page.title(), screenshot: screen, kind: 'navigation' });
  record('cockpit-navigation', 'Reviewer navigates Cockpit screens', {
    id: (mobile ? 'mobile-' : '') + name,
    action: 'Open ' + path + ' through the visible Cockpit application',
    expected: 'The signed-in Cockpit route remains canonical and renders its named screen',
    actual: 'HTTP 200, the canonical route, and visible ' + screenTestId + ' screen were observed',
    status: 'passed',
    evidence: screen,
  });
}
const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'en-US' });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const provider = page.getByTestId('auth-provider-api-key');
  await provider.waitFor({ state: 'visible' });
  await provider.click();
  const input = page.locator('input[name="api_key"]');
  await input.fill(fixture.browserKey);
  const [login] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/v1/identity/login/start'),
    input.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
  ]);
  assert.equal(login.status(), 302, 'user-owned browser key login');
  await input.waitFor({ state: 'hidden', timeout: 30_000 });
  assert.equal(await page.evaluate(async () =>
    (await fetch('/v1/cockpit/bootstrap', { credentials: 'same-origin' })).status), 200);
  record('cockpit-session', 'Reviewer signs in with a synthetic user key', {
    id: 'api-key-session',
    action: 'Submit a synthetic user-owned API key through the Cockpit sign-in form',
    expected: 'A browser session cookie is created and Cockpit bootstrap returns 200',
    actual: 'Sign-in returned 302 and session bootstrap returned 200',
    status: 'passed',
    evidence: await snapshot(page, 'cockpit-signed-in'),
  });
  const skip = page.getByTestId('setup-skip');
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await visibleRoute(page, 'overview', '/', 'attention-page');
  await visibleRoute(page, 'workflows', '/workflows', 'catalog-workflows');
  const fixtureRow = page.getByText(fixture.workflowName, { exact: true }).first();
  await fixtureRow.waitFor({ state: 'visible', timeout: 30_000 });
  await fixtureRow.click();
  await page.waitForURL(new RegExp('/cockpit/workflows/' + fixture.workflowId));
  record('cockpit-workflow-review', 'Reviewer opens a preprovisioned workflow', {
    id: 'fixture-workflow-detail',
    action: 'Select the visible synthetic workflow row',
    expected: 'The workflow detail route opens for the selected fixture',
    actual: 'The selected workflow detail route was reached',
    status: 'passed',
    evidence: await snapshot(page, 'cockpit-workflow-detail'),
  });
  for (const [name, path, screenTestId] of [
    ['tasks', '/tasks', 'tasks-page'],
    ['knowledge', '/knowledge', 'knowledge-sources'],
    ['connectors', '/connectors', 'connectors-cards'],
    ['audit', '/audit', 'resource-audit'],
    ['settings', '/settings', 'admin-settings'],
    ['api-access', '/api-access', 'admin-api-access'],
  ]) await visibleRoute(page, name, path, screenTestId);
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const mobilePage = await mobile.newPage();
  for (const cookie of await context.cookies()) await mobile.addCookies([cookie]);
  await visibleRoute(mobilePage, 'workflows', '/workflows', 'catalog-workflows', true);
  await mobile.close();
  await context.close();
} finally {
  await browser.close();
  writeFileSync(evidence + '/cockpit-navigation.json', JSON.stringify(records, null, 2) + '\n');
  writeFileSync(evidence + '/spec-results.json', JSON.stringify(results, null, 2) + '\n');
}
