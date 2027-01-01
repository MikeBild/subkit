// QA-14516 part 2: a synthetic Gmail mailbox on loopback, faithful to the one call the web watcher makes:
// POST {base}/gmail/v1/users/me/messages/send with a bearer token and {raw: base64url RFC 822 message}, answered
// with {id, threadId, labelIds: ["SENT"]} like the Gmail API. Every accepted message is decoded and kept, so
// the journey reads the mail back from the mailbox, not from SubKit.
//
// SubKit accepts a declared report delivery only for the real Gmail address, so the mailbox answers under it: with
// `tls` it serves HTTPS with a certificate for gmail.googleapis.com, and gmail-host.py leads that name to its port.
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { randomUUID } from 'node:crypto';

/** The header fields, the decoded body and the links of one RFC 822 message (quoted-printable and base64
 *  bodies included). */
export function decodeMail(raw) {
  const text = Buffer.from(String(raw).replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8');
  const [head, ...rest] = text.split(/\r?\n\r?\n/);
  const headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at > 0) headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  let body = rest.join('\n\n');
  const parts = body.split(/\r?\n\r?\n/);
  const decoded = [];
  for (const [index, part] of parts.entries()) {
    const previous = parts[index - 1] ?? head;
    if (/content-transfer-encoding:\s*base64/i.test(previous) && /^[A-Za-z0-9+/=\r\n]+$/.test(part.trim()))
      decoded.push(Buffer.from(part.replace(/\s+/g, ''), 'base64').toString('utf8'));
    else decoded.push(part);
  }
  body = decoded.join('\n\n').replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const links = [...new Set([...body.matchAll(/href="([^"]+)"/g)].map(match => match[1].replaceAll('&amp;', '&')))];
  return { to: headers.to ?? null, from: headers.from ?? null, subject: headers.subject ?? null, links };
}

export const GMAIL_HOST = 'gmail.googleapis.com';

/** The mailbox on the loopback `port` (default: a free one); `tls` ({ cert, key } for gmail.googleapis.com) serves it
 *  as https://gmail.googleapis.com, the address the Engine sees inside gmail-host.py. */
export async function startMailbox(record = () => {}, { tls = null, port = 0 } = {}) {
  const token = 'synthetic-gmail-' + randomUUID();
  const sent = [];
  const handler = async (req, res) => {
    const path = (req.url ?? '').split('?')[0];
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = (status, value) => {
      record({ method: req.method, path, status });
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    };
    if (req.headers.authorization !== 'Bearer ' + token) return reply(401, { error: { code: 401, status: 'UNAUTHENTICATED', message: 'Request had invalid authentication credentials.' } });
    if (req.method === 'GET' && path === '/gmail/v1/users/me/profile') return reply(200, { emailAddress: 'watcher@synthetic-mailbox.net', messagesTotal: sent.length, threadsTotal: sent.length, historyId: '1' });
    if (req.method !== 'POST' || path !== '/gmail/v1/users/me/messages/send') return reply(404, { error: { code: 404, status: 'NOT_FOUND', message: 'Requested entity was not found.' } });
    let raw;
    try { raw = JSON.parse(Buffer.concat(chunks).toString('utf8')).raw; } catch {}
    if (typeof raw !== 'string' || !raw) return reply(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: "Invalid value at 'message.raw'" } });
    const id = 'synthetic-' + (sent.length + 1);
    sent.push({ id, at: new Date().toISOString(), ...decodeMail(raw) });
    return reply(200, { id, threadId: id, labelIds: ['SENT'] });
  };
  const server = tls ? createTlsServer(tls, handler) : createServer(handler);
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const bound = server.address().port;
  return { token, port: bound, origin: tls ? 'https://' + GMAIL_HOST : 'http://127.0.0.1:' + bound, sent,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
