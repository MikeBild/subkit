// The released form has separate browser and manual submit actions.
export async function openManualSettings(page) {
  const panel = page.locator('#settings-form details').filter({ has: page.locator('#api-key') });
  if (await panel.getAttribute('open') === null) {
    await panel.locator('summary[data-i18n="advanced"]').click();
  }
  await panel.locator('#api-key').waitFor({ state: 'visible' });
  await panel.locator('#save-key').waitFor({ state: 'visible' });
}
