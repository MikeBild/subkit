// Local Desktop owner session in Chromium. Each Engine request is claimed for verify-log.py.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export async function withCockpitPage(journey, visit) {
  const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
  try {
    const page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 },
      serviceWorkers: 'block' })).newPage();
    page.setDefaultTimeout(15000);
    const base = process.env.QA_BASE;
    const pending = new Set();
    let finished = false;
    await page.context().route('**/*', async route => {
      const request = route.request();
      if (finished || new URL(request.url()).origin !== base) return route.abort();
      const response = request.response();
      pending.add(response);
      try {
        await route.continue();
        await response;
      } finally { pending.delete(response); }
    });
    page.context().on('response', response => {
      const url = new URL(response.url());
      if (url.origin === base) journey.report.http.push({ at: new Date().toISOString(), method: response.request().method(),
        path: url.pathname, status: response.status(), code: null, by: 'cockpit' });
    });
    const session = await page.request.post(base + '/v1/identity/local-session', { headers: {
      'x-subkit-launch-secret': readFileSync(process.env.QA_LOCAL_LAUNCH, 'utf8').trim() },
      data: { device_id: randomUUID(), device_label: 'qa-cockpit-browser', owner: { name: 'QA App Operator' } } });
    journey.report.http.push({ at: new Date().toISOString(), method: 'POST', path: '/v1/identity/local-session',
      status: session.status(), code: null, by: 'cockpit' });
    if (!session.ok()) throw new Error('Browser local session HTTP ' + session.status());
    const { installation_id: id } = await session.json();
    try {
      await visit(page, base + '/cockpit/i/' + id);
      // Actions can trigger concurrent refreshes. Keep the session until their statuses are recorded.
      finished = true;
      await Promise.race([Promise.all(pending), delay(5000, null, { ref: false }).then(() => {
        throw new Error('Timed out waiting for pending Cockpit responses');
      })]);
    } catch (error) {
      await page.screenshot({ path: process.env.QA_RESULTS + '/cockpit-stopped.png', animations: 'disabled' }).catch(() => {});
      throw error;
    }
  } finally { await browser.close(); }
}

export async function openConnectors(page, url, ready) {
  await page.goto(url);
  const skip = page.getByTestId('setup-skip').filter({ visible: true }).first();
  const inbox = page.getByRole('dialog', { name: 'Add to Inbox' });
  await skip.or(ready).or(inbox).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await delay(1500);
  if (await inbox.isVisible()) {
    await page.keyboard.press('Escape');
    await inbox.waitFor({ state: 'hidden' });
  }
  await ready.waitFor();
}
