// The person's part of a browser handover in the chat: open the page from the card, later answer the card.
// tests/e2e/browser-handover.e2e.test.ts uses the same steps, so they cannot drift from the Cockpit unnoticed.
const card = (page, part) => page.locator(`[data-testid="chat-choice-${part}"], [data-testid$="-choice-${part}"]`);

export async function openHandover(page, timeout = 60000) {
  await card(page, 'open').click({ timeout });
  await page.locator('[data-testid="chat-takeover"] img').first().waitFor({ timeout });
  return { opened: true };
}

export async function finishHandover(page, timeout = 60000) {
  const done = card(page, 'done');
  await done.click({ timeout });
  await done.waitFor({ state: 'detached', timeout });
  return { finished: true };
}

export async function sayYes(page, timeout = 60000) {
  const yes = page.locator('[data-testid$="-approval-approve"]').first();
  await yes.click({ timeout });
  await yes.waitFor({ state: 'detached', timeout });
  return { answered: true };
}
