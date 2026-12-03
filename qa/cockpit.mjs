import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

function recordSpec(step) {
  const target = process.env.QA_RUNTIME + '/evidence/spec-results.json';
  const report = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : { release: process.env.QA_RELEASE_TAG, cases: [] };
  let item = report.cases.find(candidate => candidate.id === 'cockpit-reviewer-session');
  if (!item) {
    item = { id: 'cockpit-reviewer-session', title: 'Reviewer opens Cockpit and reads a synthetic workflow', steps: [] };
    report.cases.push(item);
  }
  item.steps.push(step);
  writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}

const base = process.env.QA_BASE;
const evidence = process.env.QA_RUNTIME + '/evidence';
const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
try {
  for (const [name, viewport] of Object.entries({
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 },
  })) {
    const context = await browser.newContext({ viewport, locale: 'en-US' });
    const page = await context.newPage();
    try {
      const response = await page.goto(base, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
      const signIn = page.getByTestId('auth-provider-api-key');
      await signIn.waitFor();
      await page.screenshot({ path: `${evidence}/cockpit-${name}-sign-in.png` });
      await signIn.click();
      const keyInput = page.locator('input[name="api_key"]');
      await keyInput.fill(process.env.SUBKIT_API_KEY);
      const [login] = await Promise.all([
        page.waitForResponse(response => response.request().method() === 'POST'
          && new URL(response.url()).pathname === '/v1/identity/login/start'),
        keyInput.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
      ]);
      console.log(`Cockpit ${name}: sign-in endpoint HTTP ${login.status()}`);
      if (login.status() === 401) {
        await keyInput.fill('');
        await page.screenshot({ path: `${evidence}/cockpit-${name}-sign-in-refused.png` });
      }
      assert.equal(login.status(), 302, 'API-key sign-in should create a browser session');
      await keyInput.waitFor({ state: 'hidden' });
      await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
      const bootstrapStatus = await page.evaluate(async () =>
        (await fetch('/v1/cockpit/bootstrap', { credentials: 'same-origin' })).status
      );
      assert.equal(bootstrapStatus, 200, 'Chromium should send the Cockpit session cookie');
      await page.goto(base + '/cockpit/workflows', { waitUntil: 'domcontentloaded' });
      const skip = page.getByTestId('setup-skip');
      const workflows = page.getByRole('heading', { name: /workflows/i }).first();
      await skip.or(workflows).first().waitFor();
      if (await skip.isVisible()) {
        await skip.click();
        await skip.waitFor({ state: 'hidden' });
        await page.goto(base + '/cockpit/workflows', { waitUntil: 'domcontentloaded' });
      }
      await workflows.waitFor();
      await page.getByText('All', { exact: true }).first().click();
      await page.getByText('Demo — httpbin echo', { exact: true }).filter({ visible: true }).first().waitFor();
      await page.screenshot({ path: `${evidence}/cockpit-${name}-workflows.png` });
      recordSpec({
        id: `${name}-sign-in-workflow-list`,
        action: 'Use a synthetic user-owned key to sign in and open the workflow list',
        expected: 'The browser receives a Cockpit session cookie and the visible synthetic workflow row is rendered',
        actual: 'Session bootstrap returned 200 and the visible workflow row rendered',
        status: 'passed',
        evidence: `cockpit-${name}-sign-in.png; cockpit-${name}-workflows.png`
      });
      console.log(`Cockpit ${name}: sign-in and workflow list passed`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
