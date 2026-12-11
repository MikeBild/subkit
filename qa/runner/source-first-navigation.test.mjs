import { test, expect } from 'bun:test';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const modulePath = '../exploratory/cockpit-source-view-b/isolated.mjs';

for (const variant of ['success', 'throttle', 'wrong-query', 'extra-row', 'redirect']) {
  test(`bug #1339: isolated first navigation records ${variant} without recovery`, async () => {
    const { measureFirstNavigation } = await import(modulePath);
    let documents = 0;
    const server = Bun.serve({ port: 0, fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/entry.js') return new Response('', { status: 429, headers: { 'Retry-After': '60' } });
      if (url.pathname === '/favicon.ico') return new Response('', { status: 204 });
      documents++;
      if (variant === 'redirect' && url.search) return Response.redirect(url.origin + url.pathname);
      return new Response(variant === 'throttle' ? '<script src="/entry.js"></script>' :
        `<div data-slot="collection"><input type="search" value="${variant === 'wrong-query' ? '' : 'Raw source'}"><ul><li><button><span title="Raw source fixture">Raw source fixture</span></button></li>${variant === 'extra-row' ? '<li><button><span title="Control">Control</span></button></li>' : ''}</ul></div>`, { headers: { 'content-type': 'text/html' } });
    }});
    const browser = await chromium.launch({ executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : chromium.executablePath(), args: ['--no-sandbox'] });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const receipt = { http: [] };
      const observation = {};
      let failed = false;
      try {
        await measureFirstNavigation({ page, copiedUrl: `${server.url.origin}/cockpit/i/fixture/knowledge?q=Raw%20source`, expectedName: 'Raw source fixture', report: receipt, observation, screenshot: async () => {}, timeout: 300 });
      } catch { failed = true; }
      expect(failed).toBe(variant !== 'success');
      expect(documents).toBe(variant === 'redirect' ? 2 : 1);
      expect(observation.screenshotCaptured).toBe(true);
      expect(observation.reloads).toBe(0);
      if (variant === 'throttle') expect(receipt.http.some(x => x.status === 429 && x.retryAfter === '60')).toBe(true);
    } finally { await browser.close(); server.stop(true); }
  });
}
