import assert from 'node:assert/strict';
import test from 'node:test';
import { truncationNotice, openSignIn } from './reader.mjs';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');

test('only the report header can attest truncation', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const report = (id, badge) => `<div data-testid="${id}"><div data-slot="result-view">
    <div><span><span data-testid="result-view-hint">Markdown</span></span>${badge}</div>
    <div><span>Truncated</span></div></div></div>`;
  const visible = '<span>Truncated</span>';
  for (const [badge, expected] of [['', false], ['<span hidden>Truncated</span>', false],
    ['<span>Not Truncated</span>', false], [visible, true]]) {
    await page.setContent(report('run-detail-output', visible) + report('run-detail-report', badge));
    assert.equal(await truncationNotice(page), expected);
  }
});

test('the first method click is never replayed', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  let requests = 0;
  await page.route('https://example.test/**', route => {
    requests++;
    return route.fulfill({ contentType: 'text/html',
      body: '<button data-testid="auth-provider-api-key" onclick="this.textContent += 1">Choose</button>' });
  });
  const observation = {};
  await openSignIn(page, 'https://example.test/', observation);
  assert.equal(observation.phase, 'choose-method');
  assert.equal(await page.locator('button').textContent(), 'Choose1');
  assert.equal(requests, 1);
});

test('only a same-origin script 429 with Retry-After allows a fresh sign-in reload', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const status of [429, 503]) {
    const page = await browser.newPage();
    let documents = 0;
    await page.route('https://example.test/**', route => {
      if (route.request().resourceType() === 'script') {
        return route.fulfill({ status, headers: { 'Retry-After': '1' }, body: '' });
      }
      documents++;
      return route.fulfill({ contentType: 'text/html', body: documents === 1
        ? '<script src="/entry.js"></script>'
        : '<button data-testid="auth-provider-api-key">Choose</button>' });
    });
    const observation = {};
    const attempt = openSignIn(page, 'https://example.test/', observation);
    if (status === 429) {
      await attempt;
      assert.equal(observation.startup.recoveredAfterReload, true);
      assert.equal(documents, 2);
    } else {
      await assert.rejects(attempt, { name: 'TimeoutError' });
      assert.equal(documents, 1);
    }
    assert.equal(observation.startup.failures[0].status, status);
    await page.close();
  }
});
