export async function openOverviewNavigation(page) {
  await page.getByTestId('nav-intake').waitFor({ state: 'visible' });
  return async () => {};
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
  Boolean(document.querySelector('[data-testid="inbox-page"] [data-slot="collection"]')) && !document.querySelector('[data-testid="inbox-page"] [data-slot="collection-skeleton"]'));

export const overviewRows = page => page.evaluate(() =>
  [...document.querySelectorAll('[data-testid="inbox-page"] [data-slot="collection"] li[id*="-attention:"], [data-testid="inbox-page"] [data-slot="collection"] li[id*="-clip:"], [data-testid="inbox-page"] [data-slot="collection"] li[id*="-clips:"]')]
    .filter(row => !row.closest('[data-slot="collection-skeleton"], [hidden], [aria-hidden="true"]'))
    .map(row => ({ name: row.querySelector('[title]')?.getAttribute('title') ?? row.innerText.trim() })));

export function expectedInboxNames(attention, intake) {
  const names = attention.filter(item => item.reason !== 'intake_collected')
    .map(item => item.subject?.name ?? item.id);
  const groups = new Map();
  for (const clip of intake) {
    if (!['collected', 'reviewing'].includes(clip.state)) continue;
    let host = null;
    try { host = new URL(clip.original_snapshot?.source_url).hostname.replace(/^www\./, ''); } catch {}
    if (!host || clip.category === 'support') names.push(clip.title);
    else groups.set(host, [...(groups.get(host) ?? []), clip.title]);
  }
  for (const [host, titles] of groups) names.push(titles.length === 1 ? titles[0] : `${host} · ${titles.length} clips`);
  return names.sort();
}
