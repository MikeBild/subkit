// The one pending payment of a chat. page.waitForFunction does not wait for an asynchronous check: the promise itself
// counts as a yes, so the wait would end after the first look.
const look = async conversation => {
  const response = await fetch('/v1/vault/payments?status=pending', { cache: 'no-store' });
  if (!response.ok) throw new Error('payment list unavailable');
  const matches = (await response.json()).items.filter(p => p.conversation_id === conversation);
  return matches.length === 1 ? matches[0] : null;
};

export async function pendingPayment(page, chat, { timeout = 90000, polling = 300 } = {}) {
  const until = Date.now() + timeout;
  for (;;) {
    const payment = await page.evaluate(look, chat);
    if (payment) return payment;
    if (Date.now() >= until) throw new Error('no pending payment');
    await new Promise(resolve => setTimeout(resolve, polling));
  }
}
