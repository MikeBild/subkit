// Ways through today's Cockpit that several journey suites share.
const visible = (page, id) => page.getByTestId(id).filter({ visible: true }).first();

// Skills, Connectors, Files and Usage live in Settings since the rail holds only the daily places
// (apps/cockpit/src/features/settings/model/settings-nav.ts).
export async function openSettingsPlace(page, id) {
  // A chat writes its own address when its answer is complete, which undoes a way taken before that.
  await page.getByTestId('chat-composer-submit').and(page.getByRole('button', { name: 'Stop', exact: true }))
    .waitFor({ state: 'hidden' });
  await visible(page, 'nav-settings').click();
  await visible(page, 'settings-area-nav-' + id).click();
}

// A task opens as the agent page; Edit leads on to its run, review and schedule controls (UI-20).
export async function openTaskControls(page) {
  const summary = visible(page, 'agent-detail');
  const controls = visible(page, 'detail-tasks');
  await summary.or(controls).first().waitFor();
  if (await summary.isVisible()) {
    await visible(page, 'agent-edit').click();
    await controls.waitFor();
  }
}
