import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const [, , base, output] = process.argv;
assert.equal(new URL(base).hostname, '127.0.0.1');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium', args:['--no-sandbox','--no-proxy-server']});
try {
  const page = await browser.newPage({locale:'en-US'});
  const bootstrap = await (await fetch(base + '/v1/bootstrap/status')).json();
  if (!bootstrap.pending) throw Error('initialized');
  await page.goto(base);
  await page.locator('h1').first().waitFor({timeout:10000});
  const observed = {
    bootstrap,
    route: new URL(page.url()).pathname,
    heading: await page.locator('h1').first().innerText(),
    reportLinkVisible: await page.getByTestId('auth-report-problem').isVisible(),
  };
  const marker = 'Synthetic first-run help request';
  await page.getByTestId('auth-report-problem').click();
  const form = page.getByTestId('feedback-form');
  await form.locator('textarea').fill(marker);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/feedback/anonymous/form'),
    form.locator('button[type=submit]').click(),
  ]);
  const after = await (await fetch(base + '/v1/bootstrap/status')).json();
  observed.afterPending = after.pending;
  observed.postStatus = response.status();
  if (response.status() !== 201) {
    observed.messageRetained = await form.locator('textarea').inputValue() === marker;
    observed.error = await page.getByTestId('feedback-form-error').innerText();
    await page.screenshot({path:join(output, 'no-operator-recovery.png')});
    await page.getByTestId('feedback-form-back').click();
    observed.returnToSignIn = await page.getByTestId('auth-report-problem').isVisible();
  }
  writeFileSync(join(output, 'no-operator-recovery.json'), JSON.stringify(observed, null, 2) + '\n');
  assert.equal(observed.postStatus, 503);
  assert.equal(observed.afterPending, true);
  assert.equal(observed.messageRetained, true);
  assert.equal(observed.returnToSignIn, true);
} finally {
  await browser.close();
}
