import { submitLateApproval } from './vault_late_approval.mjs';
// Use the same OIDC identity as the paired Mac. Only the new chat ID leaves this process.
import { creationMatches } from './vault_creation.mjs';
import { chromium } from 'playwright';

import { createInterface } from 'node:readline';

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const input = JSON.parse((await lines.next()).value);
const { engine, issuer, person, prompt } = input;
for (const origin of [engine, issuer]) {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)
      || url.origin !== origin || !url.port) throw new Error('fixture origin required');
}
const browser = await chromium.launch({ channel: 'chrome' });
// Each call is its own browser context, so the second session shares no cookie with the first.
async function signIn(context) {
  await context.route('**/*', route => [engine, issuer].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(engine + '/v1/identity/login/start');
  await page.getByTestId('auth-provider-sso').click();
  await page.getByTestId('qa-oidc-continue').click();
  await page.waitForURL(url => url.origin === engine && url.pathname.startsWith('/cockpit'));
  const id = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    if (response.ok) return (await response.json()).principal?.id;
  });
  if (id !== person) throw new Error('browser is signed in as a different fixture person');
  return page;
}

// AC-5 readback: the owner's own listing, read in a second signed-in session (vault-payments.ts#L18-L35).
async function readPayment(paymentId) {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
  try {
    const page = await signIn(context);
    const listing = await page.evaluate(async id => {
      const response = await fetch('/v1/vault/payments', { cache: 'no-store' });
      if (!response.ok) return { status: response.status };
      const matches = (await response.json()).items.filter(p => p.id === id);
      return { status: response.status, trace_id: response.headers.get('x-trace-id'),
        payment: matches.length === 1 ? matches[0] : null };
    }, paymentId);
    return { ...listing, owner_id: person };
  } finally {
    await context.close();
  }
}

// AC-6 to AC-8: every payment request of this chat as the owner sees it in a second session.
async function listChat(chat) {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
  try {
    const page = await signIn(context);
    return await page.evaluate(async conversation => {
      const response = await fetch('/v1/vault/payments', { cache: 'no-store' });
      if (!response.ok) return { status: response.status };
      const items = (await response.json()).items.filter(p => p.conversation_id === conversation)
        .map(({ id, status, origin, amount_minor, currency, card, expires_at, created_at, conversation_id }) =>
          ({ id, status, origin, amount_minor, currency, card, expires_at, created_at, conversation_id }));
      return { status: response.status, items };
    }, chat);
  } finally {
    await context.close();
  }
}

// AC-6 expiry: the owner's own approve of a request after its 15 minutes (vault-payments.ts#L85-L100).
// Only the HTTP status and the error code leave this process.
async function approveLate(paymentId) {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
  try {
    const page = await signIn(context);
    return await page.evaluate(submitLateApproval, paymentId);
  } finally {
    await context.close();
  }
}

try {
  const page = await signIn(await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' }));
  const skip = page.getByTestId('setup-skip');
  await skip.or(page.getByTestId('nav-settings')).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  let creation;
  page.on('response', response => {
    if (response.url() === engine + '/v1/conversations' && response.request().method() === 'POST') creation = response;
  });
  await page.goto(engine + '/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(url => url.origin === engine && /^\/cockpit\/chat\/[a-f0-9-]{36}$/.test(url.pathname));
  const chat = new URL(page.url()).pathname.split('/').at(-1);
  const matches = creation?.ok() && creationMatches(await creation.headerValue('content-type'),
    await creation.text().catch(() => ''), chat);
  const createTrace = matches ? await creation.headerValue('x-trace-id') : null;
  process.stdout.write(JSON.stringify({ chat, create_trace: createTrace, status: creation?.status() }) + '\n');
  if (input.paymentOrigin) {
    const expected = new URL(input.paymentOrigin);
    if (expected.hostname !== 'shop.localhost' || expected.protocol !== 'https:' || expected.origin !== input.paymentOrigin) {
      throw new Error('payment requires the local fixture shop');
    }
    const pending = await page.waitForFunction(async conversation => {
      const response = await fetch('/v1/vault/payments?status=pending', { cache: 'no-store' });
      if (!response.ok) throw new Error('payment list unavailable');
      const matches = (await response.json()).items.filter(p => p.conversation_id === conversation);
      return matches.length === 1 && matches[0];
    }, chat, { timeout: 90000, polling: 300 });
    const payment = await pending.jsonValue();
    if (payment.origin !== expected.origin || payment.amount_minor !== 2490 || payment.currency !== 'EUR'
        || payment.card?.brand !== 'visa' || payment.card?.last4 !== '4242') throw new Error('unexpected payment');
    // `hold`: the person never approves (AC-6 expiry, AC-8). `control`: the journey changes the page first
    // and answers {"approve": id} (AC-6 total and page change). Default: approve at once.
    const approvalMode = input.approval ?? 'approve';
    if (approvalMode !== 'approve') process.stdout.write(JSON.stringify({ pending: payment.id }) + '\n');
    if (approvalMode === 'control') {
      const next = await lines.next();
      if (next.done || JSON.parse(next.value).approve !== payment.id) throw new Error('approval not released');
    }
  }
  if (input.paymentOrigin && (input.approval ?? 'approve') !== 'hold') {
    const expected = new URL(input.paymentOrigin);
    const pending = await page.evaluate(async conversation => {
      const response = await fetch('/v1/vault/payments?status=pending', { cache: 'no-store' });
      const matches = response.ok ? (await response.json()).items.filter(p => p.conversation_id === conversation) : [];
      return matches.length === 1 ? matches[0] : null;
    }, chat);
    if (!pending) throw new Error('the pending payment disappeared before the approval');
    const payment = pending;
    const approval = await page.context().newPage();
    await approval.goto(engine + '/cockpit/vault?payment=' + encodeURIComponent(payment.id));
    const facts = approval.getByTestId('vault-payment-facts');
    await facts.waitFor();
    const text = await facts.innerText();
    if (!text.includes(expected.host) || !text.includes('Visa •••• 4242')
        || await approval.getByTestId('vault-payment-amount').innerText() !== '€24.90') {
      throw new Error('approval facts differ from the fixture order');
    }
    if (!['123', '862'].includes(input.fixtureCode)) throw new Error('synthetic checkout code required');
    await approval.getByTestId('vault-payment-cvv').fill(input.fixtureCode);
    const [response] = await Promise.all([
      approval.waitForResponse(r => r.url() === engine + '/v1/vault/payments/' + payment.id + '/approve'
        && r.request().method() === 'POST'),
      approval.getByTestId('vault-payment-approve').click(),
    ]);
    if (!response.ok()) throw new Error('fixture approval refused');
    process.stdout.write(JSON.stringify({ approved: payment.id, status: response.status(), approve_trace: await response.headerValue('x-trace-id') }) + '\n');
  }
  // Keep the initiating browser and its turn stream open until the independent reader finishes.
  // A line {"read_payment": id} asks for the owner readback; end of input closes the browser.
  for (let next = await lines.next(); !next.done; next = await lines.next()) {
    const request = JSON.parse(next.value);
    const [kind, id] = Object.entries(request)[0] ?? [];
    if (!/^[0-9a-f-]{36}$/.test(String(id))) throw new Error('id required');
    const answer = { read_payment: readPayment, list_chat: listChat, approve_late: approveLate }[kind];
    if (!answer) throw new Error('unknown request');
    process.stdout.write(JSON.stringify(await answer(id)) + '\n');
  }
} finally {
  await browser.close();
}
