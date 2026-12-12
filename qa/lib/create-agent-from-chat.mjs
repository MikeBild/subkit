import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function providerCalls() {
  try {
    return JSON.parse(readFileSync('evidence/provider.json', 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export function localAgentProvider(baseUrl) {
  const url = new URL(baseUrl);
  assert.equal(url.origin, 'http://127.0.0.1:' + url.port);
  assert.equal(url.pathname, '/v1');
  return { llm_provider: 'openai_compatible', llm_api_key: 'synthetic-offline',
    llm_model: 'qa-offline', llm_base_url: url.origin + url.pathname };
}

export async function createAgentFromChat(page, request) {
  const { name, goal } = request;
  await page.getByTestId('agents-new').click();
  await page.waitForURL(url => url.pathname === '/cockpit/chat/new');
  const prompt = 'Create this manual agent without running or scheduling it. QA agent request: ' + JSON.stringify(request);
  await page.getByTestId('chat-composer-input').fill(prompt);
  const approval = page.getByTestId(/^chat-(?:message-\d+-)?approval-approve$/).filter({ visible: true });
  const firstCall = providerCalls().length;
  const exchanges = new Map();
  const origin = new URL(page.url()).origin;
  const errors = new Set();
  const observe = async response => {
    const url = new URL(response.url());
    if (url.origin !== origin || response.request().method() !== 'POST') return;
    const kind = url.pathname === '/v1/conversations' ? 'conversation' :
      /^\/v1\/conversations\/[^/]+\/messages$/.test(url.pathname) ? 'message' : null;
    if (!kind) return;
    exchanges.set(kind, response.status());
    // Copy only machine codes from a finished turn. Never retain prompts or error messages.
    const stream = await response.text().catch(() => '');
    for (const line of stream.split('\n')) {
      if (!line.startsWith('data:')) continue;
      try {
        const event = JSON.parse(line.slice(5));
        for (const code of [event.code, event.error_code, event.error?.code]) {
          if (typeof code === 'string' && /^[a-z][a-z0-9_]{0,60}$/.test(code)) errors.add(code);
        }
      } catch {
        // The stream may end with a non-JSON sentinel.
      }
    }
  };
  page.on('response', observe);
  try {
    await page.getByTestId('chat-composer-submit').click();
    await approval.waitFor({ timeout: 30000 });
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    const errorVisible = await page.getByTestId('chat-error').isVisible();
    const cause = await page.getByTestId('chat-error-cause').evaluateAll(items =>
      items[0]?.getAttribute('data-model-failure') ?? null);
    const composer = page.getByTestId('chat-composer-input');
    const hasDraft = await composer.evaluate(el => Boolean((el.value ?? el.textContent)?.trim())).catch(() => null);
    const calls = providerCalls().slice(firstCall);
    throw new Error('Agent creation timed out ' + JSON.stringify({
      conversation: exchanges.get('conversation') ?? null, message: exchanges.get('message') ?? null,
      errorVisible, cause, codes: [...errors], hasDraft, calls: calls.length, creation: calls.some(call => call.creation),
      searched: calls.some(call => call.tool === 'search_available_tools'), offered: calls.some(call => call.offeredSaveTask), save: calls.some(call => call.tool === 'save_task'),
    }), { cause: error });
  } finally {
    page.off('response', observe);
  }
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
