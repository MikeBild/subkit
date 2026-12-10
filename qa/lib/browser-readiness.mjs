// Keep startup diagnostics free of response bodies, cookies, URL parameters and page text.
export function observeBrowserStartup(page) {
  const failures = [];
  function record(kind, type, status) {
    if (failures.length < 20) failures.push({ kind, type, status });
  }
  page.on('response', response => {
    if (response.status() >= 400) record('http', response.request().resourceType(), response.status());
  });
  page.on('requestfailed', request => record('network', request.resourceType(), null));
  page.on('pageerror', error => record('script', error.name, null));
  return async () => ({
    failures,
    document: await page.evaluate(() => ({
      ready: document.readyState,
      scripts: document.scripts.length,
      rootChildren: document.getElementById('root')?.childElementCount ?? null,
      // Static component identifiers distinguish loading, sign-in and refusal surfaces.
      controls: [...document.querySelectorAll('[data-testid]')]
        .map(node => node.getAttribute('data-testid'))
        .filter(id => /^[a-z]+(?:-[a-z]+){0,5}$/.test(id))
        .slice(0, 20),
    })),
  });
}
