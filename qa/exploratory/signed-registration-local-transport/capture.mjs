import { appendFileSync } from 'node:fs';

const recipients = new Set(['first-requester@example.test', 'later-requester@example.test']);
Bun.serve({
  hostname: '0.0.0.0',
  port: 8080,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health' || pathname === '/robots.txt') return new Response('OK');
    const recipient = /^\/letters\/([a-z-]+)$/.exec(pathname);
    if (!recipient || request.method !== 'POST') return new Response(null, { status: 404 });
    const letter = await request.json();
    const wireRecipient = recipient[1];
    const to = wireRecipient + '@example.test';
    if (!recipients.has(to) || Object.keys(letter).sort().join() !== 'from,subject,text')
      return new Response(null, { status: 422 });
    // No deduplication or SMTP relay. Each accepted call is independently recorded.
    const id = crypto.randomUUID();
    appendFileSync('/state/letters.jsonl', JSON.stringify({ id, capturedAt: new Date().toISOString(), ...letter, to, wireRecipient }) + '\n');
    return Response.json({ id });
  },
});
