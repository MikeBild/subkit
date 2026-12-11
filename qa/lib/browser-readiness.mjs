// Keep startup diagnostics free of response bodies, cookies, URL parameters and page text.
export function observeBrowserStartup(page, origin) {
  let retryAfterSeconds = 0;
  const failures = [];
  function record(kind, type, status) {
    if (failures.length < 20) failures.push({ kind, type, status });
  }
  page.on('response', response => {
    const type = response.request().resourceType();
    if (response.status() >= 400) record('http', type, response.status());
    if (response.status() === 429 && type === 'script' && new URL(response.url()).origin === origin) {
      const seconds = Number(response.headers()['retry-after']);
      if (Number.isInteger(seconds) && seconds > 0) retryAfterSeconds = Math.max(retryAfterSeconds, seconds);
    }
  });
  page.on('requestfailed', request => record('network', request.resourceType(), null));
  page.on('pageerror', error => record('script', error.name, null));
  const snapshot = async () => ({
    failures: [...failures],
    retryAfterSeconds,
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
  return async (ready, receipt) => {
    try {
      await ready(page);
    } catch (error) {
      receipt.startup = await snapshot();
      if (retryAfterSeconds <= 0 || retryAfterSeconds > 90) throw error;
      await new Promise(resolve => setTimeout(resolve, retryAfterSeconds * 1000));
      await page.reload();
      await ready(page);
      receipt.startup.recoveredAfterReload = true;
    }
  };
}
