export async function openOverviewNavigation(page) {
  const toggle = page.getByTestId('sidebar-trigger');
  const nav = page.getByTestId('nav-intake');
  const hidden = !await nav.isVisible();
  const collapsed = await toggle.getAttribute('aria-expanded') === 'false';
  if (collapsed) await toggle.click();
  await nav.waitFor({ state: 'visible' });
  return async () => {
    if (!collapsed) return;
    if (hidden) {
      await page.keyboard.press('Escape');
      await nav.waitFor({ state: 'hidden' });
    } else {
      await toggle.click();
    }
  };
}

// Runs inside Chromium. An absent badge means zero only when its navigation
// link is visible. Sample more frequently than 50 ms so scheduler jitter can
// be measured against the fixed maximum gap in the receipt.
export function renderedOverviewCount(sample = false) {
  function read() {
    const nav = document.querySelector('[data-testid="nav-intake"]');
    if (!nav?.checkVisibility()) return null;
    const badge = nav.querySelector('[data-testid="nav-intake-count"]');
    if (!badge) return 0;
    return badge.checkVisibility() && /^\d+$/.test(badge.innerText.trim()) ? Number(badge.innerText.trim()) : null;
  }
  if (sample) {
    const capture = () => window.__qaBadge.push({ t: Date.now(), v: read() });
    window.__qaBadge = [];
    capture();
    window.__qaBadgeTimer = setInterval(capture, 8);
  }
  return read();
}

export const inboxPath = cockpit => `${cockpit.startsWith('/cockpit/i/') ? cockpit.split('/').slice(0, 4).join('/') : '/cockpit'}/intake`;

export const overviewLoaded = page => page.evaluate(() =>
  Boolean(document.querySelector('[data-testid="inbox-page"] [data-slot="collection"]')));

export const overviewRows = page => page.evaluate(() =>
  [...document.querySelectorAll('[data-testid="inbox-page"] [data-slot="collection"] li[id*="-attention:"]')]
    .map(row => ({ name: row.querySelector('[title]')?.getAttribute('title') ?? row.innerText.trim() })));
