// Ways through today's Cockpit that several journey suites share.
const visible = (page, id) => page.getByTestId(id).filter({ visible: true }).first();

// One button sends a message and, while an answer is running, stops the chat. The Engine saves an answer
// before the chat has finished it, so a saved answer does not mean that the button sends again
// (apps/cockpit/src/features/chat/ui/composer.tsx).
const answered = page =>
  page.getByTestId('chat-composer-submit').and(page.getByRole('button', { name: 'Stop', exact: true }))
    .waitFor({ state: 'hidden' });

// Skills, Connectors, Files and Usage live in Settings since the rail holds only the daily places
// (apps/cockpit/src/features/settings/model/settings-nav.ts).
export async function openSettingsPlace(page, id) {
  // Up to v14.21.0 a chat writes its own address when its answer is complete, which undoes a way taken
  // before that.
  await answered(page);
  await visible(page, 'nav-settings').click();
  await visible(page, 'settings-area-nav-' + id).click();
}

// Sends a message in the open chat once its last answer is complete.
export async function sendMessage(page, text) {
  await page.getByTestId('chat-composer-input').fill(text);
  await answered(page);
  await page.getByTestId('chat-composer-submit').click();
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

// A run keeps its steps closed unless they explain its end (apps/cockpit/src/features/runs/ui/run-page-parts.tsx).
export async function openRunStep(page, index) {
  const steps = page.getByTestId('run-detail-steps-toggle');
  if (await steps.getAttribute('aria-expanded') === 'false') await steps.click();
  await page.getByTestId('run-detail-step-' + index).click();
}
