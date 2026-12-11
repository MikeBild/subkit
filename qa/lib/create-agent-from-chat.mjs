import assert from 'node:assert/strict';

export async function createAgentFromChat(page, request) {
  const { name, goal } = request;
  await page.getByTestId('agents-new').click();
  await page.waitForURL(url => url.pathname === '/cockpit/chat/new');
  const prompt = 'Create this manual agent without running or scheduling it. QA agent request: ' + JSON.stringify(request);
  await page.getByTestId('chat-composer-input').fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  const approval = page.getByTestId(/^chat-(?:message-\d+-)?approval-approve$/).filter({ visible: true });
  await approval.waitFor({ timeout: 30000 });
  const matches = async () => page.evaluate(async taskName => {
    const response = await fetch('/v1/tasks');
    if (!response.ok) throw new Error('Task inventory HTTP ' + response.status);
    return (await response.json()).items.filter(item => item.name === taskName);
  }, name);
  assert.deepEqual(await matches(), [], 'the card precedes task persistence');
  await approval.click();
  let items = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    items = await matches();
    if (items.length) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.equal(items.length, 1, 'one approved agent is stored');
  const stored = items[0];
  assert.equal(stored.goal, goal);
  return stored;
}
