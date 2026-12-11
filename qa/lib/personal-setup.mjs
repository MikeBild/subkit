import assert from 'node:assert/strict';

// Older releases continue the wizard after the job. The current wizard saves
// the job first and exposes the remaining questions individually in Settings.
export async function finishPersonalSetup(page, { openSettings, writeSetup, services, nominee, environment }) {
  const button = id => page.getByTestId('setup-' + id);
  const summary = page.getByTestId('setup-summary');
  await summary.or(button('services')).first().waitFor();
  const individual = await summary.isVisible();
  const writes = {};
  async function save(key, click) {
    const receipt = await writeSetup(page, click);
    assert.equal(receipt.http, 200, key);
    writes[key] = receipt;
  }
  if (individual) {
    await save('job', () => button('accept').click());
    await page.getByTestId('setup-page').waitFor({ state: 'hidden' });
    await openSettings();
  }
  async function answer(key, prepare, submit) {
    if (individual) await page.getByTestId('settings-setup-change-' + key).click();
    if (prepare) await prepare();
    const click = () => button(submit).click();
    if (individual) await save(key, click);
    else await click();
  }
  await answer('services', async () => {
    for (const service of services) await button('service-' + service).click();
  }, 'services-apply');
  if (nominee) {
    await answer('approver', async () => {
      await button('approver-teammate').click();
      await button('approver-email').fill(nominee);
    }, 'approver-apply');
  } else {
    await answer('approver', null, 'approver-self');
  }
  await answer('env', null, 'env-' + environment);
  await answer('notify', null, 'notify-immediately');
  if (!individual) await save('summary', () => button('accept').click());
  return writes;
}
