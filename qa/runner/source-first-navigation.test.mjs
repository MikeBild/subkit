import { test, expect } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const modulePath = '../exploratory/cockpit-source-view-b/isolated.mjs';

for (const variant of ['success', 'revalidation', 'automatic-reload', 'reload-during-capture', 'throttle', 'throttle-with-row', 'wrong-query', 'extra-row', 'redirect']) {
  test(`bug #1339: isolated first navigation records ${variant} without recovery`, async () => {
    const { measureFirstNavigation } = await import(modulePath);
    let documents = 0;
    const server = Bun.serve({ port: 0, fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/revalidate') return new Response(request.headers.has('if-none-match') ? null : 'fixture', { status: request.headers.has('if-none-match') ? 304 : 200, headers: { ETag: '"fixture"', 'Cache-Control': 'no-cache' } });
      if (url.pathname === '/entry.js') return new Response('', { status: 429, headers: { 'Retry-After': '60' } });
      if (url.pathname === '/favicon.ico') return new Response('', { status: 204 });
      documents++;
      if (variant === 'redirect' && url.search) return Response.redirect(url.origin + url.pathname);
      if (variant === 'automatic-reload' && documents === 1) return new Response(
        '<script>setTimeout(() => location.reload(), 150)</script>',
        { headers: { 'content-type': 'text/html' } },
      );
      const markup = variant === 'throttle' ? '<script src="/entry.js"></script>' :
        `${variant === 'throttle-with-row' ? '<script src="/entry.js"></script>' : ''}<div data-slot="collection"><input type="search" value="${variant === 'wrong-query' ? '' : 'Raw source'}"><ul><li><button><span title="Raw source fixture">Raw source fixture</span></button></li>${variant === 'extra-row' ? '<li><button><span title="Control">Control</span></button></li>' : ''}</ul></div>`;
      return new Response(variant === 'revalidation' ? `<script>fetch('/revalidate').then(r=>r.text()).then(()=>fetch('/revalidate')).then(r=>r.text()).then(()=>document.body.innerHTML=${JSON.stringify(markup)})</script><body></body>` : markup, { headers: { 'content-type': 'text/html' } });
    }});
    const browser = await chromium.launch({ executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : chromium.executablePath(), args: ['--no-sandbox'] });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const receipt = { http: [] };
      const observation = {};
      let failure;
      try {
        await measureFirstNavigation({ page, copiedUrl: `${server.url.origin}/cockpit/i/fixture/knowledge?q=Raw%20source`, expectedName: 'Raw source fixture', report: receipt, observation, screenshot: async () => {
          if (variant === 'reload-during-capture') await page.reload();
          return page.screenshot();
        }, timeout: 1500 });
      } catch (error) { failure = error; }
      expect(Boolean(failure)).toBe(!['success', 'revalidation'].includes(variant));
      if (['automatic-reload', 'reload-during-capture'].includes(variant)) {
        expect(failure?.message).toContain('Expected one main-frame document');
        expect(observation.documents.map(document => document.url)).toEqual([observation.copiedUrl, observation.copiedUrl]);
      }
      expect(documents).toBe(['automatic-reload', 'reload-during-capture', 'redirect'].includes(variant) ? 2 : 1);
      expect(observation.screenshotCaptured).toBe(true);
      expect(observation.reloads).toBe(['automatic-reload', 'reload-during-capture'].includes(variant) ? 1 : 0);
      if (variant === 'revalidation') expect(receipt.http.filter(x => x.path === '/revalidate').map(x => x.status)).toEqual([200, 304]);
      if (variant.startsWith('throttle')) expect(receipt.http.some(x => x.status === 429 && x.retryAfter === '60')).toBe(true);
    } finally { await browser.close(); server.stop(true); }
  });
}


test('isolated selector reserves only its diagnostic, leaving the ordinary suite separate', async () => {
  const { parseCatalog } = await import('./core/catalog.ts');
  const { selectSuites } = await import('./core/plan.ts');
  const catalog = parseCatalog(JSON.parse(readFileSync(new URL('../journeys/catalog.json', import.meta.url), 'utf8')));
  const diagnostic = selectSuites(catalog, { platform: 'linux-x64', subject: { kind: 'main' }, only: ['cockpit-source-view-query-isolated-first-navigation'] });
  expect(diagnostic.map(x => x.name)).toEqual(['launcher-cockpit-source-query-isolated']);
  expect(diagnostic[0].suite.cases).toEqual(['cockpit-source-view-query-isolated-first-navigation']);
  const ordinary = selectSuites(catalog, { platform: 'linux-x64', subject: { kind: 'main' }, only: ['cockpit-source-view-query-link-opens-filtered-inventory-after-reload'] });
  expect(ordinary.map(x => x.name)).toEqual(['launcher-cockpit-source-view-b']);
  for (const file of ['restart.json', 'isolated-first-view.jpg']) {
    expect(diagnostic[0].suite.requiredFiles).toContain(file);
    expect(ordinary[0].suite.requiredFiles).not.toContain(file);
  }
  expect(ordinary[0].suite.cases).not.toContain('cockpit-source-view-query-isolated-first-navigation');
});
