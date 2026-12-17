import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';

// A reload, if needed, is only safe before the first sign-in interaction.
export async function openSignIn(page, base, observation) {
  const ready = observeBrowserStartup(page, new URL(base).origin);
  observation.phase = 'initial-document';
  await page.goto(base);
  const option = page.getByTestId('auth-provider-api-key');
  observation.phase = 'method-visible';
  await ready(() => option.waitFor({ state: 'visible', timeout: 10000 }), observation);
  observation.phase = 'choose-method';
  await option.click();
}

export async function truncationNotice(page) {
  // The result header also contains the format hint. A word in Markdown is not a notice.
  const header = page.getByTestId('run-detail-report')
    .locator('[data-slot="result-view"] > div')
    .filter({ has: page.getByTestId('result-view-hint') });
  return header.getByText('Truncated', { exact: true }).isVisible();
}
